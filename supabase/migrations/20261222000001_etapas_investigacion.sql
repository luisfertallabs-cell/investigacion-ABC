-- Investigación paso a paso: 10 etapas (y ruta corta para reporte de caso),
-- lista de verificación por proyecto y recordatorios amables sin movimiento.
-- Requiere las migraciones 10 (avisos) y 11 (papelera). Se puede correr más de una vez.

do $$
begin
  if to_regclass('public.notifications') is null or to_regclass('public.trash') is null then
    raise exception 'Primero aplica las migraciones 20261218000001 (avisos) y 20261219000001 (papelera)';
  end if;
end $$;

-- Etapas ---------------------------------------------------------------------------------------
-- Ruta completa: pregunta, literatura, diseno, protocolo, comite, recoleccion, analisis, redaccion, envio, publicado.
-- Reporte de caso: caso, consentimiento, literatura, redaccion, envio, publicado.

create or replace function public.stage_label(s text)
returns text
language sql immutable
as $$
  select case s
    when 'pregunta' then 'Pregunta' when 'literatura' then 'Revisión de literatura' when 'diseno' then 'Diseño'
    when 'protocolo' then 'Protocolo' when 'comite' then 'Comité de ética e investigación'
    when 'recoleccion' then 'Recolección' when 'analisis' then 'Análisis' when 'redaccion' then 'Redacción'
    when 'envio' then 'Envío' when 'publicado' then 'Publicado o presentado'
    when 'caso' then 'Caso' when 'consentimiento' then 'Consentimiento'
    else coalesce(s, '') end;
$$;

-- Equivalencia de las 9 fases anteriores.
create or replace function public.stage_from_phase(p text, is_case boolean)
returns text
language sql immutable
as $$
  select case
    when is_case then case p
      when 'idea' then 'caso' when 'protocolo' then 'consentimiento' when 'comite' then 'consentimiento'
      when 'recoleccion' then 'literatura' when 'analisis' then 'literatura' when 'revision' then 'envio'
      else p end
    else case p when 'idea' then 'pregunta' when 'revision' then 'envio' else p end
  end;
$$;

-- De enum a texto con lista cerrada (permite que las etapas crezcan sin romper datos).
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'projects' and column_name = 'phase' and udt_name = 'project_phase') then
    alter table public.projects alter column phase drop default;
    alter table public.projects alter column phase type text using phase::text;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'project_tasks' and column_name = 'phase' and udt_name = 'project_phase') then
    alter table public.project_tasks alter column phase type text using phase::text;
  end if;
end $$;

alter table public.projects drop constraint if exists projects_phase_check;
alter table public.project_tasks drop constraint if exists project_tasks_phase_check;

update public.projects
set phase = public.stage_from_phase(phase, coalesce(study_type = 'rc', false))
where phase is distinct from public.stage_from_phase(phase, coalesce(study_type = 'rc', false));

update public.project_tasks t
set phase = public.stage_from_phase(t.phase, coalesce(p.study_type = 'rc', false))
from public.projects p
where p.id = t.project_id and t.phase is not null
  and t.phase is distinct from public.stage_from_phase(t.phase, coalesce(p.study_type = 'rc', false));

-- Lo que está en la papelera también, para que se pueda restaurar.
update public.trash
set row = jsonb_set(row, '{phase}', to_jsonb(public.stage_from_phase(row->>'phase', coalesce(row->>'study_type' = 'rc', false))))
where table_name = 'projects' and row->>'phase' in ('idea', 'revision', 'protocolo', 'comite', 'recoleccion', 'analisis')
  and row->>'phase' is distinct from public.stage_from_phase(row->>'phase', coalesce(row->>'study_type' = 'rc', false));

update public.trash tr
set row = jsonb_set(tr.row, '{phase}', to_jsonb(public.stage_from_phase(tr.row->>'phase',
  exists (select 1 from public.projects p where p.id::text = tr.row->>'project_id' and p.study_type = 'rc')
  or exists (select 1 from public.trash t2 where t2.table_name = 'projects' and t2.row->>'id' = tr.row->>'project_id' and t2.row->>'study_type' = 'rc'))))
where tr.table_name = 'project_tasks' and tr.row->>'phase' in ('idea', 'revision', 'protocolo', 'comite', 'recoleccion', 'analisis');

alter table public.projects alter column phase set default 'pregunta';
alter table public.projects add constraint projects_phase_check check (phase in
  ('pregunta', 'literatura', 'diseno', 'protocolo', 'comite', 'recoleccion', 'analisis', 'redaccion', 'envio', 'publicado', 'caso', 'consentimiento'));
alter table public.project_tasks add constraint project_tasks_phase_check check (phase is null or phase in
  ('pregunta', 'literatura', 'diseno', 'protocolo', 'comite', 'recoleccion', 'analisis', 'redaccion', 'envio', 'publicado', 'caso', 'consentimiento'));

do $$
begin
  drop type if exists public.project_phase;
exception when dependent_objects_still_exist then
  raise notice 'El tipo project_phase sigue en uso; se deja';
end $$;

-- Aviso de etapa (con felicitación al publicar).
create or replace function public.notify_phase()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and new.phase is distinct from old.phase then
    if new.phase = 'publicado' then
      perform public.notify_project(new.id, auth.uid(), 'fase',
        'Felicidades, «' || new.title || '» está publicado o presentado', public.person_name(auth.uid()), '/proyectos/' || new.id || '?tab=etapas');
    else
      perform public.notify_project(new.id, auth.uid(), 'fase',
        '«' || new.title || '» avanzó a ' || public.stage_label(new.phase), public.person_name(auth.uid()), '/proyectos/' || new.id || '?tab=etapas');
    end if;
  end if;
  return new;
end;
$$;

-- Lista de verificación por etapa ---------------------------------------------------------------
-- Las tareas de cada etapa viven en el código (src/lib/stages.ts); aquí solo se guarda qué se marcó.

create table if not exists public.project_checklist (
  project_id uuid not null references public.projects(id) on delete cascade,
  item       text not null check (char_length(item) <= 60 and item ~ '^[a-z]+\.[a-z0-9_]+$'),
  done_by    uuid references public.profiles(id) on delete set null default auth.uid(),
  done_at    timestamptz not null default now(),
  primary key (project_id, item)
);

alter table public.project_checklist enable row level security;
drop policy if exists checklist_read on public.project_checklist;
create policy checklist_read on public.project_checklist for select to authenticated
  using (public.is_coordinator() or public.is_member(project_id) or public.can_manage(project_id));
drop policy if exists checklist_insert on public.project_checklist;
create policy checklist_insert on public.project_checklist for insert to authenticated
  with check ((public.is_member(project_id) or public.can_manage(project_id)) and done_by = auth.uid());
drop policy if exists checklist_delete on public.project_checklist;
create policy checklist_delete on public.project_checklist for delete to authenticated
  using (public.is_member(project_id) or public.can_manage(project_id));

create or replace function public.guard_checklist()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and current_setting('sara.restaurando', true) is distinct from 'on' then
    new.done_by := auth.uid();
    new.done_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists checklist_guard on public.project_checklist;
create trigger checklist_guard before insert on public.project_checklist
  for each row execute function public.guard_checklist();

-- Solo va a la papelera junto con su proyecto (desmarcar no es borrar algo).
drop trigger if exists zz_trash on public.project_checklist;
create trigger zz_trash before delete on public.project_checklist
  for each row execute function public.capture_deleted('child');

-- Movimiento del proyecto y recordatorios amables ------------------------------------------------

alter table public.projects add column if not exists stall_weeks smallint default 3;
alter table public.projects add column if not exists last_activity_at timestamptz not null default now();
alter table public.projects add column if not exists stall_notified_at timestamptz;
alter table public.projects drop constraint if exists projects_stall_weeks_check;
alter table public.projects add constraint projects_stall_weeks_check check (stall_weeks is null or stall_weeks between 1 and 12);

create or replace function public.touch_project()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  p uuid := case when tg_op = 'DELETE' then old.project_id else new.project_id end;
begin
  if current_setting('sara.restaurando', true) is distinct from 'on' then
    update public.projects set last_activity_at = now(), stall_notified_at = null
    where id = p and last_activity_at < now() - interval '1 minute';
  end if;
  return null;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['project_tasks', 'project_checklist', 'records', 'project_messages', 'submissions', 'project_documents', 'docs'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists zz_touch_project on public.%I', t);
      if t = 'docs' then
        execute format('create trigger zz_touch_project after insert or update of title, words on public.%I for each row when (new.project_id is not null) execute function public.touch_project()', t);
      else
        execute format('create trigger zz_touch_project after insert or update or delete on public.%I for each row execute function public.touch_project()', t);
      end if;
    end if;
  end loop;
end $$;

create or replace function public.touch_project_phase()
returns trigger
language plpgsql
as $$
begin
  if new.phase is distinct from old.phase then
    new.last_activity_at := now();
    new.stall_notified_at := null;
  end if;
  return new;
end;
$$;
drop trigger if exists projects_touch_phase on public.projects;
create trigger projects_touch_phase before update on public.projects
  for each row execute function public.touch_project_phase();

-- Un aviso por proyecto detenido, y otro solo si sigue igual después del mismo plazo.
create or replace function public.remind_stalled_projects()
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  r record;
  c integer := 0;
  w integer;
begin
  for r in
    select id, title, phase, stall_weeks, last_activity_at from public.projects
    where stall_weeks is not null and phase <> 'publicado' and status <> 'cerrado'
      and last_activity_at < now() - make_interval(weeks => stall_weeks)
      and (stall_notified_at is null or stall_notified_at < now() - make_interval(weeks => stall_weeks))
  loop
    w := greatest(1, floor(extract(epoch from now() - r.last_activity_at) / 604800)::integer);
    perform public.notify_project(r.id, null, 'pausa',
      'Retomemos «' || r.title || '»',
      'Van ' || w || case when w = 1 then ' semana' else ' semanas' end || ' sin movimiento en ' || public.stage_label(r.phase)
        || '. Un paso pequeño de la lista basta para retomarlo; si algo los detiene, el asesor puede ayudar.',
      '/proyectos/' || r.id || '?tab=etapas');
    update public.projects set stall_notified_at = now() where id = r.id;
    c := c + 1;
  end loop;
  return c;
end;
$$;
revoke execute on function public.remind_stalled_projects() from public, anon, authenticated;

-- Cada día a las 15:00 UTC (9:00 en la Ciudad de México) si pg_cron está disponible.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      perform cron.unschedule(jobid) from cron.job where jobname = 'sara_proyectos_detenidos';
      perform cron.schedule('sara_proyectos_detenidos', '0 15 * * *', 'select public.remind_stalled_projects()');
    exception when others then
      raise notice 'No se pudo programar el recordatorio con pg_cron: %', sqlerrm;
    end;
  end if;
end $$;

-- Tiempo real para que el equipo vea las marcas al instante.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'project_checklist') then
    alter publication supabase_realtime add table public.project_checklist;
  end if;
end $$;
