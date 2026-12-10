-- Expediente clínico de pacientes con notas acumulativas (urgencias, ingreso,
-- evolución y operatoria) generadas con el asistente, y pendientes que los
-- colaboradores pueden asignarse entre sí (agenda y plan del proyecto).
-- Se puede ejecutar más de una vez: cada paso revisa si ya existe.
--
-- Privacidad (LFPDPPP): nombre e ISH del paciente son datos personales sensibles.
-- Solo los ve quien registró al paciente y, si lo comparte, los integrantes del
-- grupo elegido. Coordinación no tiene acceso. La Edge Function "notas" nunca
-- envía nombre ni ISH al modelo.

-- Equipo de trabajo ---------------------------------------------------------------

-- Comparten equipo quienes están aceptados en un mismo proyecto o en un mismo grupo.
create or replace function public.shares_team(u uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select u = auth.uid()
      or public.is_coordinator()
      or exists (
        select 1 from public.project_members a
        join public.project_members b on b.project_id = a.project_id
        where a.user_id = auth.uid() and a.status = 'aceptado'
          and b.user_id = u and b.status = 'aceptado')
      or exists (
        select 1 from public.group_members a
        join public.group_members b on b.group_id = a.group_id
        where a.user_id = auth.uid() and b.user_id = u);
$$;

-- Personas a las que el usuario puede asignar pendientes.
create or replace function public.teammates()
returns table (id uuid)
language sql stable security definer set search_path = public
as $$
  select distinct b.user_id from public.project_members a
  join public.project_members b on b.project_id = a.project_id and b.status = 'aceptado'
  where a.user_id = auth.uid() and a.status = 'aceptado' and b.user_id <> auth.uid()
  union
  select distinct b.user_id from public.group_members a
  join public.group_members b on b.group_id = a.group_id
  where a.user_id = auth.uid() and b.user_id <> auth.uid();
$$;

revoke execute on function public.shares_team(uuid) from public, anon;
grant execute on function public.shares_team(uuid) to authenticated;
revoke execute on function public.teammates() from public, anon;
grant execute on function public.teammates() to authenticated;

-- Pendientes asignados por colaboradores ---------------------------------------

alter table public.agenda_items
  add column if not exists assigned_by uuid references public.profiles(id) on delete set null;

create or replace function public.guard_agenda()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.user_id := coalesce(new.user_id, auth.uid());
    if auth.uid() is not null then
      new.assigned_by := case when new.user_id = auth.uid() then null else auth.uid() end;
    end if;
  elsif new.user_id is distinct from old.user_id or new.assigned_by is distinct from old.assigned_by then
    raise exception 'No se puede cambiar el titular';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_agenda() from public, anon, authenticated;

drop trigger if exists agenda_items_guard on public.agenda_items;
create trigger agenda_items_guard before insert or update on public.agenda_items
  for each row execute function public.guard_agenda();

drop policy if exists agenda_owner on public.agenda_items;
drop policy if exists agenda_read on public.agenda_items;
drop policy if exists agenda_insert on public.agenda_items;
drop policy if exists agenda_update on public.agenda_items;
drop policy if exists agenda_delete on public.agenda_items;
-- El titular ve todo lo suyo; quien asignó ve lo que asignó.
create policy agenda_read on public.agenda_items for select to authenticated
  using (user_id = auth.uid() or assigned_by = auth.uid());
create policy agenda_insert on public.agenda_items for insert to authenticated
  with check (user_id = auth.uid() or public.shares_team(user_id));
create policy agenda_update on public.agenda_items for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy agenda_delete on public.agenda_items for delete to authenticated
  using (user_id = auth.uid() or (assigned_by = auth.uid() and done_at is null));

-- Tareas del proyecto creadas por integrantes ------------------------------------

alter table public.project_tasks
  add column if not exists created_by uuid references public.profiles(id) on delete set null default auth.uid();

create or replace function public.guard_task_insert()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null then
    new.created_by := auth.uid();
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_task_insert() from public, anon, authenticated;

drop trigger if exists project_tasks_guard_insert on public.project_tasks;
create trigger project_tasks_guard_insert before insert on public.project_tasks
  for each row execute function public.guard_task_insert();

-- Quien administra edita todo; quien creó la tarea la edita; el resto solo la marca.
create or replace function public.guard_task_update()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if new.project_id is distinct from old.project_id and not public.is_coordinator() then
    raise exception 'Sin permiso';
  end if;
  if new.created_by is distinct from old.created_by and not public.is_coordinator() then
    raise exception 'Sin permiso';
  end if;
  if public.can_manage(old.project_id)
     or (old.created_by = auth.uid() and public.is_member(old.project_id)) then
    new.done_by := case when new.done_at is null then null else coalesce(new.done_by, auth.uid()) end;
    return new;
  end if;
  if new.title is distinct from old.title
     or new.description is distinct from old.description
     or new.due_date is distinct from old.due_date
     or new.assignee_id is distinct from old.assignee_id
     or new.position is distinct from old.position
     or new.color is distinct from old.color then
    raise exception 'Solo quien creó la tarea o administra el proyecto puede editarla';
  end if;
  new.done_by := case when new.done_at is null then null else auth.uid() end;
  return new;
end;
$$;

drop policy if exists tasks_write on public.project_tasks;
drop policy if exists tasks_delete on public.project_tasks;
create policy tasks_write on public.project_tasks for insert to authenticated
  with check (public.can_manage(project_id) or public.is_member(project_id));
create policy tasks_delete on public.project_tasks for delete to authenticated
  using (public.can_manage(project_id) or (created_by = auth.uid() and public.is_member(project_id)));

-- Expediente -------------------------------------------------------------------

do $$ begin
  create type public.patient_status as enum ('activo', 'egresado');
exception when duplicate_object then null;
end $$;

do $$ begin
  create type public.note_kind as enum ('urgencias', 'ingreso', 'evolucion', 'operatoria');
exception when duplicate_object then null;
end $$;

create table if not exists public.patients (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  group_id        uuid references public.groups(id) on delete set null,
  full_name       text not null check (char_length(full_name) between 1 and 200),
  ish             text check (char_length(ish) <= 60),
  bed             text check (char_length(bed) <= 30),
  age             smallint check (age between 0 and 130),
  sex             text check (sex in ('F', 'M')),
  admission_date  date,
  diagnosis       text not null default '' check (char_length(diagnosis) <= 500),
  status          public.patient_status not null default 'activo',
  discharge_date  date,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
comment on table public.patients is 'Datos personales sensibles (LFPDPPP). Nunca se envían nombre ni ISH al modelo.';

create table if not exists public.clinical_notes (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients(id) on delete cascade,
  kind        public.note_kind not null,
  note_date   date not null default current_date,
  input       text not null default '' check (char_length(input) <= 20000),
  images      smallint not null default 0 check (images between 0 and 10),
  content     text not null default '' check (char_length(content) <= 60000),
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists patients_user_id_status_idx on public.patients (user_id, status);
create index if not exists patients_group_id_idx on public.patients (group_id);
create index if not exists clinical_notes_patient_id_note_date_idx on public.clinical_notes (patient_id, note_date, created_at);
create index if not exists clinical_notes_created_by_created_at_idx on public.clinical_notes (created_by, created_at);

create or replace function public.can_access_patient(p uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.patients pt
    where pt.id = p
      and (pt.user_id = auth.uid() or (pt.group_id is not null and public.is_group_member(pt.group_id)))
  );
$$;

revoke execute on function public.can_access_patient(uuid) from public, anon;
grant execute on function public.can_access_patient(uuid) to authenticated;

create or replace function public.guard_patient()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.user_id := auth.uid();
  else
    if new.user_id is distinct from old.user_id then
      raise exception 'No se puede cambiar el titular';
    end if;
    if new.group_id is distinct from old.group_id and old.user_id <> auth.uid() then
      raise exception 'Solo quien registró al paciente puede compartirlo';
    end if;
    new.updated_at := now();
  end if;
  if new.group_id is not null and new.group_id is distinct from (case when tg_op = 'UPDATE' then old.group_id end)
     and not public.is_group_member(new.group_id) then
    raise exception 'Solo puedes compartir con un grupo al que perteneces';
  end if;
  return new;
end;
$$;

create or replace function public.guard_note()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
  else
    if new.created_by is distinct from old.created_by or new.patient_id is distinct from old.patient_id then
      raise exception 'Sin permiso';
    end if;
    new.updated_at := now();
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_patient() from public, anon, authenticated;
revoke execute on function public.guard_note() from public, anon, authenticated;

drop trigger if exists patients_guard on public.patients;
create trigger patients_guard before insert or update on public.patients
  for each row execute function public.guard_patient();
drop trigger if exists clinical_notes_guard on public.clinical_notes;
create trigger clinical_notes_guard before insert or update on public.clinical_notes
  for each row execute function public.guard_note();

alter table public.patients enable row level security;
alter table public.clinical_notes enable row level security;

drop policy if exists patients_read on public.patients;
drop policy if exists patients_insert on public.patients;
drop policy if exists patients_update on public.patients;
drop policy if exists patients_delete on public.patients;
-- Columnas directas (no can_access_patient) para que insert ... returning vea la fila nueva.
create policy patients_read on public.patients for select to authenticated
  using (user_id = auth.uid() or (group_id is not null and public.is_group_member(group_id)));
create policy patients_insert on public.patients for insert to authenticated
  with check (user_id = auth.uid());
create policy patients_update on public.patients for update to authenticated
  using (user_id = auth.uid() or (group_id is not null and public.is_group_member(group_id)))
  with check (user_id = auth.uid() or (group_id is not null and public.is_group_member(group_id)));
create policy patients_delete on public.patients for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists notes_read on public.clinical_notes;
drop policy if exists notes_insert on public.clinical_notes;
drop policy if exists notes_update on public.clinical_notes;
drop policy if exists notes_delete on public.clinical_notes;
create policy notes_read on public.clinical_notes for select to authenticated
  using (public.can_access_patient(patient_id));
create policy notes_insert on public.clinical_notes for insert to authenticated
  with check (public.can_access_patient(patient_id));
create policy notes_update on public.clinical_notes for update to authenticated
  using (created_by = auth.uid() and public.can_access_patient(patient_id))
  with check (created_by = auth.uid() and public.can_access_patient(patient_id));
create policy notes_delete on public.clinical_notes for delete to authenticated
  using (created_by = auth.uid()
         or exists (select 1 from public.patients pt where pt.id = patient_id and pt.user_id = auth.uid()));
