-- Agenda personal, grupos con calendario compartido, fases y roles de proyecto,
-- coautores externos, mensajes por proyecto, asesor de investigación y
-- preferencias de congresos por subespecialidad.

-- Preferencias ---------------------------------------------------------------

-- Subespecialidades cuyos congresos el usuario pidió ver. Por omisión solo se
-- muestran congresos de especialidades troncales (cirugía general, urología, etc.).
alter table public.profiles
  add column congress_subspecialties smallint[] not null default '{}';

-- Agenda personal --------------------------------------------------------------

create type public.agenda_category as enum ('investigacion', 'clase', 'evolucion', 'dia');

create table public.agenda_items (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  category    public.agenda_category not null default 'dia',
  title       text not null check (char_length(title) between 1 and 300),
  notes       text not null default '' check (char_length(notes) <= 4000),
  due_date    date,
  due_time    time,
  done_at     timestamptz,
  created_at  timestamptz not null default now()
);
comment on table public.agenda_items is 'Pendientes personales. Nunca nombre ni expediente de pacientes: solo folio o cama.';

create or replace function public.guard_owner()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.user_id := coalesce(auth.uid(), new.user_id);
  elsif new.user_id is distinct from old.user_id then
    raise exception 'No se puede cambiar el titular';
  end if;
  return new;
end;
$$;

create trigger agenda_items_guard before insert or update on public.agenda_items
  for each row execute function public.guard_owner();

create index on public.agenda_items (user_id, done_at, due_date);

-- Grupos y calendario compartido ---------------------------------------------

create table public.groups (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(name) between 1 and 120),
  description  text not null default '',
  created_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now()
);

create table public.group_members (
  group_id    uuid not null references public.groups(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (group_id, user_id)
);

create or replace function public.is_group_member(g uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.group_members where group_id = g and user_id = auth.uid());
$$;

create type public.event_kind as enum ('clase', 'sesion', 'guardia', 'examen', 'investigacion', 'reunion', 'otro');

-- group_id nulo: evento para todos los usuarios (solo coordinación lo publica).
create table public.calendar_events (
  id           uuid primary key default gen_random_uuid(),
  group_id     uuid references public.groups(id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 200),
  description  text not null default '',
  kind         public.event_kind not null default 'otro',
  event_date   date not null,
  start_time   time,
  end_time     time,
  location     text,
  created_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now()
);

create or replace function public.guard_event()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := coalesce(auth.uid(), new.created_by);
  elsif new.created_by is distinct from old.created_by then
    raise exception 'No se puede cambiar el autor del evento';
  end if;
  return new;
end;
$$;

create trigger calendar_events_guard before insert or update on public.calendar_events
  for each row execute function public.guard_event();

create index on public.group_members (user_id);
create index on public.calendar_events (event_date);
create index on public.calendar_events (group_id);

-- Proyectos: fases, roles y autoría -------------------------------------------

create type public.project_phase as enum
  ('idea', 'protocolo', 'comite', 'recoleccion', 'analisis', 'redaccion', 'envio', 'revision', 'publicado');

alter table public.projects add column phase public.project_phase not null default 'idea';

-- Rol de cada integrante (primer autor, análisis estadístico, etc.) y orden de autoría.
-- El trigger guard_member_update ya impide que un residente modifique estas columnas.
alter table public.project_members
  add column role text check (char_length(role) <= 80),
  add column author_order smallint check (author_order between 1 and 99);

-- Coautores que no usan la plataforma (adscritos, asesores externos).
create table public.project_external_authors (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects(id) on delete cascade,
  full_name     text not null check (char_length(full_name) between 1 and 160),
  affiliation   text,
  role          text check (char_length(role) <= 80),
  author_order  smallint check (author_order between 1 and 99),
  created_at    timestamptz not null default now()
);
create index on public.project_external_authors (project_id);

-- Mensajes entre integrantes de un proyecto -----------------------------------

create table public.project_messages (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  user_id     uuid references public.profiles(id) on delete set null default auth.uid(),
  body        text not null check (char_length(body) between 1 and 4000),
  created_at  timestamptz not null default now()
);
create index on public.project_messages (project_id, created_at);

create or replace function public.guard_message()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  new.user_id := coalesce(auth.uid(), new.user_id);
  return new;
end;
$$;

create trigger project_messages_guard before insert on public.project_messages
  for each row execute function public.guard_message();

-- Asesor de investigación ------------------------------------------------------

-- Conversaciones personales (project_id nulo) o compartidas por un proyecto.
create table public.advisor_threads (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  project_id  uuid references public.projects(id) on delete cascade,
  title       text not null default 'Nueva conversación' check (char_length(title) <= 120),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create trigger advisor_threads_guard before insert or update on public.advisor_threads
  for each row execute function public.guard_owner();

create type public.advisor_role as enum ('user', 'assistant');

-- Solo la Edge Function "asesor" escribe aquí (service role).
create table public.advisor_messages (
  id          uuid primary key default gen_random_uuid(),
  thread_id   uuid not null references public.advisor_threads(id) on delete cascade,
  role        public.advisor_role not null,
  content     text not null,
  author_id   uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);

create index on public.advisor_threads (user_id, updated_at desc);
create index on public.advisor_threads (project_id);
create index on public.advisor_messages (thread_id, created_at);
create index on public.advisor_messages (author_id, created_at);

create or replace function public.can_read_thread(t uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.advisor_threads th
    where th.id = t
      and (th.user_id = auth.uid()
           or (th.project_id is not null and (public.is_coordinator() or public.is_member(th.project_id))))
  );
$$;

-- RLS --------------------------------------------------------------------------

alter table public.agenda_items             enable row level security;
alter table public.groups                   enable row level security;
alter table public.group_members            enable row level security;
alter table public.calendar_events          enable row level security;
alter table public.project_external_authors enable row level security;
alter table public.project_messages         enable row level security;
alter table public.advisor_threads          enable row level security;
alter table public.advisor_messages         enable row level security;

-- Agenda: estrictamente personal, ni coordinación la ve.
create policy agenda_owner on public.agenda_items for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy groups_read on public.groups for select to authenticated
  using (public.is_coordinator() or public.is_group_member(id));
create policy groups_write on public.groups for all to authenticated
  using (public.is_coordinator()) with check (public.is_coordinator());

create policy group_members_read on public.group_members for select to authenticated
  using (public.is_coordinator() or public.is_group_member(group_id));
create policy group_members_write on public.group_members for all to authenticated
  using (public.is_coordinator()) with check (public.is_coordinator());

create policy events_read on public.calendar_events for select to authenticated
  using (group_id is null or public.is_coordinator() or public.is_group_member(group_id));
create policy events_insert on public.calendar_events for insert to authenticated
  with check (public.is_coordinator() or (group_id is not null and public.is_group_member(group_id)));
create policy events_update on public.calendar_events for update to authenticated
  using (public.is_coordinator() or created_by = auth.uid())
  with check (public.is_coordinator() or (created_by = auth.uid() and group_id is not null and public.is_group_member(group_id)));
create policy events_delete on public.calendar_events for delete to authenticated
  using (public.is_coordinator() or created_by = auth.uid());

create policy ext_authors_read on public.project_external_authors for select to authenticated
  using (public.is_coordinator() or public.is_member(project_id));
create policy ext_authors_write on public.project_external_authors for all to authenticated
  using (public.is_coordinator()) with check (public.is_coordinator());

create policy messages_read on public.project_messages for select to authenticated
  using (public.is_coordinator() or public.is_member(project_id));
create policy messages_insert on public.project_messages for insert to authenticated
  with check (public.is_coordinator() or public.is_member(project_id));
create policy messages_delete on public.project_messages for delete to authenticated
  using (public.is_coordinator() or user_id = auth.uid());

create policy threads_read on public.advisor_threads for select to authenticated
  using (user_id = auth.uid()
         or (project_id is not null and (public.is_coordinator() or public.is_member(project_id))));
create policy threads_insert on public.advisor_threads for insert to authenticated
  with check (user_id = auth.uid()
              and (project_id is null or public.is_coordinator() or public.is_member(project_id)));
create policy threads_update on public.advisor_threads for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy threads_delete on public.advisor_threads for delete to authenticated
  using (user_id = auth.uid() or (project_id is not null and public.is_coordinator()));

create policy advisor_messages_read on public.advisor_messages for select to authenticated
  using (public.can_read_thread(thread_id));

-- Permisos de funciones auxiliares.
revoke execute on function public.is_group_member(uuid) from public, anon;
grant execute on function public.is_group_member(uuid) to authenticated;
revoke execute on function public.can_read_thread(uuid) from public, anon;
grant execute on function public.can_read_thread(uuid) to authenticated;

-- Mensajes en tiempo real (Supabase Realtime respeta RLS).
do $$
begin
  alter publication supabase_realtime add table public.project_messages;
exception when undefined_object then
  raise notice 'Publicación supabase_realtime no encontrada; los mensajes se actualizarán al recargar.';
end;
$$;
