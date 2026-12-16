-- 8. Estudio, comunidad (programas, presencia, mensajes directos, actividad),
-- gestor de referencias y documentos compartidos.
-- Se puede ejecutar más de una vez sin error.
-- Requiere las migraciones anteriores, en especial la 6 (20261212000001) y la 7 (20261213000001).

do $$
begin
  if to_regprocedure('public.shares_team(uuid)') is null then
    raise exception 'Falta la migración 6: ejecuta primero 20261212000001_expediente_y_pendientes_compartidos.sql';
  end if;
  if to_regclass('public.submissions') is null then
    raise exception 'Falta la migración 7: ejecuta primero 20261213000001_ruta_guiada_y_seguimiento.sql';
  end if;
end $$;

-- Perfil: última conexión y frecuencia de avisos ---------------------------------

alter table public.profiles add column if not exists last_seen_at timestamptz;
alter table public.profiles add column if not exists follow_frequency text not null default 'semanal';
alter table public.profiles drop constraint if exists profiles_follow_frequency_check;
alter table public.profiles add constraint profiles_follow_frequency_check check (follow_frequency in ('semanal', 'diario'));

create or replace function public.touch_presence()
returns void
language sql security definer set search_path = public
as $$
  update public.profiles set last_seen_at = now() where id = auth.uid();
$$;
revoke execute on function public.touch_presence() from public, anon;
grant execute on function public.touch_presence() to authenticated;

-- Guardias como categoría de agenda.
alter type public.agenda_category add value if not exists 'guardia';

-- Función genérica: el titular de la fila es quien la crea y no cambia.
create or replace function public.own_row()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then new.user_id := auth.uid(); end if;
  else
    new.user_id := old.user_id;
  end if;
  return new;
end;
$$;

-- Programas (ej. Cirugía General ABC 2027 al 2028) --------------------------------

create table if not exists public.programs (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(name) between 3 and 120),
  description  text not null default '' check (char_length(description) <= 1000),
  specialty_id smallint references public.specialties(id),
  start_date   date,
  end_date     date,
  open         boolean not null default true,
  created_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now()
);

create table if not exists public.program_members (
  program_id uuid not null references public.programs(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  role       text not null default 'integrante' check (role in ('admin', 'integrante')),
  status     text not null default 'aceptado' check (status in ('aceptado', 'solicitado')),
  joined_at  timestamptz not null default now(),
  primary key (program_id, user_id)
);
create index if not exists program_members_user_idx on public.program_members (user_id);

create or replace function public.is_program_member(p uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.program_members where program_id = p and user_id = auth.uid() and status = 'aceptado');
$$;

create or replace function public.is_program_admin(p uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.is_coordinator() or exists (
    select 1 from public.program_members where program_id = p and user_id = auth.uid() and status = 'aceptado' and role = 'admin');
$$;

-- Comparte un programa con el usuario actual.
create or replace function public.program_peer(u uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.program_members a
    join public.program_members b on b.program_id = a.program_id and b.status = 'aceptado'
    where a.user_id = auth.uid() and a.status = 'aceptado' and b.user_id = u);
$$;

-- Coordinación, o quien administra un programa en el que u está inscrito (aceptado o solicitado).
create or replace function public.manages_user(u uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.is_coordinator() or exists (
    select 1 from public.program_members a
    join public.program_members b on b.program_id = a.program_id
    where a.user_id = auth.uid() and a.status = 'aceptado' and a.role = 'admin' and b.user_id = u);
$$;

create or replace function public.can_message(u uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select u <> auth.uid() and (
    public.shares_team(u) or public.program_peer(u) or public.manages_user(u)
    or exists (select 1 from public.profiles where id = u and role = 'coordinador')
    or exists (
      select 1 from public.program_members a
      join public.program_members b on b.program_id = a.program_id and b.role = 'admin' and b.status = 'aceptado'
      where a.user_id = auth.uid() and b.user_id = u));
$$;

create or replace function public.after_program_insert()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null then
    insert into public.program_members (program_id, user_id, role, status)
    values (new.id, auth.uid(), 'admin', 'aceptado') on conflict do nothing;
  end if;
  return new;
end;
$$;

create or replace function public.guard_program()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' then new.created_by := auth.uid();
    else new.created_by := old.created_by; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists programs_guard on public.programs;
create trigger programs_guard before insert or update on public.programs
  for each row execute function public.guard_program();
drop trigger if exists programs_after_insert on public.programs;
create trigger programs_after_insert after insert on public.programs
  for each row execute function public.after_program_insert();

-- Quien no administra solo se inscribe a sí mismo como integrante; el estado depende de si el programa es abierto.
create or replace function public.guard_program_member()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  is_open boolean;
begin
  if auth.uid() is null or public.is_program_admin(new.program_id)
     or (tg_op = 'INSERT' and exists (select 1 from public.programs where id = new.program_id and created_by = auth.uid())) then
    if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id then raise exception 'Sin permiso'; end if;
    return new;
  end if;
  if tg_op = 'UPDATE' then
    raise exception 'Solo quien administra el programa cambia roles o solicitudes';
  end if;
  select open into is_open from public.programs where id = new.program_id;
  new.user_id := auth.uid();
  new.role := 'integrante';
  new.status := case when coalesce(is_open, false) then 'aceptado' else 'solicitado' end;
  new.joined_at := now();
  return new;
end;
$$;
drop trigger if exists program_members_guard on public.program_members;
create trigger program_members_guard before insert or update on public.program_members
  for each row execute function public.guard_program_member();

-- Inscripción desde el registro: options.data.program_id.
create or replace function public.join_program_on_signup()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  pid text;
  is_open boolean;
begin
  select raw_user_meta_data->>'program_id' into pid from auth.users where id = new.id;
  if pid ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select open into is_open from public.programs where id = pid::uuid;
    if found then
      insert into public.program_members (program_id, user_id, role, status)
      values (pid::uuid, new.id, 'integrante', case when is_open then 'aceptado' else 'solicitado' end)
      on conflict do nothing;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_join_program on public.profiles;
create trigger profiles_join_program after insert on public.profiles
  for each row execute function public.join_program_on_signup();

alter table public.programs enable row level security;
drop policy if exists programs_read on public.programs;
create policy programs_read on public.programs for select to authenticated using (true);
drop policy if exists programs_read_anon on public.programs;
create policy programs_read_anon on public.programs for select to anon using (open);
drop policy if exists programs_insert on public.programs;
create policy programs_insert on public.programs for insert to authenticated with check (true);
drop policy if exists programs_update on public.programs;
create policy programs_update on public.programs for update to authenticated
  using (public.is_program_admin(id)) with check (public.is_program_admin(id));
drop policy if exists programs_delete on public.programs;
create policy programs_delete on public.programs for delete to authenticated using (public.is_program_admin(id));

alter table public.program_members enable row level security;
drop policy if exists program_members_read on public.program_members;
create policy program_members_read on public.program_members for select to authenticated
  using (user_id = auth.uid() or public.is_program_member(program_id) or public.is_program_admin(program_id));
drop policy if exists program_members_insert on public.program_members;
create policy program_members_insert on public.program_members for insert to authenticated with check (true);
drop policy if exists program_members_update on public.program_members;
create policy program_members_update on public.program_members for update to authenticated
  using (public.is_program_admin(program_id)) with check (public.is_program_admin(program_id));
drop policy if exists program_members_delete on public.program_members;
create policy program_members_delete on public.program_members for delete to authenticated
  using (user_id = auth.uid() or public.is_program_admin(program_id));

-- Estado de conexión de quienes puedo contactar.
create or replace function public.people_status()
returns table (id uuid, last_seen_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select p.id, p.last_seen_at from public.profiles p
  where p.id <> auth.uid() and (public.can_message(p.id) or public.manages_user(p.id));
$$;
revoke execute on function public.people_status() from public, anon;
grant execute on function public.people_status() to authenticated;

-- Pendientes: quien administra un programa puede asignarlos a sus integrantes (guardias, clases).
drop policy if exists agenda_insert on public.agenda_items;
create policy agenda_insert on public.agenda_items for insert to authenticated
  with check (user_id = auth.uid() or public.shares_team(user_id) or public.manages_user(user_id));

-- Mensajes directos -------------------------------------------------------------

create table if not exists public.direct_messages (
  id           uuid primary key default gen_random_uuid(),
  sender_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  body         text not null check (char_length(body) between 1 and 4000),
  created_at   timestamptz not null default now(),
  read_at      timestamptz,
  check (sender_id <> recipient_id)
);
create index if not exists direct_messages_pair_idx on public.direct_messages (sender_id, recipient_id, created_at desc);
create index if not exists direct_messages_recipient_idx on public.direct_messages (recipient_id, read_at);

create or replace function public.guard_direct_message()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'INSERT' then
    new.sender_id := auth.uid();
    new.created_at := now();
    new.read_at := null;
  elsif new.sender_id is distinct from old.sender_id or new.recipient_id is distinct from old.recipient_id
     or new.body is distinct from old.body or new.created_at is distinct from old.created_at then
    raise exception 'Solo se puede marcar como leído';
  end if;
  return new;
end;
$$;
drop trigger if exists direct_messages_guard on public.direct_messages;
create trigger direct_messages_guard before insert or update on public.direct_messages
  for each row execute function public.guard_direct_message();

alter table public.direct_messages enable row level security;
drop policy if exists dm_read on public.direct_messages;
create policy dm_read on public.direct_messages for select to authenticated
  using (sender_id = auth.uid() or recipient_id = auth.uid());
drop policy if exists dm_insert on public.direct_messages;
create policy dm_insert on public.direct_messages for insert to authenticated
  with check (public.can_message(recipient_id));
drop policy if exists dm_update on public.direct_messages;
create policy dm_update on public.direct_messages for update to authenticated
  using (recipient_id = auth.uid()) with check (recipient_id = auth.uid());
drop policy if exists dm_delete on public.direct_messages;
create policy dm_delete on public.direct_messages for delete to authenticated using (sender_id = auth.uid());

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'direct_messages') then
    alter publication supabase_realtime add table public.direct_messages;
  end if;
exception when undefined_object then
  raise notice 'Publicación supabase_realtime no encontrada; los mensajes se actualizarán al recargar.';
end;
$$;

-- Documentos compartidos fuera de un proyecto (Docs, Hojas, Presentaciones) -------

create table if not exists public.shared_docs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  program_id uuid references public.programs(id) on delete set null,
  title      text not null check (char_length(title) between 1 and 200),
  url        text not null check (url ~ '^https://'),
  kind       text not null default 'documento' check (kind in ('carpeta', 'documento', 'hoja', 'presentacion', 'pdf', 'enlace')),
  google_id  text,
  created_at timestamptz not null default now()
);
drop trigger if exists shared_docs_owner on public.shared_docs;
create trigger shared_docs_owner before insert or update on public.shared_docs
  for each row execute function public.own_row();
alter table public.shared_docs enable row level security;
drop policy if exists shared_docs_read on public.shared_docs;
create policy shared_docs_read on public.shared_docs for select to authenticated
  using (user_id = auth.uid() or (program_id is not null and (public.is_program_member(program_id) or public.is_program_admin(program_id))));
drop policy if exists shared_docs_insert on public.shared_docs;
create policy shared_docs_insert on public.shared_docs for insert to authenticated
  with check (program_id is null or public.is_program_member(program_id) or public.is_program_admin(program_id));
drop policy if exists shared_docs_update on public.shared_docs;
create policy shared_docs_update on public.shared_docs for update to authenticated
  using (user_id = auth.uid()) with check (program_id is null or public.is_program_member(program_id) or public.is_program_admin(program_id));
drop policy if exists shared_docs_delete on public.shared_docs;
create policy shared_docs_delete on public.shared_docs for delete to authenticated
  using (user_id = auth.uid() or (program_id is not null and public.is_program_admin(program_id)));

-- Estudio -----------------------------------------------------------------------

create table if not exists public.study_plans (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  program_id  uuid references public.programs(id) on delete set null,
  title       text not null check (char_length(title) between 1 and 200),
  description text not null default '' check (char_length(description) <= 2000),
  start_date  date,
  end_date    date,
  source_text text not null default '' check (char_length(source_text) <= 60000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.study_topics (
  id         uuid primary key default gen_random_uuid(),
  plan_id    uuid not null references public.study_plans(id) on delete cascade,
  parent_id  uuid references public.study_topics(id) on delete cascade,
  month      date,
  title      text not null check (char_length(title) between 1 and 300),
  summary    text not null default '' check (char_length(summary) <= 2000),
  guide      text not null default '' check (char_length(guide) <= 60000),
  position   integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists study_topics_plan_idx on public.study_topics (plan_id, month, position);

create or replace function public.can_read_plan(p uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.study_plans s where s.id = p and (
    s.user_id = auth.uid() or public.is_coordinator()
    or (s.program_id is not null and (public.is_program_member(s.program_id) or public.is_program_admin(s.program_id)))));
$$;

create or replace function public.can_edit_plan(p uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.study_plans s where s.id = p and (
    s.user_id = auth.uid() or (s.program_id is not null and public.is_program_admin(s.program_id))));
$$;

create or replace function public.can_read_topic(t uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.study_topics where id = t and public.can_read_plan(plan_id));
$$;

create or replace function public.can_edit_topic(t uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.study_topics where id = t and public.can_edit_plan(plan_id));
$$;

drop trigger if exists study_plans_owner on public.study_plans;
create trigger study_plans_owner before insert or update on public.study_plans
  for each row execute function public.own_row();

alter table public.study_plans enable row level security;
drop policy if exists study_plans_read on public.study_plans;
create policy study_plans_read on public.study_plans for select to authenticated using (public.can_read_plan(id));
drop policy if exists study_plans_insert on public.study_plans;
create policy study_plans_insert on public.study_plans for insert to authenticated
  with check (program_id is null or public.is_program_admin(program_id));
drop policy if exists study_plans_update on public.study_plans;
create policy study_plans_update on public.study_plans for update to authenticated
  using (public.can_edit_plan(id)) with check (program_id is null or public.is_program_admin(program_id));
drop policy if exists study_plans_delete on public.study_plans;
create policy study_plans_delete on public.study_plans for delete to authenticated using (user_id = auth.uid());

alter table public.study_topics enable row level security;
drop policy if exists study_topics_read on public.study_topics;
create policy study_topics_read on public.study_topics for select to authenticated using (public.can_read_plan(plan_id));
drop policy if exists study_topics_write on public.study_topics;
create policy study_topics_write on public.study_topics for all to authenticated
  using (public.can_edit_plan(plan_id)) with check (public.can_edit_plan(plan_id));

-- Fuentes: PDF, Word o texto. El texto se extrae en el navegador y se guarda en fragmentos buscables.
create table if not exists public.study_sources (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  plan_id    uuid references public.study_plans(id) on delete set null,
  topic_id   uuid references public.study_topics(id) on delete set null,
  title      text not null check (char_length(title) between 1 and 300),
  kind       text not null default 'pdf' check (kind in ('pdf', 'docx', 'texto', 'web')),
  pages      integer,
  chars      integer,
  created_at timestamptz not null default now()
);
drop trigger if exists study_sources_owner on public.study_sources;
create trigger study_sources_owner before insert or update on public.study_sources
  for each row execute function public.own_row();

create table if not exists public.study_chunks (
  id        bigint generated always as identity primary key,
  source_id uuid not null references public.study_sources(id) on delete cascade,
  idx       integer not null,
  page      integer,
  content   text not null check (char_length(content) <= 8000),
  tsv       tsvector generated always as (to_tsvector('spanish', content)) stored
);
create index if not exists study_chunks_tsv_idx on public.study_chunks using gin (tsv);
create index if not exists study_chunks_source_idx on public.study_chunks (source_id, idx);

create or replace function public.can_read_source(s uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.study_sources x where x.id = s and (
    x.user_id = auth.uid() or (x.plan_id is not null and public.can_read_plan(x.plan_id))));
$$;

alter table public.study_sources enable row level security;
drop policy if exists study_sources_read on public.study_sources;
create policy study_sources_read on public.study_sources for select to authenticated using (public.can_read_source(id));
drop policy if exists study_sources_insert on public.study_sources;
create policy study_sources_insert on public.study_sources for insert to authenticated
  with check ((plan_id is null or public.can_edit_plan(plan_id)) and (topic_id is null or public.can_edit_topic(topic_id)));
drop policy if exists study_sources_update on public.study_sources;
create policy study_sources_update on public.study_sources for update to authenticated
  using (user_id = auth.uid()) with check ((plan_id is null or public.can_edit_plan(plan_id)) and (topic_id is null or public.can_edit_topic(topic_id)));
drop policy if exists study_sources_delete on public.study_sources;
create policy study_sources_delete on public.study_sources for delete to authenticated using (user_id = auth.uid());

alter table public.study_chunks enable row level security;
drop policy if exists study_chunks_read on public.study_chunks;
create policy study_chunks_read on public.study_chunks for select to authenticated using (public.can_read_source(source_id));
drop policy if exists study_chunks_insert on public.study_chunks;
create policy study_chunks_insert on public.study_chunks for insert to authenticated
  with check (exists (select 1 from public.study_sources where id = source_id and user_id = auth.uid()));

-- Búsqueda en fuentes (con RLS del usuario). Une términos con OR y ordena por relevancia.
create or replace function public.search_chunks(q text, p_plan uuid default null, p_source uuid default null, n integer default 8)
returns table (source_id uuid, title text, page integer, content text, rank real)
language sql stable set search_path = public
as $$
  with query as (
    select to_tsquery('spanish', nullif(replace(plainto_tsquery('spanish', coalesce(q, ''))::text, '&', '|'), '')) as tq
  )
  select c.source_id, s.title, c.page, c.content, ts_rank(c.tsv, query.tq) as rank
  from public.study_chunks c
  join public.study_sources s on s.id = c.source_id
  cross join query
  where query.tq is not null and c.tsv @@ query.tq
    and (p_source is null or c.source_id = p_source)
    and (p_plan is null or s.plan_id = p_plan or s.plan_id is null)
  order by rank desc
  limit least(greatest(n, 1), 30);
$$;
grant execute on function public.search_chunks(text, uuid, uuid, integer) to authenticated;

-- Tarjetas con repetición espaciada (SM 2), personales.
create table if not exists public.flashcards (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  plan_id       uuid references public.study_plans(id) on delete set null,
  topic_id      uuid references public.study_topics(id) on delete set null,
  front         text not null check (char_length(front) between 1 and 1000),
  back          text not null check (char_length(back) between 1 and 3000),
  source        text not null default '' check (char_length(source) <= 500),
  ease          real not null default 2.5,
  interval_days integer not null default 0,
  reps          integer not null default 0,
  lapses        integer not null default 0,
  due           date not null default current_date,
  suspended     boolean not null default false,
  created_at    timestamptz not null default now()
);
create index if not exists flashcards_due_idx on public.flashcards (user_id, due) where not suspended;
drop trigger if exists flashcards_owner on public.flashcards;
create trigger flashcards_owner before insert or update on public.flashcards
  for each row execute function public.own_row();
alter table public.flashcards enable row level security;
drop policy if exists flashcards_owner on public.flashcards;
create policy flashcards_owner on public.flashcards for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and (plan_id is null or public.can_read_plan(plan_id)));

create table if not exists public.study_reviews (
  id          bigint generated always as identity primary key,
  card_id     uuid references public.flashcards(id) on delete set null,
  user_id     uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  grade       smallint not null check (grade between 0 and 3),
  reviewed_at timestamptz not null default now()
);
create index if not exists study_reviews_user_idx on public.study_reviews (user_id, reviewed_at desc);
drop trigger if exists study_reviews_owner on public.study_reviews;
create trigger study_reviews_owner before insert or update on public.study_reviews
  for each row execute function public.own_row();
alter table public.study_reviews enable row level security;
drop policy if exists study_reviews_read on public.study_reviews;
create policy study_reviews_read on public.study_reviews for select to authenticated
  using (user_id = auth.uid() or public.manages_user(user_id));
drop policy if exists study_reviews_insert on public.study_reviews;
create policy study_reviews_insert on public.study_reviews for insert to authenticated with check (true);

-- Evaluaciones: práctica, mensual o final. Compartidas solo si las crea quien edita el plan.
create table if not exists public.quizzes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  plan_id    uuid not null references public.study_plans(id) on delete cascade,
  topic_id   uuid references public.study_topics(id) on delete cascade,
  title      text not null check (char_length(title) between 1 and 200),
  kind       text not null default 'practica' check (kind in ('practica', 'mensual', 'final')),
  month      date,
  shared     boolean not null default false,
  questions  jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
drop trigger if exists quizzes_owner on public.quizzes;
create trigger quizzes_owner before insert or update on public.quizzes
  for each row execute function public.own_row();
alter table public.quizzes enable row level security;
drop policy if exists quizzes_read on public.quizzes;
create policy quizzes_read on public.quizzes for select to authenticated
  using (user_id = auth.uid() or (shared and public.can_read_plan(plan_id)));
drop policy if exists quizzes_insert on public.quizzes;
create policy quizzes_insert on public.quizzes for insert to authenticated
  with check (public.can_read_plan(plan_id) and (not shared or public.can_edit_plan(plan_id)));
drop policy if exists quizzes_update on public.quizzes;
create policy quizzes_update on public.quizzes for update to authenticated
  using (user_id = auth.uid()) with check (not shared or public.can_edit_plan(plan_id));
drop policy if exists quizzes_delete on public.quizzes;
create policy quizzes_delete on public.quizzes for delete to authenticated using (user_id = auth.uid());

create table if not exists public.quiz_attempts (
  id         uuid primary key default gen_random_uuid(),
  quiz_id    uuid not null references public.quizzes(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  answers    jsonb not null default '[]'::jsonb,
  feedback   jsonb not null default '[]'::jsonb,
  score      numeric(5, 2),
  created_at timestamptz not null default now()
);
drop trigger if exists quiz_attempts_owner on public.quiz_attempts;
create trigger quiz_attempts_owner before insert or update on public.quiz_attempts
  for each row execute function public.own_row();
alter table public.quiz_attempts enable row level security;
drop policy if exists quiz_attempts_read on public.quiz_attempts;
create policy quiz_attempts_read on public.quiz_attempts for select to authenticated
  using (user_id = auth.uid() or public.manages_user(user_id));
drop policy if exists quiz_attempts_insert on public.quiz_attempts;
create policy quiz_attempts_insert on public.quiz_attempts for insert to authenticated
  with check (exists (select 1 from public.quizzes q where q.id = quiz_id and (q.user_id = auth.uid() or (q.shared and public.can_read_plan(q.plan_id)))));
drop policy if exists quiz_attempts_update on public.quiz_attempts;
create policy quiz_attempts_update on public.quiz_attempts for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Presentaciones por tema.
create table if not exists public.presentations (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  topic_id   uuid not null references public.study_topics(id) on delete cascade,
  title      text not null check (char_length(title) between 1 and 200),
  shared     boolean not null default false,
  slides     jsonb not null default '[]'::jsonb,
  sources    jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);
drop trigger if exists presentations_owner on public.presentations;
create trigger presentations_owner before insert or update on public.presentations
  for each row execute function public.own_row();
alter table public.presentations enable row level security;
drop policy if exists presentations_read on public.presentations;
create policy presentations_read on public.presentations for select to authenticated
  using (user_id = auth.uid() or (shared and public.can_read_topic(topic_id)));
drop policy if exists presentations_insert on public.presentations;
create policy presentations_insert on public.presentations for insert to authenticated
  with check (public.can_read_topic(topic_id) and (not shared or public.can_edit_topic(topic_id)));
drop policy if exists presentations_update on public.presentations;
create policy presentations_update on public.presentations for update to authenticated
  using (user_id = auth.uid()) with check (not shared or public.can_edit_topic(topic_id));
drop policy if exists presentations_delete on public.presentations;
create policy presentations_delete on public.presentations for delete to authenticated using (user_id = auth.uid());

-- Gestor de referencias -----------------------------------------------------------

create table if not exists public.refs (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  project_id     uuid references public.projects(id) on delete cascade,
  topic_id       uuid references public.study_topics(id) on delete cascade,
  kind           text not null default 'articulo' check (kind in ('articulo', 'libro', 'capitulo', 'guia', 'web', 'tesis', 'otro')),
  title          text not null check (char_length(title) between 1 and 1000),
  authors        jsonb not null default '[]'::jsonb,
  editors        jsonb not null default '[]'::jsonb,
  container      text check (char_length(container) <= 500),
  container_abbr text check (char_length(container_abbr) <= 200),
  year           smallint,
  volume         text check (char_length(volume) <= 40),
  issue          text check (char_length(issue) <= 40),
  pages          text check (char_length(pages) <= 40),
  doi            text check (char_length(doi) <= 200),
  pmid           text check (pmid ~ '^[0-9]{1,10}$'),
  url            text check (url ~ '^https?://'),
  publisher      text check (char_length(publisher) <= 300),
  place          text check (char_length(place) <= 200),
  edition        text check (char_length(edition) <= 40),
  accessed       date,
  abstract       text check (char_length(abstract) <= 10000),
  notes          text not null default '' check (char_length(notes) <= 4000),
  tags           text[] not null default '{}',
  position       integer not null default 0,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists refs_user_idx on public.refs (user_id, created_at desc);
create index if not exists refs_project_idx on public.refs (project_id, position);
create index if not exists refs_topic_idx on public.refs (topic_id);
drop trigger if exists refs_owner on public.refs;
create trigger refs_owner before insert or update on public.refs
  for each row execute function public.own_row();

alter table public.refs enable row level security;
drop policy if exists refs_read on public.refs;
create policy refs_read on public.refs for select to authenticated
  using (user_id = auth.uid()
    or (project_id is not null and (public.is_member(project_id) or public.can_manage(project_id)))
    or (topic_id is not null and public.can_read_topic(topic_id)));
drop policy if exists refs_insert on public.refs;
create policy refs_insert on public.refs for insert to authenticated
  with check ((project_id is null or public.is_member(project_id) or public.can_manage(project_id))
    and (topic_id is null or public.can_edit_topic(topic_id)));
drop policy if exists refs_update on public.refs;
create policy refs_update on public.refs for update to authenticated
  using (user_id = auth.uid()
    or (project_id is not null and (public.is_member(project_id) or public.can_manage(project_id)))
    or (topic_id is not null and public.can_edit_topic(topic_id)))
  with check ((project_id is null or public.is_member(project_id) or public.can_manage(project_id))
    and (topic_id is null or public.can_edit_topic(topic_id)));
drop policy if exists refs_delete on public.refs;
create policy refs_delete on public.refs for delete to authenticated
  using (user_id = auth.uid()
    or (project_id is not null and public.can_manage(project_id))
    or (topic_id is not null and public.can_edit_topic(topic_id)));

-- Estilo de citas del proyecto (clave de estilo o revista).
alter table public.projects add column if not exists ref_style text;
alter table public.projects drop constraint if exists projects_ref_style_check;
alter table public.projects add constraint projects_ref_style_check check (char_length(ref_style) <= 200);

-- Actividad (para programas) -----------------------------------------------------

create table if not exists public.activity (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  kind       text not null check (kind in ('tarea', 'registro', 'envio', 'estudio', 'evaluacion', 'mensaje')),
  detail     text not null default '',
  n          integer not null default 1,
  project_id uuid references public.projects(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists activity_user_idx on public.activity (user_id, created_at desc);
alter table public.activity enable row level security;
drop policy if exists activity_read on public.activity;
create policy activity_read on public.activity for select to authenticated
  using (user_id = auth.uid() or public.manages_user(user_id));

create or replace function public.log_activity()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  actor uuid;
  last_id bigint;
begin
  if tg_table_name = 'project_tasks' then
    if old.done_at is null and new.done_at is not null then
      actor := coalesce(new.done_by, auth.uid(), new.assignee_id);
      if actor is not null then
        insert into public.activity (user_id, kind, detail, project_id) values (actor, 'tarea', left(new.title, 200), new.project_id);
      end if;
    end if;
  elsif tg_table_name = 'records' then
    actor := coalesce(new.created_by, auth.uid());
    if actor is not null then
      insert into public.activity (user_id, kind, detail, project_id) values (actor, 'registro', 'Folio ' || left(new.folio, 40), new.project_id);
    end if;
  elsif tg_table_name = 'submissions' then
    if new.status is distinct from old.status then
      actor := coalesce(auth.uid(), new.created_by);
      if actor is not null then
        insert into public.activity (user_id, kind, detail, project_id) values (actor, 'envio', left(new.venue, 120) || ': ' || new.status, new.project_id);
      end if;
    end if;
  elsif tg_table_name = 'study_reviews' then
    select id into last_id from public.activity
      where user_id = new.user_id and kind = 'estudio' and created_at >= date_trunc('day', now()) order by id desc limit 1;
    if last_id is null then
      insert into public.activity (user_id, kind, detail) values (new.user_id, 'estudio', 'Repasó tarjetas');
    else
      update public.activity set n = n + 1 where id = last_id;
    end if;
  elsif tg_table_name = 'quiz_attempts' then
    insert into public.activity (user_id, kind, detail)
    select new.user_id, 'evaluacion', left(q.title, 160) || coalesce(', ' || round(new.score)::text || ' de 100', '')
    from public.quizzes q where q.id = new.quiz_id;
  elsif tg_table_name = 'project_messages' then
    select id into last_id from public.activity
      where user_id = new.user_id and kind = 'mensaje' and project_id = new.project_id and created_at >= date_trunc('day', now()) order by id desc limit 1;
    if last_id is null then
      insert into public.activity (user_id, kind, detail, project_id) values (new.user_id, 'mensaje', 'Escribió en el proyecto', new.project_id);
    else
      update public.activity set n = n + 1 where id = last_id;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists activity_tasks on public.project_tasks;
create trigger activity_tasks after update on public.project_tasks for each row execute function public.log_activity();
drop trigger if exists activity_records on public.records;
create trigger activity_records after insert on public.records for each row execute function public.log_activity();
drop trigger if exists activity_submissions on public.submissions;
create trigger activity_submissions after update on public.submissions for each row execute function public.log_activity();
drop trigger if exists activity_reviews on public.study_reviews;
create trigger activity_reviews after insert on public.study_reviews for each row execute function public.log_activity();
drop trigger if exists activity_attempts on public.quiz_attempts;
create trigger activity_attempts after insert on public.quiz_attempts for each row execute function public.log_activity();
drop trigger if exists activity_messages on public.project_messages;
create trigger activity_messages after insert on public.project_messages for each row execute function public.log_activity();
