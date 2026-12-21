-- Lectura guiada semanal: el admin de un programa asigna un artículo (PDF en Storage o enlace),
-- cada residente lo lee en la plataforma, resuelve preguntas de comprensión, lectura crítica paso a
-- paso y aplicación clínica, pregunta dudas que se responden citando la página, y escribe de 3 a 5
-- puntos clave. El admin ve quién leyó, quién completó y las dudas frecuentes (sin nombres).
-- Requiere la 10, la 11 y la 14. Se puede ejecutar más de una vez.

create or replace function public.try_uuid(t text)
returns uuid
language plpgsql immutable
as $$
begin
  return t::uuid;
exception when others then
  return null;
end;
$$;

-- Lecturas ----------------------------------------------------------------------------
create table if not exists public.readings (
  id           uuid primary key default gen_random_uuid(),
  program_id   uuid not null references public.programs(id) on delete cascade,
  title        text not null check (char_length(title) between 3 and 400),
  authors      text not null default '' check (char_length(authors) <= 1000),
  journal      text not null default '' check (char_length(journal) <= 300),
  year         smallint check (year between 1900 and 2100),
  doi          text check (char_length(doi) <= 200),
  pmid         text check (pmid ~ '^[0-9]{1,10}$'),
  url          text check (url is null or url ~ '^https://'),
  pdf_path     text check (char_length(pdf_path) <= 300),
  pages        smallint check (pages between 0 and 2000),
  design       text not null default '' check (char_length(design) <= 80),
  note         text not null default '' check (char_length(note) <= 1000),
  due_date     date not null,
  status       text not null default 'borrador' check (status in ('borrador', 'publicada')),
  questions    jsonb not null default '[]'::jsonb check (jsonb_typeof(questions) = 'array'),
  appraisal    jsonb not null default '[]'::jsonb check (jsonb_typeof(appraisal) = 'array'),
  application  jsonb not null default '[]'::jsonb check (jsonb_typeof(application) = 'array'),
  published_at timestamptz,
  created_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists readings_program_idx on public.readings (program_id, due_date desc);

create or replace function public.can_read_reading(r uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.readings x where x.id = r
    and (public.is_program_admin(x.program_id) or (x.status = 'publicada' and public.is_program_member(x.program_id))));
$$;
create or replace function public.reading_admin(r uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.readings x where x.id = r and public.is_program_admin(x.program_id));
$$;
grant execute on function public.can_read_reading(uuid), public.reading_admin(uuid) to authenticated;

alter table public.readings enable row level security;
drop policy if exists readings_read on public.readings;
create policy readings_read on public.readings for select to authenticated
  using (public.is_program_admin(program_id) or (status = 'publicada' and public.is_program_member(program_id)));
drop policy if exists readings_insert on public.readings;
create policy readings_insert on public.readings for insert to authenticated
  with check (public.is_program_admin(program_id));
drop policy if exists readings_update on public.readings;
create policy readings_update on public.readings for update to authenticated
  using (public.is_program_admin(program_id)) with check (public.is_program_admin(program_id));
drop policy if exists readings_delete on public.readings;
create policy readings_delete on public.readings for delete to authenticated
  using (public.is_program_admin(program_id));

create or replace function public.guard_reading()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or current_setting('sara.restaurando', true) = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
  else
    if new.created_by is distinct from old.created_by then raise exception 'No se puede cambiar quién asignó la lectura'; end if;
    if new.program_id is distinct from old.program_id then raise exception 'No se puede mover la lectura a otro programa'; end if;
  end if;
  if new.status = 'publicada' and (tg_op = 'INSERT' or old.status <> 'publicada') then
    new.published_at := now();
  elsif new.status = 'borrador' then
    new.published_at := null;
  end if;
  return new;
end;
$$;
drop trigger if exists readings_guard on public.readings;
create trigger readings_guard before insert or update on public.readings
  for each row execute function public.guard_reading();

create or replace function public.notify_reading()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  r record;
begin
  if current_setting('sara.restaurando', true) = 'on' then return new; end if;
  if new.status = 'publicada' and (tg_op = 'INSERT' or old.status <> 'publicada') then
    for r in select user_id from public.program_members where program_id = new.program_id and status = 'aceptado' loop
      perform public.notify(r.user_id, auth.uid(), 'lectura', null, new.program_id,
        'Lectura de la semana: ' || left(new.title, 160),
        'Para el ' || to_char(new.due_date, 'DD/MM/YYYY') || coalesce('. ' || nullif(left(new.note, 200), ''), ''),
        '/lecturas/' || new.id);
    end loop;
  end if;
  return new;
end;
$$;
drop trigger if exists readings_notify on public.readings;
create trigger readings_notify after insert or update of status on public.readings
  for each row execute function public.notify_reading();

drop trigger if exists zz_trash on public.readings;
create trigger zz_trash before delete on public.readings
  for each row execute function public.capture_deleted();

-- Texto por página (para dudas con página y búsqueda en el archivo) ---------------------
create table if not exists public.reading_pages (
  reading_id uuid not null references public.readings(id) on delete cascade,
  page       smallint not null check (page between 1 and 2000),
  content    text not null default '' check (char_length(content) <= 40000),
  tsv        tsvector generated always as (to_tsvector('spanish', content)) stored,
  primary key (reading_id, page)
);
create index if not exists reading_pages_tsv_idx on public.reading_pages using gin (tsv);

alter table public.reading_pages enable row level security;
drop policy if exists reading_pages_read on public.reading_pages;
create policy reading_pages_read on public.reading_pages for select to authenticated
  using (public.can_read_reading(reading_id));
drop policy if exists reading_pages_write on public.reading_pages;
create policy reading_pages_write on public.reading_pages for all to authenticated
  using (public.reading_admin(reading_id)) with check (public.reading_admin(reading_id));
drop trigger if exists zz_trash on public.reading_pages;
create trigger zz_trash before delete on public.reading_pages
  for each row execute function public.capture_deleted('child');

-- Avance de cada residente ---------------------------------------------------------------
create table if not exists public.reading_progress (
  reading_id   uuid not null references public.readings(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  max_page     smallint not null default 0 check (max_page between 0 and 2000),
  pct          smallint not null default 0 check (pct between 0 and 100),
  started_at   timestamptz not null default now(),
  read_at      timestamptz,
  answers      jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object'),
  appraisal    jsonb not null default '{}'::jsonb check (jsonb_typeof(appraisal) = 'object'),
  application  jsonb not null default '{}'::jsonb check (jsonb_typeof(application) = 'object'),
  key_points   text[] not null default '{}',
  completed_at timestamptz,
  updated_at   timestamptz not null default now(),
  primary key (reading_id, user_id)
);

alter table public.reading_progress enable row level security;
drop policy if exists reading_progress_read on public.reading_progress;
create policy reading_progress_read on public.reading_progress for select to authenticated
  using (user_id = auth.uid() or public.reading_admin(reading_id));
drop policy if exists reading_progress_insert on public.reading_progress;
create policy reading_progress_insert on public.reading_progress for insert to authenticated
  with check (user_id = auth.uid() and public.can_read_reading(reading_id));
drop policy if exists reading_progress_update on public.reading_progress;
create policy reading_progress_update on public.reading_progress for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.can_read_reading(reading_id));

create or replace function public.guard_reading_progress()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  n integer;
begin
  if auth.uid() is null or current_setting('sara.restaurando', true) = 'on' then
    return new;
  end if;
  new.user_id := auth.uid();
  new.updated_at := now();
  if tg_op = 'UPDATE' then
    new.started_at := old.started_at;
    new.max_page := greatest(old.max_page, new.max_page);
    new.pct := greatest(old.pct, new.pct);
    if old.read_at is not null then new.read_at := old.read_at; end if;
    if old.completed_at is not null then new.completed_at := old.completed_at; end if;
  else
    new.started_at := now();
  end if;
  if new.read_at is not null and (tg_op = 'INSERT' or old.read_at is null) then new.read_at := now(); end if;
  if new.completed_at is not null and (tg_op = 'INSERT' or old.completed_at is null) then
    if new.read_at is null then raise exception 'Primero marca la lectura como leída'; end if;
    select count(*) into n from unnest(new.key_points) k where char_length(btrim(k)) between 3 and 400;
    if n < 3 or n > 5 or cardinality(new.key_points) <> n then
      raise exception 'Escribe de 3 a 5 puntos clave';
    end if;
    new.completed_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists reading_progress_guard on public.reading_progress;
create trigger reading_progress_guard before insert or update on public.reading_progress
  for each row execute function public.guard_reading_progress();
drop trigger if exists zz_trash on public.reading_progress;
create trigger zz_trash before delete on public.reading_progress
  for each row execute function public.capture_deleted('child');

-- Dudas: privadas de cada residente; el admin solo ve el texto, sin nombre --------------
create table if not exists public.reading_doubts (
  id         uuid primary key default gen_random_uuid(),
  reading_id uuid not null references public.readings(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  page       smallint check (page between 1 and 2000),
  question   text not null check (char_length(question) between 2 and 2000),
  answer     text not null default '' check (char_length(answer) <= 20000),
  pages      smallint[] not null default '{}',
  created_at timestamptz not null default now()
);
create index if not exists reading_doubts_reading_idx on public.reading_doubts (reading_id, created_at);

alter table public.reading_doubts enable row level security;
drop policy if exists reading_doubts_own on public.reading_doubts;
create policy reading_doubts_own on public.reading_doubts for select to authenticated
  using (user_id = auth.uid());
drop policy if exists reading_doubts_insert on public.reading_doubts;
create policy reading_doubts_insert on public.reading_doubts for insert to authenticated
  with check (user_id = auth.uid() and public.can_read_reading(reading_id));
drop policy if exists reading_doubts_delete on public.reading_doubts;
create policy reading_doubts_delete on public.reading_doubts for delete to authenticated
  using (user_id = auth.uid());
drop trigger if exists reading_doubts_guard on public.reading_doubts;
create trigger reading_doubts_guard before insert or update on public.reading_doubts
  for each row execute function public.guard_owner();
drop trigger if exists zz_trash on public.reading_doubts;
create trigger zz_trash before delete on public.reading_doubts
  for each row execute function public.capture_deleted();

drop function if exists public.reading_doubts_summary(uuid);
create or replace function public.reading_doubts_summary(r uuid)
returns table (question text, page smallint, created_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select d.question, d.page, d.created_at from public.reading_doubts d
  where d.reading_id = r and public.reading_admin(r)
  order by d.created_at desc limit 300;
$$;
grant execute on function public.reading_doubts_summary(uuid) to authenticated;

-- Búsqueda en el archivo (con los permisos de quien busca) -------------------------------
drop function if exists public.search_readings(text);
create or replace function public.search_readings(q text)
returns table (reading_id uuid, page smallint, snippet text, rank real)
language sql stable security invoker set search_path = public
as $$
  select p.reading_id, p.page,
    ts_headline('spanish', p.content, websearch_to_tsquery('spanish', q), 'MaxWords=24, MinWords=10, StartSel=«, StopSel=»'),
    ts_rank(p.tsv, websearch_to_tsquery('spanish', q))
  from public.reading_pages p
  where p.tsv @@ websearch_to_tsquery('spanish', q)
  order by 4 desc limit 60;
$$;
grant execute on function public.search_readings(text) to authenticated;

-- Realtime para que el admin vea el avance al momento.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'reading_progress') then
    alter publication supabase_realtime add table public.reading_progress;
  end if;
end $$;

-- Storage: bucket privado "lecturas", ruta <programa>/<archivo>.pdf -----------------------
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('lecturas', 'lecturas', false, 52428800, array['application/pdf'])
    on conflict (id) do update set public = false, file_size_limit = 52428800, allowed_mime_types = array['application/pdf'];

    drop policy if exists lecturas_read on storage.objects;
    create policy lecturas_read on storage.objects for select to authenticated
      using (bucket_id = 'lecturas' and (
        public.is_program_admin(public.try_uuid((storage.foldername(name))[1]))
        or exists (select 1 from public.readings r where r.pdf_path = name and r.status = 'publicada'
                   and public.is_program_member(r.program_id))));
    drop policy if exists lecturas_insert on storage.objects;
    create policy lecturas_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'lecturas' and public.is_program_admin(public.try_uuid((storage.foldername(name))[1])));
    drop policy if exists lecturas_update on storage.objects;
    create policy lecturas_update on storage.objects for update to authenticated
      using (bucket_id = 'lecturas' and public.is_program_admin(public.try_uuid((storage.foldername(name))[1])));
    drop policy if exists lecturas_delete on storage.objects;
    create policy lecturas_delete on storage.objects for delete to authenticated
      using (bucket_id = 'lecturas' and public.is_program_admin(public.try_uuid((storage.foldername(name))[1])));
  end if;
end $$;
