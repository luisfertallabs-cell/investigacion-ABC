-- 12. Estudio: avance del plan por tema y fuentes verificadas.
--   study_progress: cada residente marca un tema como en estudio o dominado (avance del plan
--   y "siguiente tema"). Solo lo ve su titular y quien lo administra en un programa.
--   study_sources: resultado de la verificación por IA (verify_status, verify_note, verify_meta).
--   search_chunks: con un plan indicado usa solo las fuentes de ese plan (y del tema), y
--   nunca fragmentos de fuentes marcadas como dudosas.
-- Requiere la migración 8 (estudio) y la 11 (papelera). Se puede ejecutar más de una vez.

do $$
begin
  if to_regclass('public.study_topics') is null or to_regprocedure('public.capture_deleted()') is null then
    raise exception 'Faltan migraciones previas: aplica primero la 8 (estudio) y la 11 (papelera).';
  end if;
end $$;

create table if not exists public.study_progress (
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  topic_id   uuid not null references public.study_topics(id) on delete cascade,
  plan_id    uuid not null references public.study_plans(id) on delete cascade,
  status     text not null default 'dominado' check (status in ('estudiando', 'dominado')),
  updated_at timestamptz not null default now(),
  primary key (user_id, topic_id)
);
create index if not exists study_progress_plan_idx on public.study_progress (user_id, plan_id);

-- El titular siempre es quien escribe y el plan sale del tema (no se confía en el cliente).
create or replace function public.guard_study_progress()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null then
    new.user_id := auth.uid();
  end if;
  select plan_id into new.plan_id from public.study_topics where id = new.topic_id;
  if new.plan_id is null then
    raise exception 'Tema no encontrado';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists study_progress_guard on public.study_progress;
create trigger study_progress_guard before insert or update on public.study_progress
  for each row execute function public.guard_study_progress();

alter table public.study_progress enable row level security;
drop policy if exists study_progress_read on public.study_progress;
create policy study_progress_read on public.study_progress for select to authenticated
  using (user_id = auth.uid() or public.manages_user(user_id));
drop policy if exists study_progress_insert on public.study_progress;
create policy study_progress_insert on public.study_progress for insert to authenticated
  with check (user_id = auth.uid() and public.can_read_topic(topic_id));
drop policy if exists study_progress_update on public.study_progress;
create policy study_progress_update on public.study_progress for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.can_read_topic(topic_id));
drop policy if exists study_progress_delete on public.study_progress;
create policy study_progress_delete on public.study_progress for delete to authenticated
  using (user_id = auth.uid());

-- A la papelera solo en cascada (al borrar un tema o un plan); desmarcar no se guarda.
drop trigger if exists zz_trash on public.study_progress;
create trigger zz_trash before delete on public.study_progress
  for each row execute function public.capture_deleted('child');

-- Verificación de fuentes -------------------------------------------------------------

alter table public.study_sources add column if not exists verify_status text not null default 'pendiente';
alter table public.study_sources add column if not exists verify_note text not null default '';
alter table public.study_sources add column if not exists verify_meta jsonb not null default '{}'::jsonb;
alter table public.study_sources add column if not exists verified_at timestamptz;
alter table public.study_sources drop constraint if exists study_sources_verify_status_check;
alter table public.study_sources add constraint study_sources_verify_status_check
  check (verify_status in ('pendiente', 'verificada', 'parcial', 'dudosa'));
alter table public.study_sources drop constraint if exists study_sources_verify_note_check;
alter table public.study_sources add constraint study_sources_verify_note_check
  check (char_length(verify_note) <= 2000);

-- Búsqueda en fuentes. Con plan: solo fuentes de ese plan (las personales sin plan ya no se
-- mezclan); con tema: primero las del tema. Las fuentes dudosas nunca se usan.
drop function if exists public.search_chunks(text, uuid, uuid, integer);
drop function if exists public.search_chunks(text, uuid, uuid, integer, uuid);
create or replace function public.search_chunks(q text, p_plan uuid default null, p_source uuid default null, n integer default 8, p_topic uuid default null)
returns table (source_id uuid, title text, page integer, content text, rank real)
language sql stable set search_path = public
as $$
  with query as (
    select to_tsquery('spanish', nullif(replace(plainto_tsquery('spanish', coalesce(q, ''))::text, '&', '|'), '')) as tq
  )
  select c.source_id, s.title, c.page, c.content,
         (ts_rank(c.tsv, query.tq) * case when p_topic is not null and s.topic_id = p_topic then 2 else 1 end)::real as rank
  from public.study_chunks c
  join public.study_sources s on s.id = c.source_id
  cross join query
  where query.tq is not null and c.tsv @@ query.tq
    and s.verify_status <> 'dudosa'
    and (p_source is null or c.source_id = p_source)
    and (p_plan is null or s.plan_id = p_plan or (p_topic is not null and s.topic_id = p_topic))
  order by rank desc
  limit least(greatest(n, 1), 30);
$$;
grant execute on function public.search_chunks(text, uuid, uuid, integer, uuid) to authenticated;
