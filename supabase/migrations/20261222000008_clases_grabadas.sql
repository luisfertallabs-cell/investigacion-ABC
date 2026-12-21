-- Clases grabadas: quien presenta una clase del programa entrega el video de su clase explicada
-- por él o ella (enlace de Google Drive) a más tardar 7 días antes de la fecha de la clase.
-- Estados: pendiente de subir, en revisión, con correcciones, aprobado y publicado. Cada entrega
-- es una versión con historial. Los administradores revisan, regresan con correcciones, aprueban
-- y publican; al vencer la entrega sin video se les avisa. Preparado para un médico adscrito
-- coautor (columnas sin uso todavía).
-- Requiere la 10, la 11 y la 14. Se puede ejecutar más de una vez.

do $$
begin
  if to_regclass('public.program_classes') is null or to_regprocedure('public.capture_deleted()') is null then
    raise exception 'Faltan migraciones anteriores: aplica la 10, la 11 y la 14 antes de esta.';
  end if;
end $$;

-- Estado del video de cada clase ------------------------------------------------------------
create table if not exists public.class_videos (
  class_id         uuid primary key references public.program_classes(id) on delete cascade,
  program_id       uuid not null references public.programs(id) on delete cascade,
  presenter_id     uuid references public.profiles(id) on delete set null,
  status           text not null default 'pendiente'
                   check (status in ('pendiente', 'revision', 'correcciones', 'aprobado', 'publicado')),
  version          integer not null default 0,
  published_url    text check (published_url is null or published_url ~ '^https://'),
  published_at     timestamptz,
  decided_by       uuid references public.profiles(id) on delete set null,
  decided_at       timestamptz,
  feedback         text not null default '' check (char_length(feedback) <= 4000),
  -- Para más adelante: un médico adscrito como coautor del video (con cuenta o solo nombre).
  coauthor_id      uuid references public.profiles(id) on delete set null,
  coauthor_name    text check (char_length(coauthor_name) <= 200),
  reminded_at      timestamptz,
  late_notified_at timestamptz,
  updated_at       timestamptz not null default now()
);
create index if not exists class_videos_program_idx on public.class_videos (program_id, status);

-- Versiones entregadas (historial inmutable) ---------------------------------------------------
create table if not exists public.class_video_versions (
  id           uuid primary key default gen_random_uuid(),
  class_id     uuid not null references public.class_videos(class_id) on delete cascade,
  version      integer not null,
  url          text not null check (url ~ '^https://' and char_length(url) <= 1000),
  note         text not null default '' check (char_length(note) <= 2000),
  minutes      smallint check (minutes between 1 and 600),
  uploaded_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  decision     text check (decision in ('correcciones', 'aprobado')),
  feedback     text not null default '' check (char_length(feedback) <= 4000),
  decided_by   uuid references public.profiles(id) on delete set null,
  decided_at   timestamptz,
  unique (class_id, version)
);

-- Lectura sin volver a consultar la misma fila.
create or replace function public.can_handle_class_video(c uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.program_classes pc where pc.id = c
    and (pc.presenter_id = auth.uid() or public.is_program_admin(pc.program_id) or public.is_coordinator()));
$$;

-- Una fila por clase con quien presenta, creada y movida por la propia clase.
create or replace function public.sync_class_video()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  -- Al restaurar de la papelera la fila del video vuelve tal como estaba.
  if current_setting('sara.restaurando', true) = 'on' then return new; end if;
  insert into public.class_videos (class_id, program_id, presenter_id)
  values (new.id, new.program_id, new.presenter_id)
  on conflict (class_id) do update set presenter_id = excluded.presenter_id,
    reminded_at = case when public.class_videos.presenter_id is distinct from excluded.presenter_id then null else public.class_videos.reminded_at end,
    late_notified_at = case when public.class_videos.presenter_id is distinct from excluded.presenter_id then null else public.class_videos.late_notified_at end;
  return new;
end;
$$;
revoke execute on function public.sync_class_video() from public, anon, authenticated;
drop trigger if exists program_classes_video on public.program_classes;
create trigger program_classes_video after insert or update of presenter_id, program_id on public.program_classes
  for each row execute function public.sync_class_video();

insert into public.class_videos (class_id, program_id, presenter_id)
select id, program_id, presenter_id from public.program_classes
on conflict (class_id) do nothing;

-- Si cambia la fecha de la clase, los recordatorios vuelven a contar.
create or replace function public.reset_class_video_reminders()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.class_date is distinct from old.class_date then
    update public.class_videos set reminded_at = null, late_notified_at = null where class_id = new.id;
  end if;
  return new;
end;
$$;
revoke execute on function public.reset_class_video_reminders() from public, anon, authenticated;
drop trigger if exists program_classes_video_date on public.program_classes;
create trigger program_classes_video_date after update of class_date on public.program_classes
  for each row execute function public.reset_class_video_reminders();

-- Aviso a los administradores del programa.
create or replace function public.notify_program_admins(prog uuid, actor uuid, k text, t text, b text, l text)
returns void
language plpgsql security definer set search_path = public
as $$
declare a uuid;
begin
  for a in select user_id from public.program_members where program_id = prog and role = 'admin' and status = 'aceptado' loop
    perform public.notify(a, actor, k, null, prog, t, b, l);
  end loop;
end;
$$;
revoke execute on function public.notify_program_admins(uuid, uuid, text, text, text, text) from public, anon, authenticated;

-- Entregar una versión: número consecutivo, autor forzado y el video pasa a revisión.
create or replace function public.guard_class_video_version()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  v public.class_videos;
begin
  if tg_op = 'UPDATE' then
    if current_setting('sara.revisa_video', true) = 'on' or auth.uid() is null then return new; end if;
    raise exception 'Las versiones entregadas no se editan; sube una nueva';
  end if;
  select * into v from public.class_videos where class_id = new.class_id for update;
  if not found then raise exception 'Clase no encontrada'; end if;
  if auth.uid() is not null then
    if v.status in ('aprobado', 'publicado') then
      raise exception 'El video ya está aprobado; si necesitas cambiarlo pídele al administrador que lo regrese';
    end if;
    new.uploaded_by := auth.uid();
    new.created_at := now();
  end if;
  if current_setting('sara.restaurando', true) = 'on' then return new; end if;
  new.version := v.version + 1;
  new.decision := null; new.feedback := ''; new.decided_by := null; new.decided_at := null;
  return new;
end;
$$;
drop trigger if exists class_video_versions_guard on public.class_video_versions;
create trigger class_video_versions_guard before insert or update on public.class_video_versions
  for each row execute function public.guard_class_video_version();

create or replace function public.after_class_video_version()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  c public.program_classes;
  who text;
begin
  if current_setting('sara.restaurando', true) = 'on' then return new; end if;
  update public.class_videos set status = 'revision', version = new.version, updated_at = now() where class_id = new.class_id;
  select * into c from public.program_classes where id = new.class_id;
  who := coalesce((select full_name from public.profiles where id = new.uploaded_by), 'Quien presenta');
  perform public.notify_program_admins(c.program_id, new.uploaded_by, 'video',
    who || case when new.version > 1 then ' subió la versión ' || new.version || ' de ' else ' subió el video de ' end || c.title,
    'Clase del ' || to_char(c.class_date, 'DD/MM/YYYY'), '/comunidad/' || c.program_id || '?tab=clases&video=' || c.id);
  return new;
end;
$$;
revoke execute on function public.after_class_video_version() from public, anon, authenticated;
drop trigger if exists class_video_versions_after on public.class_video_versions;
create trigger class_video_versions_after after insert on public.class_video_versions
  for each row execute function public.after_class_video_version();

-- Revisión del administrador: regresar con correcciones (con comentario), aprobar, publicar o
-- quitar de publicado (vuelve a aprobado).
create or replace function public.review_class_video(c uuid, decision text, msg text default '')
returns text
language plpgsql security definer set search_path = public
as $$
declare
  v  public.class_videos;
  pc public.program_classes;
  u  text;
begin
  select * into pc from public.program_classes where id = c;
  if not found or not (public.is_program_admin(pc.program_id) or public.is_coordinator()) then
    raise exception 'Solo los administradores del programa revisan los videos';
  end if;
  select * into v from public.class_videos where class_id = c for update;
  msg := left(coalesce(trim(msg), ''), 4000);
  perform set_config('sara.revisa_video', 'on', true);

  if decision in ('correcciones', 'aprobado') then
    if v.version = 0 then raise exception 'Aún no hay video para revisar'; end if;
    if decision = 'correcciones' and msg = '' then raise exception 'Escribe qué hay que corregir'; end if;
    update public.class_video_versions set decision = review_class_video.decision, feedback = msg,
      decided_by = auth.uid(), decided_at = now()
    where class_id = c and version = v.version;
    update public.class_videos set status = review_class_video.decision, feedback = msg, decided_by = auth.uid(),
      decided_at = now(), published_url = null, published_at = null, updated_at = now()
    where class_id = c;
    perform public.notify(v.presenter_id, auth.uid(), 'video', null, pc.program_id,
      case when decision = 'aprobado' then 'Tu video de ' || pc.title || ' quedó aprobado'
           else 'Tu video de ' || pc.title || ' tiene correcciones' end,
      msg, '/comunidad/' || pc.program_id || '?tab=clases&video=' || c);
  elsif decision = 'publicado' then
    if v.status <> 'aprobado' then raise exception 'Primero aprueba el video'; end if;
    select url into u from public.class_video_versions where class_id = c and version = v.version;
    update public.class_videos set status = 'publicado', published_url = u, published_at = now(), updated_at = now() where class_id = c;
    perform public.notify(v.presenter_id, auth.uid(), 'video', null, pc.program_id, 'Tu clase de ' || pc.title || ' ya está publicada',
      'Todo el programa puede verla', '/comunidad/' || pc.program_id || '?tab=clases&video=' || c);
  elsif decision = 'retirar' then
    if v.status <> 'publicado' then raise exception 'El video no está publicado'; end if;
    update public.class_videos set status = 'aprobado', published_url = null, published_at = null, updated_at = now() where class_id = c;
  else
    raise exception 'Decisión no válida';
  end if;
  perform set_config('sara.revisa_video', 'off', true);
  return decision;
end;
$$;
grant execute on function public.review_class_video(uuid, text, text) to authenticated;

-- RLS ---------------------------------------------------------------------------------------
alter table public.class_videos enable row level security;
drop policy if exists class_videos_read on public.class_videos;
create policy class_videos_read on public.class_videos for select to authenticated
  using (presenter_id = auth.uid() or public.is_program_admin(program_id) or public.is_coordinator()
    or (status = 'publicado' and public.is_program_member(program_id)));
-- Sin escritura desde el cliente: la crean las clases y la cambian las entregas y la revisión.

alter table public.class_video_versions enable row level security;
drop policy if exists class_video_versions_read on public.class_video_versions;
create policy class_video_versions_read on public.class_video_versions for select to authenticated
  using (public.can_handle_class_video(class_id) or uploaded_by = auth.uid());
drop policy if exists class_video_versions_insert on public.class_video_versions;
create policy class_video_versions_insert on public.class_video_versions for insert to authenticated
  with check (public.can_handle_class_video(class_id));

-- Papelera: viajan con la clase.
drop trigger if exists zz_trash on public.class_videos;
create trigger zz_trash before delete on public.class_videos
  for each row execute function public.capture_deleted('child');
drop trigger if exists zz_trash on public.class_video_versions;
create trigger zz_trash before delete on public.class_video_versions
  for each row execute function public.capture_deleted('child');

-- Recordatorios diarios ----------------------------------------------------------------------
-- A quien presenta, 3 días antes de la fecha de entrega si no ha subido nada. A los
-- administradores, una vez, cuando la entrega venció sin video.
create or replace function public.remind_class_videos()
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select v.class_id, v.presenter_id, v.program_id, c.title, c.class_date, (c.class_date - 7) as due,
           coalesce(p.full_name, 'Sin nombre') as who, v.reminded_at, v.late_notified_at
    from public.class_videos v
    join public.program_classes c on c.id = v.class_id
    left join public.profiles p on p.id = v.presenter_id
    where v.status = 'pendiente' and v.presenter_id is not null and c.class_date >= current_date
  loop
    if r.reminded_at is null and r.due - current_date between 0 and 3 then
      perform public.notify(r.presenter_id, null, 'video', null, r.program_id, 'Entrega el video de ' || r.title,
        'Fecha límite ' || to_char(r.due, 'DD/MM/YYYY') || ', 7 días antes de la clase', '/comunidad/' || r.program_id || '?tab=clases&video=' || r.class_id);
      update public.class_videos set reminded_at = now() where class_id = r.class_id;
      n := n + 1;
    end if;
    if r.late_notified_at is null and current_date > r.due then
      perform public.notify_program_admins(r.program_id, null, 'video', 'Video sin entregar: ' || r.title,
        r.who || ', clase del ' || to_char(r.class_date, 'DD/MM/YYYY') || '. La entrega venció el ' || to_char(r.due, 'DD/MM/YYYY'),
        '/comunidad/' || r.program_id || '?tab=clases&video=' || r.class_id);
      update public.class_videos set late_notified_at = now() where class_id = r.class_id;
      n := n + 1;
    end if;
  end loop;
  return n;
end;
$$;
revoke execute on function public.remind_class_videos() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      perform cron.unschedule(jobid) from cron.job where jobname = 'sara_videos_de_clase';
      perform cron.schedule('sara_videos_de_clase', '10 15 * * *', 'select public.remind_class_videos()');
    exception when others then
      raise notice 'No se pudo programar el recordatorio con pg_cron: %', sqlerrm;
    end;
  end if;
end $$;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'class_videos') then
    alter publication supabase_realtime add table public.class_videos;
  end if;
end $$;
