-- Ruta guiada de investigación, seguimiento del equipo, envíos a revistas y
-- congresos, banco de ideas y plan personal de congresos.
-- Se puede ejecutar más de una vez sin error.

-- Celular para recordatorios por WhatsApp ----------------------------------------

alter table public.profiles add column if not exists phone text;
alter table public.profiles drop constraint if exists profiles_phone_check;
alter table public.profiles add constraint profiles_phone_check
  check (phone is null or phone ~ '^[0-9+ ()-]{7,20}$');

alter table public.project_external_authors add column if not exists phone text;
alter table public.project_external_authors drop constraint if exists project_external_authors_phone_check;
alter table public.project_external_authors add constraint project_external_authors_phone_check
  check (phone is null or phone ~ '^[0-9+ ()-]{7,20}$');

-- Contactos del equipo: solo para integrantes aceptados o quien administra.
create or replace function public.project_contacts(p uuid)
returns table (user_id uuid, full_name text, phone text, residency_year smallint, role public.user_role)
language sql stable security definer set search_path = public
as $$
  select pr.id, pr.full_name, pr.phone, pr.residency_year, pr.role
  from public.project_members m
  join public.profiles pr on pr.id = m.user_id
  where m.project_id = p and m.status in ('aceptado', 'invitado')
    and (public.is_member(p) or public.can_manage(p));
$$;
revoke execute on function public.project_contacts(uuid) from public, anon;
grant execute on function public.project_contacts(uuid) to authenticated;

-- Proyecto: tipo de estudio, fechas de la ruta, bloqueo y seguimiento ------------

alter table public.projects add column if not exists study_type text;
alter table public.projects add column if not exists start_date date;
alter table public.projects add column if not exists target_date date;
alter table public.projects add column if not exists blocker text;
alter table public.projects add column if not exists follow_up_weeks smallint;
alter table public.projects add column if not exists question text;
alter table public.projects drop constraint if exists projects_study_type_check;
alter table public.projects add constraint projects_study_type_check
  check (study_type is null or study_type in ('rs-ma', 'rs', 'rc', 'sc', 'cr', 'pp', 'ta', 'bd', 'otro'));
alter table public.projects drop constraint if exists projects_blocker_check;
alter table public.projects add constraint projects_blocker_check check (blocker is null or char_length(blocker) <= 300);
alter table public.projects drop constraint if exists projects_follow_up_check;
alter table public.projects add constraint projects_follow_up_check check (follow_up_weeks is null or follow_up_weeks between 1 and 12);
alter table public.projects drop constraint if exists projects_question_check;
alter table public.projects add constraint projects_question_check check (question is null or char_length(question) <= 1000);

-- Tareas: fase, inicio y guía para aprender a hacerla -----------------------------

alter table public.project_tasks add column if not exists phase public.project_phase;
alter table public.project_tasks add column if not exists start_date date;
alter table public.project_tasks add column if not exists guide text not null default '';
alter table public.project_tasks drop constraint if exists project_tasks_guide_check;
alter table public.project_tasks add constraint project_tasks_guide_check check (char_length(guide) <= 2000);
create index if not exists project_tasks_assignee_due_idx on public.project_tasks (assignee_id, due_date);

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
     or new.start_date is distinct from old.start_date
     or new.assignee_id is distinct from old.assignee_id
     or new.position is distinct from old.position
     or new.color is distinct from old.color
     or new.phase is distinct from old.phase
     or new.guide is distinct from old.guide then
    raise exception 'Solo quien creó la tarea o administra el proyecto puede editarla';
  end if;
  new.done_by := case when new.done_at is null then null else auth.uid() end;
  return new;
end;
$$;

-- Recordatorios enviados ("Ya le escribí") ---------------------------------------

create table if not exists public.project_nudges (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  to_user     uuid references public.profiles(id) on delete cascade,
  to_external uuid references public.project_external_authors(id) on delete cascade,
  tone        text not null check (char_length(tone) <= 30),
  sent_by     uuid references public.profiles(id) on delete set null default auth.uid(),
  sent_at     timestamptz not null default now(),
  check (to_user is not null or to_external is not null)
);
create index if not exists project_nudges_project_idx on public.project_nudges (project_id, sent_at desc);

create or replace function public.guard_nudge()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null then
    new.sent_by := auth.uid();
    new.sent_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists project_nudges_guard on public.project_nudges;
create trigger project_nudges_guard before insert on public.project_nudges
  for each row execute function public.guard_nudge();

alter table public.project_nudges enable row level security;
drop policy if exists nudges_read on public.project_nudges;
create policy nudges_read on public.project_nudges for select to authenticated
  using (public.is_member(project_id) or public.can_manage(project_id));
drop policy if exists nudges_insert on public.project_nudges;
create policy nudges_insert on public.project_nudges for insert to authenticated
  with check (public.is_member(project_id) or public.can_manage(project_id));
drop policy if exists nudges_delete on public.project_nudges;
create policy nudges_delete on public.project_nudges for delete to authenticated
  using (sent_by = auth.uid());

-- Envíos a revistas y congresos --------------------------------------------------

do $$ begin
  create type public.submission_kind as enum ('revista', 'congreso');
exception when duplicate_object then null; end $$;

create table if not exists public.submissions (
  id             uuid primary key default gen_random_uuid(),
  project_id     uuid not null references public.projects(id) on delete cascade,
  kind           public.submission_kind not null default 'revista',
  venue          text not null check (char_length(venue) between 1 and 200),
  congress_id    uuid references public.congresses(id) on delete set null,
  status         text not null default 'Por enviar' check (status in (
                   'Por enviar', 'Enviado', 'En revisión editorial', 'En revisión por pares',
                   'Cambios mayores', 'Cambios menores', 'Aceptado', 'Rechazado', 'Publicado', 'Presentado')),
  submitted_on   date,
  status_date    date,
  response_due   date,
  external_id    text check (char_length(external_id) <= 80),
  alternatives   text check (char_length(alternatives) <= 300),
  format         text check (format in ('Cartel', 'Oral', 'Video')),
  event_date     date,
  url            text check (url is null or url ~ '^https://'),
  notes          text not null default '' check (char_length(notes) <= 2000),
  history        jsonb not null default '[]'::jsonb,
  created_by     uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists submissions_project_idx on public.submissions (project_id);

create or replace function public.guard_submission()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then new.created_by := auth.uid(); end if;
    new.history := jsonb_build_array(jsonb_build_object('status', new.status, 'date', coalesce(new.status_date, current_date)));
  else
    if auth.uid() is not null and (new.created_by is distinct from old.created_by or new.project_id is distinct from old.project_id) then
      raise exception 'Sin permiso';
    end if;
    if new.status is distinct from old.status then
      new.status_date := coalesce(nullif(new.status_date, old.status_date), current_date);
      new.history := old.history || jsonb_build_object('status', new.status, 'date', new.status_date);
    else
      new.history := old.history;
    end if;
    new.updated_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists submissions_guard on public.submissions;
create trigger submissions_guard before insert or update on public.submissions
  for each row execute function public.guard_submission();

alter table public.submissions enable row level security;
drop policy if exists submissions_read on public.submissions;
create policy submissions_read on public.submissions for select to authenticated
  using (public.is_member(project_id) or public.can_manage(project_id));
drop policy if exists submissions_insert on public.submissions;
create policy submissions_insert on public.submissions for insert to authenticated
  with check (public.is_member(project_id) or public.can_manage(project_id));
drop policy if exists submissions_update on public.submissions;
create policy submissions_update on public.submissions for update to authenticated
  using (public.is_member(project_id) or public.can_manage(project_id))
  with check (public.is_member(project_id) or public.can_manage(project_id));
drop policy if exists submissions_delete on public.submissions;
create policy submissions_delete on public.submissions for delete to authenticated
  using (public.can_manage(project_id) or created_by = auth.uid());

-- Banco de ideas -----------------------------------------------------------------

create table if not exists public.ideas (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  title       text not null check (char_length(title) between 1 and 200),
  description text not null default '' check (char_length(description) <= 4000),
  status      text not null default 'nueva' check (status in ('nueva', 'evaluando', 'convertida', 'descartada')),
  shared      boolean not null default false,
  proposal    jsonb,
  project_id  uuid references public.projects(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists ideas_user_idx on public.ideas (user_id, created_at desc);

create or replace function public.guard_idea()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      new.user_id := auth.uid();
    elsif new.user_id is distinct from old.user_id then
      raise exception 'Sin permiso';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists ideas_guard on public.ideas;
create trigger ideas_guard before insert or update on public.ideas
  for each row execute function public.guard_idea();

alter table public.ideas enable row level security;
drop policy if exists ideas_read on public.ideas;
create policy ideas_read on public.ideas for select to authenticated
  using (user_id = auth.uid() or shared or public.is_coordinator());
drop policy if exists ideas_insert on public.ideas;
create policy ideas_insert on public.ideas for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists ideas_update on public.ideas;
create policy ideas_update on public.ideas for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists ideas_delete on public.ideas;
create policy ideas_delete on public.ideas for delete to authenticated
  using (user_id = auth.uid() or public.is_coordinator());

-- Plan personal de congresos (estrella y decisión) --------------------------------

create table if not exists public.congress_plans (
  user_id     uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  congress_id uuid not null references public.congresses(id) on delete cascade,
  decision    text not null default 'por_decidir' check (decision in ('por_decidir', 'si', 'no')),
  created_at  timestamptz not null default now(),
  primary key (user_id, congress_id)
);
alter table public.congress_plans enable row level security;
drop policy if exists congress_plans_owner on public.congress_plans;
create policy congress_plans_owner on public.congress_plans for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Uso de IA por usuario (límite diario de la función guia) -----------------------

create table if not exists public.ai_usage (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  fn         text not null,
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_user_idx on public.ai_usage (user_id, created_at desc);
alter table public.ai_usage enable row level security;
drop policy if exists ai_usage_read on public.ai_usage;
create policy ai_usage_read on public.ai_usage for select to authenticated
  using (user_id = auth.uid());
