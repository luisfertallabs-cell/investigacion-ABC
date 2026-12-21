-- Revisión de calidad de las clases grabadas. Quien presenta (o un admin) elige el archivo del
-- video en su computadora: el navegador lo transcribe y toma algunos fotogramas sin subirlo, y la
-- Edge Function ia (acción class_review) lo califica con la rúbrica (cobertura, precisión,
-- respaldo en evidencia, claridad, duración y calidad técnica, de 1 a 10) con comentarios con
-- minuto. El reporte es solo para los admins del programa, que además dejan sus propios
-- comentarios con minuto, visibles para quien presenta.
-- Requiere la 22. Se puede ejecutar más de una vez.

do $$
begin
  if to_regclass('public.class_video_versions') is null then
    raise exception 'Falta la migración 22 (clases grabadas): aplícala antes de esta.';
  end if;
end $$;

-- Reporte de la IA por versión: solo lo escribe la Edge Function con service role.
create table if not exists public.class_video_reviews (
  version_id   uuid primary key references public.class_video_versions(id) on delete cascade,
  class_id     uuid not null references public.class_videos(class_id) on delete cascade,
  program_id   uuid not null references public.programs(id) on delete cascade,
  transcript   jsonb not null default '[]'::jsonb check (jsonb_typeof(transcript) = 'array'),
  duration_s   integer check (duration_s between 0 and 36000),
  audio        jsonb not null default '{}'::jsonb,
  report       jsonb not null default '{}'::jsonb,
  score        numeric(4, 1) check (score between 0 and 10),
  requested_by uuid references public.profiles(id) on delete set null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists class_video_reviews_class_idx on public.class_video_reviews (class_id);

alter table public.class_video_reviews enable row level security;
drop policy if exists class_video_reviews_read on public.class_video_reviews;
create policy class_video_reviews_read on public.class_video_reviews for select to authenticated
  using (public.is_program_admin(program_id) or public.is_coordinator());

drop trigger if exists zz_trash on public.class_video_reviews;
create trigger zz_trash before delete on public.class_video_reviews
  for each row execute function public.capture_deleted('child');

-- Aviso a los admins cuando el reporte está listo.
create or replace function public.notify_class_review()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  c public.program_classes;
  v integer;
begin
  if current_setting('sara.restaurando', true) = 'on' then return new; end if;
  select * into c from public.program_classes where id = new.class_id;
  select version into v from public.class_video_versions where id = new.version_id;
  perform public.notify_program_admins(new.program_id, null, 'video',
    'Revisión automática lista: ' || coalesce(c.title, 'clase'),
    'Versión ' || coalesce(v, 1) || case when new.score is not null then ', calificación ' || new.score || ' de 10' else '' end,
    '/comunidad/' || new.program_id || '?tab=clases&video=' || new.class_id);
  return new;
end;
$$;
revoke execute on function public.notify_class_review() from public, anon, authenticated;
drop trigger if exists class_video_reviews_notify on public.class_video_reviews;
create trigger class_video_reviews_notify after insert on public.class_video_reviews
  for each row execute function public.notify_class_review();

-- Comentarios de los admins con minuto (o de la IA que un admin decide incluir).
create table if not exists public.class_video_comments (
  id          uuid primary key default gen_random_uuid(),
  version_id  uuid not null references public.class_video_versions(id) on delete cascade,
  class_id    uuid not null references public.class_videos(class_id) on delete cascade,
  at_seconds  integer check (at_seconds between 0 and 36000),
  body        text not null check (char_length(body) between 1 and 2000),
  from_ai     boolean not null default false,
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists class_video_comments_idx on public.class_video_comments (version_id, at_seconds);

create or replace function public.guard_class_video_comment()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  select class_id into new.class_id from public.class_video_versions where id = new.version_id;
  if new.class_id is null then raise exception 'Versión no encontrada'; end if;
  if auth.uid() is not null then
    new.created_by := auth.uid();
    new.created_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists class_video_comments_guard on public.class_video_comments;
create trigger class_video_comments_guard before insert on public.class_video_comments
  for each row execute function public.guard_class_video_comment();

create or replace function public.admin_of_class(c uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.program_classes pc where pc.id = c
    and (public.is_program_admin(pc.program_id) or public.is_coordinator()));
$$;

alter table public.class_video_comments enable row level security;
drop policy if exists class_video_comments_read on public.class_video_comments;
create policy class_video_comments_read on public.class_video_comments for select to authenticated
  using (public.can_handle_class_video(class_id));
drop policy if exists class_video_comments_insert on public.class_video_comments;
create policy class_video_comments_insert on public.class_video_comments for insert to authenticated
  with check (public.admin_of_class(class_id));
drop policy if exists class_video_comments_delete on public.class_video_comments;
create policy class_video_comments_delete on public.class_video_comments for delete to authenticated
  using (created_by = auth.uid() or public.admin_of_class(class_id));

drop trigger if exists zz_trash on public.class_video_comments;
create trigger zz_trash before delete on public.class_video_comments
  for each row execute function public.capture_deleted('child');

-- Para quien presenta: saber si su versión ya tiene revisión automática, sin ver el reporte.
create or replace function public.class_review_done(v uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.class_video_reviews r where r.version_id = v
    and public.can_handle_class_video(r.class_id));
$$;
grant execute on function public.class_review_done(uuid) to authenticated;
