-- Panel de investigación para administradores de programa y coordinación.
-- Vista de los proyectos de los integrantes de sus programas (etapa, avance, sin movimiento),
-- un saludo amable al equipo (como máximo uno por semana) y plantillas del programa por etapa.
-- Requiere la 10, la 11, la 14 y la 15. Se puede ejecutar más de una vez.

alter table public.projects add column if not exists admin_nudged_at timestamptz;

-- ¿El usuario actual administra un programa donde está algún integrante aceptado del proyecto?
create or replace function public.oversees_project(p uuid, prog uuid default null)
returns boolean
language sql stable security definer set search_path = public
as $$
  select (prog is null and public.is_coordinator())
    or (prog is not null and public.is_coordinator() and exists (
      select 1 from public.project_members pm join public.program_members m on m.user_id = pm.user_id
      where pm.project_id = p and pm.status = 'aceptado' and m.program_id = prog and m.status = 'aceptado'))
    or exists (
      select 1 from public.project_members pm
      join public.program_members m on m.user_id = pm.user_id and m.status = 'aceptado'
      join public.program_members a on a.program_id = m.program_id and a.user_id = auth.uid() and a.status = 'aceptado' and a.role = 'admin'
      where pm.project_id = p and pm.status = 'aceptado' and (prog is null or m.program_id = prog));
$$;
grant execute on function public.oversees_project(uuid, uuid) to authenticated;

-- Resumen de proyectos: nunca datos de pacientes, solo título, etapa, fechas, equipo y conteos.
drop function if exists public.research_overview(uuid);
create or replace function public.research_overview(prog uuid default null)
returns table (
  id uuid, title text, study_type text, phase text, status text, color text, blocker text,
  created_at timestamptz, last_activity_at timestamptz, stall_weeks smallint, target_date date,
  admin_nudged_at timestamptz, tasks_total integer, tasks_done integer, tasks_overdue integer,
  records integer, team jsonb, submission text)
language sql stable security definer set search_path = public
as $$
  select p.id, p.title, p.study_type, p.phase, p.status::text, p.color, p.blocker,
    p.created_at, p.last_activity_at, p.stall_weeks::smallint, p.target_date, p.admin_nudged_at,
    (select count(*)::int from public.project_tasks t where t.project_id = p.id),
    (select count(*)::int from public.project_tasks t where t.project_id = p.id and t.done_at is not null),
    (select count(*)::int from public.project_tasks t where t.project_id = p.id and t.done_at is null and t.due_date < current_date),
    (select count(*)::int from public.records r where r.project_id = p.id),
    coalesce((select jsonb_agg(jsonb_build_object('id', pm.user_id, 'name', pr.full_name, 'order', pm.author_order, 'role', pm.role)
        order by pm.author_order nulls last, pr.full_name)
      from public.project_members pm join public.profiles pr on pr.id = pm.user_id
      where pm.project_id = p.id and pm.status = 'aceptado'), '[]'::jsonb),
    (select s.status || ', ' || s.venue from public.submissions s where s.project_id = p.id
      order by coalesce(s.status_date, s.submitted_on, s.created_at::date) desc nulls last limit 1)
  from public.projects p
  where (prog is null or public.is_program_admin(prog)) and public.oversees_project(p.id, prog)
  order by p.last_activity_at asc nulls first;
$$;
grant execute on function public.research_overview(uuid) to authenticated;

-- Saludo amable al equipo desde el panel. Uno por semana por proyecto.
drop function if exists public.nudge_project(uuid, text);
create or replace function public.nudge_project(p uuid, msg text default null)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  pr record;
  body text;
begin
  if auth.uid() is null or not public.oversees_project(p) then
    raise exception 'Sin permiso';
  end if;
  select id, title, phase, admin_nudged_at into pr from public.projects where id = p;
  if pr.id is null then raise exception 'El proyecto no existe'; end if;
  if pr.admin_nudged_at is not null and pr.admin_nudged_at > now() - interval '7 days' then
    return 'reciente';
  end if;
  body := coalesce(nullif(btrim(left(msg, 400)), ''),
    'Solo para saber cómo van con ' || public.stage_label(pr.phase) || '. Si algo los detiene, cuéntenme o pregúntenle a la asesora.');
  perform public.notify_project(p, auth.uid(), 'pausa',
    public.person_name(auth.uid()) || ' pregunta cómo va «' || pr.title || '»', body, '/proyectos/' || p || '?tab=etapas');
  update public.projects set admin_nudged_at = now() where id = p;
  return 'enviado';
end;
$$;
grant execute on function public.nudge_project(uuid, text) to authenticated;

-- Plantillas del programa (o de todos), por etapa, como enlace https (Google Drive, Docs o una página).
create table if not exists public.research_templates (
  id          uuid primary key default gen_random_uuid(),
  program_id  uuid references public.programs(id) on delete cascade,
  stage       text check (stage is null or stage in
    ('pregunta', 'literatura', 'diseno', 'protocolo', 'comite', 'recoleccion', 'analisis', 'redaccion', 'envio', 'publicado', 'caso', 'consentimiento')),
  title       text not null check (char_length(title) between 2 and 200),
  url         text not null check (url ~ '^https://' and char_length(url) <= 1000),
  notes       text not null default '' check (char_length(notes) <= 600),
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index if not exists research_templates_stage_idx on public.research_templates (stage);

alter table public.research_templates enable row level security;
drop policy if exists templates_read on public.research_templates;
create policy templates_read on public.research_templates for select to authenticated
  using (program_id is null or public.is_program_member(program_id) or public.is_program_admin(program_id));
drop policy if exists templates_insert on public.research_templates;
create policy templates_insert on public.research_templates for insert to authenticated
  with check (case when program_id is null then public.is_any_program_admin() else public.is_program_admin(program_id) end);
drop policy if exists templates_update on public.research_templates;
create policy templates_update on public.research_templates for update to authenticated
  using (created_by = auth.uid() or public.is_coordinator() or (program_id is not null and public.is_program_admin(program_id)))
  with check (case when program_id is null then public.is_any_program_admin() else public.is_program_admin(program_id) end);
drop policy if exists templates_delete on public.research_templates;
create policy templates_delete on public.research_templates for delete to authenticated
  using (created_by = auth.uid() or public.is_coordinator() or (program_id is not null and public.is_program_admin(program_id)));

drop trigger if exists research_templates_guard on public.research_templates;
create trigger research_templates_guard before insert or update on public.research_templates
  for each row execute function public.guard_call();
drop trigger if exists zz_trash on public.research_templates;
create trigger zz_trash before delete on public.research_templates
  for each row execute function public.capture_deleted();
