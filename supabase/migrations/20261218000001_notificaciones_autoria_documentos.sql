-- 10. Notificaciones por proyecto y programa, primer autor con funciones de
-- administración, coordinación autodesignada en programas de enseñanza y
-- documentos propios con edición en tiempo real (Yjs).
-- Requiere las migraciones 1 a 9. Se puede ejecutar más de una vez sin error.

do $$
begin
  if to_regclass('public.study_plans') is null then
    raise exception 'Falta la migración 8: ejecuta primero 20261216000001_estudio_comunidad_referencias.sql';
  end if;
end $$;

-- Primer autor -----------------------------------------------------------------------
-- Administra el proyecto quien lo creó, coordinación y el integrante aceptado con orden
-- de autoría 1 (primer autor): invita, acepta solicitudes, asigna autoría y roles,
-- agrega o quita coautores y crea o edita pendientes. Borrar el proyecto sigue siendo
-- solo de quien lo creó o de coordinación.
create or replace function public.can_manage(p uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.is_coordinator()
      or exists (select 1 from public.projects where id = p and created_by = auth.uid())
      or exists (select 1 from public.project_members
                 where project_id = p and user_id = auth.uid() and status = 'aceptado' and author_order = 1);
$$;

drop policy if exists projects_delete on public.projects;
create policy projects_delete on public.projects for delete to authenticated
  using (public.is_coordinator() or created_by = auth.uid());

-- Notificaciones --------------------------------------------------------------------------

create table if not exists public.notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  actor_id   uuid references public.profiles(id) on delete set null,
  kind       text not null check (char_length(kind) <= 40),
  project_id uuid references public.projects(id) on delete cascade,
  program_id uuid references public.programs(id) on delete cascade,
  title      text not null check (char_length(title) <= 300),
  body       text not null default '' check (char_length(body) <= 500),
  link       text not null default '' check (char_length(link) <= 300),
  n          integer not null default 1,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;
drop policy if exists notifications_read on public.notifications;
create policy notifications_read on public.notifications for select to authenticated using (user_id = auth.uid());
drop policy if exists notifications_update on public.notifications;
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists notifications_delete on public.notifications;
create policy notifications_delete on public.notifications for delete to authenticated using (user_id = auth.uid());

-- Desde el cliente solo se marca como leída. Las actualizaciones que hace notify()
-- vienen de otro trigger (profundidad mayor a 1) y pueden sumar a una existente.
create or replace function public.guard_notification()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or pg_trigger_depth() > 1 then return new; end if;
  new.user_id := old.user_id; new.actor_id := old.actor_id; new.kind := old.kind;
  new.project_id := old.project_id; new.program_id := old.program_id;
  new.title := old.title; new.body := old.body; new.link := old.link; new.n := old.n;
  new.created_at := old.created_at;
  return new;
end;
$$;
drop trigger if exists notifications_guard on public.notifications;
create trigger notifications_guard before update on public.notifications
  for each row execute function public.guard_notification();

create or replace function public.person_name(u uuid)
returns text
language sql stable security definer set search_path = public
as $$ select coalesce((select full_name from public.profiles where id = u), 'Alguien'); $$;

-- Agrega una notificación. Si la misma persona hizo lo mismo en el mismo proyecto en los
-- últimos 15 minutos y no se ha leído, se suma a la anterior ("agregó 12 pendientes").
create or replace function public.notify(
  recipient uuid, actor uuid, k text, proj uuid, prog uuid, t text, b text, l text, plural text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  prev bigint;
begin
  if recipient is null or recipient = actor then return; end if;
  if plural is not null then
    select id into prev from public.notifications
    where user_id = recipient and actor_id is not distinct from actor and kind = k
      and project_id is not distinct from proj and read_at is null and created_at > now() - interval '15 minutes'
    order by id desc limit 1;
    if prev is not null then
      update public.notifications
      set n = n + 1, title = replace(plural, '{n}', (n + 1)::text), body = b, created_at = now()
      where id = prev;
      return;
    end if;
  end if;
  insert into public.notifications (user_id, actor_id, kind, project_id, program_id, title, body, link)
  values (recipient, actor, k, proj, prog, left(t, 300), left(coalesce(b, ''), 500), left(coalesce(l, ''), 300));
end;
$$;

-- A todos los integrantes aceptados del proyecto (y a quien lo creó), menos a quien actúa.
create or replace function public.notify_project(
  proj uuid, actor uuid, k text, t text, b text, l text, plural text default null, skip uuid default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  r record;
begin
  for r in
    select user_id from public.project_members where project_id = proj and status = 'aceptado'
    union
    select created_by from public.projects where id = proj and created_by is not null
  loop
    if r.user_id is distinct from skip then
      perform public.notify(r.user_id, actor, k, proj, null, t, b, l, plural);
    end if;
  end loop;
end;
$$;

revoke execute on function public.notify(uuid, uuid, text, uuid, uuid, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.notify_project(uuid, uuid, text, text, text, text, text, uuid) from public, anon, authenticated;

create or replace function public.project_title(p uuid)
returns text
language sql stable security definer set search_path = public
as $$ select coalesce((select title from public.projects where id = p), 'el proyecto'); $$;

-- Integrantes: invitación, solicitud, aceptación, autoría y salida.
create or replace function public.notify_members()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  actor uuid := auth.uid();
  proj uuid := coalesce(new.project_id, old.project_id);
  ttl text := public.project_title(coalesce(new.project_id, old.project_id));
  link text := '/proyectos/' || coalesce(new.project_id, old.project_id);
  r record;
begin
  if tg_op = 'INSERT' then
    if new.status = 'invitado' then
      perform public.notify(new.user_id, actor, 'invitacion', proj, null,
        public.person_name(actor) || ' te invitó a «' || ttl || '»', 'Acepta o rechaza la invitación', link);
    elsif new.status = 'solicitado' then
      for r in select created_by as id from public.projects where id = proj
               union select user_id from public.project_members where project_id = proj and status = 'aceptado' and author_order = 1 loop
        perform public.notify(r.id, new.user_id, 'solicitud', proj, null,
          public.person_name(new.user_id) || ' quiere unirse a «' || ttl || '»', '', link || '?tab=equipo');
      end loop;
    end if;
    return new;
  elsif tg_op = 'UPDATE' then
    if new.status is distinct from old.status then
      if new.status = 'aceptado' then
        perform public.notify_project(proj, new.user_id, 'integrante',
          public.person_name(new.user_id) || ' se unió a «' || ttl || '»', '', link || '?tab=equipo', null, new.user_id);
        if actor is distinct from new.user_id then
          perform public.notify(new.user_id, actor, 'integrante', proj, null, 'Ya formas parte de «' || ttl || '»', '', link);
        end if;
      elsif new.status = 'rechazado' and old.status = 'invitado' then
        for r in select created_by as id from public.projects where id = proj loop
          perform public.notify(r.id, new.user_id, 'integrante', proj, null,
            public.person_name(new.user_id) || ' rechazó la invitación a «' || ttl || '»', '', link || '?tab=equipo');
        end loop;
      end if;
    end if;
    if new.status = 'aceptado' and (new.author_order is distinct from old.author_order or new.role is distinct from old.role) then
      perform public.notify(new.user_id, actor, 'autoria', proj, null,
        case when new.author_order = 1 then 'Ahora eres primer autor de «' || ttl || '»'
             when new.author_order is not null then 'Eres coautor ' || new.author_order || ' de «' || ttl || '»'
             else 'Cambió tu papel en «' || ttl || '»' end,
        coalesce(new.role, ''), link || '?tab=equipo');
    end if;
    return new;
  else
    if old.status = 'aceptado' and actor is distinct from old.user_id then
      perform public.notify(old.user_id, actor, 'integrante', proj, null, 'Ya no formas parte de «' || ttl || '»', '', '/proyectos');
    end if;
    return old;
  end if;
end;
$$;
drop trigger if exists members_notify on public.project_members;
create trigger members_notify after insert or update or delete on public.project_members
  for each row execute function public.notify_members();

-- Pendientes: nuevos, asignados y completados.
create or replace function public.notify_tasks()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  actor uuid := auth.uid();
  who text := public.person_name(auth.uid());
  ttl text := public.project_title(new.project_id);
  link text := '/proyectos/' || new.project_id || '?tab=plan';
begin
  if actor is null then return new; end if;
  if tg_op = 'INSERT' then
    perform public.notify_project(new.project_id, actor, 'pendiente',
      who || ' agregó un pendiente en «' || ttl || '»', new.title, link,
      who || ' agregó {n} pendientes en «' || ttl || '»', new.assignee_id);
    if new.assignee_id is not null then
      perform public.notify(new.assignee_id, actor, 'asignado', new.project_id, null,
        who || ' te asignó un pendiente en «' || ttl || '»', new.title || ', vence ' || to_char(new.due_date, 'DD/MM/YYYY'), link,
        who || ' te asignó {n} pendientes en «' || ttl || '»');
    end if;
  else
    if new.done_at is not null and old.done_at is null then
      perform public.notify_project(new.project_id, actor, 'hecho',
        who || ' completó un pendiente en «' || ttl || '»', new.title, link,
        who || ' completó {n} pendientes en «' || ttl || '»');
    elsif new.assignee_id is distinct from old.assignee_id and new.assignee_id is not null then
      perform public.notify(new.assignee_id, actor, 'asignado', new.project_id, null,
        who || ' te asignó un pendiente en «' || ttl || '»', new.title, link,
        who || ' te asignó {n} pendientes en «' || ttl || '»');
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists tasks_notify on public.project_tasks;
create trigger tasks_notify after insert or update on public.project_tasks
  for each row execute function public.notify_tasks();

-- Fase del proyecto.
create or replace function public.notify_phase()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and new.phase is distinct from old.phase then
    perform public.notify_project(new.id, auth.uid(), 'fase',
      '«' || new.title || '» pasó a ' || case new.phase::text
        when 'idea' then 'Idea' when 'protocolo' then 'Protocolo' when 'comite' then 'Comité de ética'
        when 'recoleccion' then 'Recolección' when 'analisis' then 'Análisis' when 'redaccion' then 'Redacción'
        when 'envio' then 'Envío' when 'revision' then 'Revisión por pares' else 'Publicado' end, public.person_name(auth.uid()), '/proyectos/' || new.id);
  end if;
  return new;
end;
$$;
drop trigger if exists projects_notify_phase on public.projects;
create trigger projects_notify_phase after update on public.projects
  for each row execute function public.notify_phase();

-- Envíos a revistas o congresos.
create or replace function public.notify_submission()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null and (tg_op = 'INSERT' or new.status is distinct from old.status) then
    perform public.notify_project(new.project_id, auth.uid(), 'envio',
      new.venue || ': ' || new.status, public.project_title(new.project_id), '/proyectos/' || new.project_id || '?tab=envios');
  end if;
  return new;
end;
$$;
drop trigger if exists submissions_notify on public.submissions;
create trigger submissions_notify after insert or update on public.submissions
  for each row execute function public.notify_submission();

-- Mensajes del chat del proyecto (agrupados por persona).
create or replace function public.notify_project_message()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  who text := public.person_name(new.user_id);
  ttl text := public.project_title(new.project_id);
begin
  perform public.notify_project(new.project_id, new.user_id, 'chat',
    who || ' escribió en «' || ttl || '»', left(new.body, 140), '/proyectos/' || new.project_id || '?tab=mensajes',
    who || ' escribió {n} mensajes en «' || ttl || '»');
  return new;
end;
$$;
drop trigger if exists project_messages_notify on public.project_messages;
create trigger project_messages_notify after insert on public.project_messages
  for each row execute function public.notify_project_message();

-- Coordinación de programas de enseñanza ----------------------------------------------
-- Un integrante aceptado puede designarse coordinador (admin) si el programa lo permite.
-- Queda registrado quién y cuándo, se ve en el programa y se avisa a todos.

alter table public.programs add column if not exists self_coordinator boolean not null default true;
alter table public.program_members add column if not exists designated_at timestamptz;
alter table public.program_members add column if not exists designated_by uuid references public.profiles(id) on delete set null;

create or replace function public.guard_program_member()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  is_open boolean;
  allow_self boolean;
begin
  if auth.uid() is null or public.is_program_admin(new.program_id)
     or (tg_op = 'INSERT' and exists (select 1 from public.programs where id = new.program_id and created_by = auth.uid())) then
    if tg_op = 'UPDATE' and new.user_id is distinct from old.user_id then raise exception 'Sin permiso'; end if;
    if tg_op = 'UPDATE' and new.role is distinct from old.role then
      new.designated_at := case when new.role = 'admin' then now() else null end;
      new.designated_by := case when new.role = 'admin' then auth.uid() else null end;
    end if;
    return new;
  end if;
  if tg_op = 'UPDATE' then
    -- Autodesignarse coordinador: solo el propio registro, aceptado, y solo el rol.
    select self_coordinator into allow_self from public.programs where id = old.program_id;
    if old.user_id = auth.uid() and old.status = 'aceptado' and coalesce(allow_self, false)
       and old.role = 'integrante' and new.role = 'admin'
       and new.status = old.status and new.program_id = old.program_id and new.user_id = old.user_id then
      new.joined_at := old.joined_at;
      new.designated_at := now();
      new.designated_by := auth.uid();
      return new;
    end if;
    raise exception 'Solo quien coordina el programa cambia roles o solicitudes';
  end if;
  select open into is_open from public.programs where id = new.program_id;
  new.user_id := auth.uid();
  new.role := 'integrante';
  new.status := case when coalesce(is_open, false) then 'aceptado' else 'solicitado' end;
  new.joined_at := now();
  new.designated_at := null;
  new.designated_by := null;
  return new;
end;
$$;

drop policy if exists program_members_update on public.program_members;
create policy program_members_update on public.program_members for update to authenticated
  using (public.is_program_admin(program_id) or user_id = auth.uid())
  with check (public.is_program_admin(program_id) or user_id = auth.uid());

create or replace function public.notify_program_member()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  pname text := coalesce((select name from public.programs where id = coalesce(new.program_id, old.program_id)), 'el programa');
  link text := '/comunidad/' || coalesce(new.program_id, old.program_id);
  r record;
begin
  if tg_op = 'INSERT' and new.status = 'solicitado' then
    for r in select user_id from public.program_members where program_id = new.program_id and role = 'admin' and status = 'aceptado' loop
      perform public.notify(r.user_id, new.user_id, 'programa', null, new.program_id,
        public.person_name(new.user_id) || ' pidió darse de alta en ' || pname, '', link);
    end loop;
  elsif tg_op = 'UPDATE' then
    if new.role = 'admin' and old.role is distinct from 'admin' then
      for r in select user_id from public.program_members where program_id = new.program_id and status = 'aceptado' loop
        perform public.notify(r.user_id, auth.uid(), 'coordinacion', null, new.program_id,
          case when new.designated_by = new.user_id
               then public.person_name(new.user_id) || ' se designó coordinador de ' || pname
               else public.person_name(auth.uid()) || ' nombró coordinador a ' || public.person_name(new.user_id) || ' en ' || pname end,
          'Puede ver la actividad de los integrantes', link);
      end loop;
      if new.user_id = auth.uid() then
        perform public.notify(new.user_id, null, 'coordinacion', null, new.program_id,
          'Te designaste coordinador de ' || pname, 'Todos los integrantes recibieron el aviso', link);
      end if;
    elsif new.status = 'aceptado' and old.status = 'solicitado' then
      perform public.notify(new.user_id, auth.uid(), 'programa', null, new.program_id, 'Ya estás dado de alta en ' || pname, '', link);
    end if;
  end if;
  return coalesce(new, old);
end;
$$;
drop trigger if exists program_members_notify on public.program_members;
create trigger program_members_notify after insert or update on public.program_members
  for each row execute function public.notify_program_member();

-- Documentos propios ------------------------------------------------------------------------
-- El contenido es un documento Yjs: cada cambio se guarda como una actualización en
-- doc_updates y llega a los demás por Realtime. Al abrirlo se aplican todas; cuando
-- hay muchas, el cliente las compacta en una sola (compact_doc).

create table if not exists public.docs (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  project_id  uuid references public.projects(id) on delete cascade,
  program_id  uuid references public.programs(id) on delete cascade,
  title       text not null default 'Documento sin título' check (char_length(title) between 1 and 200),
  kind        text not null default 'documento' check (kind in ('documento', 'protocolo', 'resumen', 'articulo', 'tesis', 'otro')),
  ref_style   text check (char_length(ref_style) <= 40),
  seed_html   text not null default '' check (char_length(seed_html) <= 200000),
  snapshot    text not null default '' check (char_length(snapshot) <= 400000),
  words       integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles(id) on delete set null,
  check (project_id is null or program_id is null)
);
create index if not exists docs_project_idx on public.docs (project_id);
create index if not exists docs_owner_idx on public.docs (owner_id);

create table if not exists public.doc_updates (
  id         bigint generated always as identity primary key,
  doc_id     uuid not null references public.docs(id) on delete cascade,
  data       text not null check (char_length(data) <= 2000000),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists doc_updates_doc_idx on public.doc_updates (doc_id, id);

create or replace function public.can_read_doc(d uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.docs x where x.id = d and (
    x.owner_id = auth.uid()
    or (x.project_id is not null and (public.is_member(x.project_id) or public.can_manage(x.project_id)))
    or (x.program_id is not null and (public.is_program_member(x.program_id) or public.is_program_admin(x.program_id)))));
$$;
revoke execute on function public.can_read_doc(uuid) from public, anon;
grant execute on function public.can_read_doc(uuid) to authenticated;

create or replace function public.guard_doc()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then new.owner_id := auth.uid(); end if;
    if new.project_id is not null and not (public.is_member(new.project_id) or public.can_manage(new.project_id)) then
      raise exception 'Solo integrantes del proyecto';
    end if;
    if new.program_id is not null and not (public.is_program_member(new.program_id) or public.is_program_admin(new.program_id)) then
      raise exception 'Solo integrantes del programa';
    end if;
  else
    new.owner_id := old.owner_id;
    new.project_id := old.project_id;
    new.program_id := old.program_id;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;
drop trigger if exists docs_guard on public.docs;
create trigger docs_guard before insert or update on public.docs
  for each row execute function public.guard_doc();

alter table public.docs enable row level security;
-- Regla de lectura sobre las columnas de la fila (la app lee la fila recién creada).
drop policy if exists docs_read on public.docs;
create policy docs_read on public.docs for select to authenticated using (
  owner_id = auth.uid()
  or (project_id is not null and (public.is_member(project_id) or public.can_manage(project_id)))
  or (program_id is not null and (public.is_program_member(program_id) or public.is_program_admin(program_id))));
drop policy if exists docs_insert on public.docs;
create policy docs_insert on public.docs for insert to authenticated with check (true);
drop policy if exists docs_update on public.docs;
create policy docs_update on public.docs for update to authenticated
  using (public.can_read_doc(id)) with check (true);
drop policy if exists docs_delete on public.docs;
create policy docs_delete on public.docs for delete to authenticated
  using (owner_id = auth.uid() or (project_id is not null and public.can_manage(project_id))
         or (program_id is not null and public.is_program_admin(program_id)));

create or replace function public.guard_doc_update_row()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null then new.created_by := auth.uid(); end if;
  new.created_at := now();
  return new;
end;
$$;
drop trigger if exists doc_updates_guard on public.doc_updates;
create trigger doc_updates_guard before insert on public.doc_updates
  for each row execute function public.guard_doc_update_row();

alter table public.doc_updates enable row level security;
drop policy if exists doc_updates_read on public.doc_updates;
create policy doc_updates_read on public.doc_updates for select to authenticated using (public.can_read_doc(doc_id));
drop policy if exists doc_updates_insert on public.doc_updates;
create policy doc_updates_insert on public.doc_updates for insert to authenticated with check (public.can_read_doc(doc_id));

-- Reemplaza las actualizaciones hasta "upto" por el estado completo que las incluye.
create or replace function public.compact_doc(d uuid, state text, upto bigint)
returns void
language plpgsql security definer set search_path = public
as $$
begin
  if not public.can_read_doc(d) then raise exception 'Sin acceso'; end if;
  if char_length(state) > 2000000 then raise exception 'Documento demasiado grande'; end if;
  insert into public.doc_updates (doc_id, data, created_by) values (d, state, auth.uid());
  delete from public.doc_updates where doc_id = d and id <= upto;
end;
$$;
revoke execute on function public.compact_doc(uuid, text, bigint) from public, anon;
grant execute on function public.compact_doc(uuid, text, bigint) to authenticated;

-- Aviso al equipo cuando se crea un documento del proyecto.
create or replace function public.notify_doc()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.project_id is not null and auth.uid() is not null then
    perform public.notify_project(new.project_id, auth.uid(), 'documento',
      public.person_name(auth.uid()) || ' creó «' || new.title || '»', public.project_title(new.project_id), '/documentos/' || new.id);
  end if;
  return new;
end;
$$;
drop trigger if exists docs_notify on public.docs;
create trigger docs_notify after insert on public.docs
  for each row execute function public.notify_doc();

-- Canales privados de Realtime "doc:<id>" para ver quién está y dónde escribe.
create or replace function public.can_join_doc_topic(t text)
returns boolean
language plpgsql stable security definer set search_path = public
as $$
begin
  if t !~ '^doc:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return false; end if;
  return public.can_read_doc(substring(t from 5)::uuid);
end;
$$;
revoke execute on function public.can_join_doc_topic(text) from public, anon;
grant execute on function public.can_join_doc_topic(text) to authenticated;

do $$
begin
  if to_regclass('realtime.messages') is not null and to_regprocedure('realtime.topic()') is not null then
    execute 'drop policy if exists doc_presence_read on realtime.messages';
    execute 'create policy doc_presence_read on realtime.messages for select to authenticated using (public.can_join_doc_topic(realtime.topic()))';
    execute 'drop policy if exists doc_presence_write on realtime.messages';
    execute 'create policy doc_presence_write on realtime.messages for insert to authenticated with check (public.can_join_doc_topic(realtime.topic()))';
  end if;
end $$;

-- Realtime (cambios en vivo) --------------------------------------------------------------
do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['notifications', 'doc_updates', 'project_tasks', 'project_members', 'docs'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
