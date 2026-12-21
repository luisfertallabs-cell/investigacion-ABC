-- Motivación sin presión: portafolio personal (con logros fuera de SARA), convocatorias y congresos
-- que suben los administradores de programa, y felicitación al equipo cuando aceptan un trabajo.
-- Requiere las migraciones 10, 11 y 14. Se puede correr más de una vez.

do $$
begin
  if to_regclass('public.notifications') is null or to_regclass('public.trash') is null or to_regclass('public.program_classes') is null then
    raise exception 'Primero aplica las migraciones 20261218000001, 20261219000001 y 20261221000003';
  end if;
end $$;

-- Administra al menos un programa (o es coordinación).
create or replace function public.is_any_program_admin()
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.is_coordinator() or exists (
    select 1 from public.program_members where user_id = auth.uid() and status = 'aceptado' and role = 'admin');
$$;
grant execute on function public.is_any_program_admin() to authenticated;

-- Congresos: también los cargan los administradores de programa; cada quien edita los suyos.
drop policy if exists congresses_write on public.congresses;
drop policy if exists congresses_insert on public.congresses;
drop policy if exists congresses_update on public.congresses;
drop policy if exists congresses_delete on public.congresses;
create policy congresses_insert on public.congresses for insert to authenticated
  with check (public.is_any_program_admin());
create policy congresses_update on public.congresses for update to authenticated
  using (public.is_coordinator() or created_by = auth.uid()) with check (public.is_coordinator() or created_by = auth.uid());
create policy congresses_delete on public.congresses for delete to authenticated
  using (public.is_coordinator() or created_by = auth.uid());

create or replace function public.guard_congress()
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
  elsif new.created_by is distinct from old.created_by and not public.is_coordinator() then
    raise exception 'No se puede cambiar quién registró el congreso';
  end if;
  return new;
end;
$$;
drop trigger if exists congresses_guard on public.congresses;
create trigger congresses_guard before insert or update on public.congresses
  for each row execute function public.guard_congress();

-- Convocatorias: becas, premios, concursos de trabajos, cursos. Generales o de un programa.
create table if not exists public.research_calls (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(title) between 3 and 200),
  kind         text not null default 'convocatoria' check (kind in ('convocatoria', 'beca', 'premio', 'concurso', 'curso', 'otro')),
  organizer    text check (char_length(organizer) <= 200),
  deadline     date not null,
  event_date   date,
  url          text check (url is null or url ~ '^https://'),
  notes        text not null default '' check (char_length(notes) <= 1000),
  program_id   uuid references public.programs(id) on delete cascade,
  specialty_id smallint references public.specialties(id) on delete set null,
  created_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now()
);
create index if not exists research_calls_deadline_idx on public.research_calls (deadline);

alter table public.research_calls enable row level security;
drop policy if exists calls_read on public.research_calls;
create policy calls_read on public.research_calls for select to authenticated
  using (program_id is null or public.is_program_member(program_id) or public.is_program_admin(program_id));
drop policy if exists calls_insert on public.research_calls;
create policy calls_insert on public.research_calls for insert to authenticated
  with check (case when program_id is null then public.is_any_program_admin() else public.is_program_admin(program_id) end);
drop policy if exists calls_update on public.research_calls;
create policy calls_update on public.research_calls for update to authenticated
  using (created_by = auth.uid() or public.is_coordinator() or (program_id is not null and public.is_program_admin(program_id)))
  with check (case when program_id is null then public.is_any_program_admin() else public.is_program_admin(program_id) end);
drop policy if exists calls_delete on public.research_calls;
create policy calls_delete on public.research_calls for delete to authenticated
  using (created_by = auth.uid() or public.is_coordinator() or (program_id is not null and public.is_program_admin(program_id)));

create or replace function public.guard_call()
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
  elsif new.created_by is distinct from old.created_by then
    raise exception 'No se puede cambiar quién registró la convocatoria';
  end if;
  return new;
end;
$$;
drop trigger if exists research_calls_guard on public.research_calls;
create trigger research_calls_guard before insert or update on public.research_calls
  for each row execute function public.guard_call();

drop trigger if exists zz_trash on public.research_calls;
create trigger zz_trash before delete on public.research_calls
  for each row execute function public.capture_deleted();

-- Una convocatoria de programa se avisa a sus integrantes.
create or replace function public.notify_call()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  r record;
begin
  if new.program_id is null or auth.uid() is null or current_setting('sara.restaurando', true) = 'on' then
    return new;
  end if;
  for r in select user_id from public.program_members where program_id = new.program_id and status = 'aceptado' loop
    perform public.notify(r.user_id, auth.uid(), 'convocatoria', null, new.program_id,
      'Nueva convocatoria: ' || left(new.title, 160),
      'Cierra el ' || to_char(new.deadline, 'DD/MM/YYYY') || coalesce('. ' || nullif(new.organizer, ''), ''), '/congresos?tab=fechas');
  end loop;
  return new;
end;
$$;
drop trigger if exists research_calls_notify on public.research_calls;
create trigger research_calls_notify after insert on public.research_calls
  for each row execute function public.notify_call();

-- Portafolio: logros que no nacieron en SARA (publicaciones previas, premios, cursos). Solo su titular.
create table if not exists public.portfolio_items (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  kind       text not null default 'publicacion' check (kind in ('publicacion', 'presentacion', 'capitulo', 'premio', 'curso', 'otro')),
  title      text not null check (char_length(title) between 2 and 400),
  authors    text not null default '' check (char_length(authors) <= 600),
  venue      text not null default '' check (char_length(venue) <= 300),
  year       smallint check (year between 1950 and 2100),
  doi        text check (char_length(doi) <= 200),
  url        text check (url is null or url ~ '^https://'),
  notes      text not null default '' check (char_length(notes) <= 600),
  created_at timestamptz not null default now()
);
create index if not exists portfolio_items_user_idx on public.portfolio_items (user_id);

alter table public.portfolio_items enable row level security;
drop policy if exists portfolio_own on public.portfolio_items;
create policy portfolio_own on public.portfolio_items for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop trigger if exists portfolio_items_guard on public.portfolio_items;
create trigger portfolio_items_guard before insert or update on public.portfolio_items
  for each row execute function public.guard_owner();
drop trigger if exists zz_trash on public.portfolio_items;
create trigger zz_trash before delete on public.portfolio_items
  for each row execute function public.capture_deleted();

-- Envíos: felicitación al equipo cuando un trabajo se acepta, se publica o se presenta.
create or replace function public.notify_submission()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  ttl text;
begin
  if auth.uid() is null or current_setting('sara.restaurando', true) = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    if new.status in ('Aceptado', 'Publicado', 'Presentado') then
      ttl := public.project_title(new.project_id);
      perform public.notify_project(new.project_id, auth.uid(), 'logro',
        'Felicidades, «' || left(ttl, 120) || '» ' || case new.status when 'Aceptado' then 'fue aceptado' when 'Publicado' then 'está publicado' else 'se presentó' end || ' en ' || left(new.venue, 120),
        'Es trabajo de todo el equipo. Ya aparece en su portafolio.', '/proyectos/' || new.project_id || '?tab=envios');
    else
      perform public.notify_project(new.project_id, auth.uid(), 'envio',
        new.venue || ': ' || new.status, public.project_title(new.project_id), '/proyectos/' || new.project_id || '?tab=envios');
    end if;
  end if;
  return new;
end;
$$;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'research_calls') then
    alter publication supabase_realtime add table public.research_calls;
  end if;
end $$;
