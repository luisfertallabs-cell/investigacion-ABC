-- Proyectos creados por cualquier usuario (quien lo crea lo administra),
-- colores personalizados en proyectos y tareas, y documentos vinculados
-- (carpeta de Google Drive, documentos y enlaces).
-- Se puede ejecutar más de una vez: cada paso revisa si ya existe.

-- Administración del proyecto --------------------------------------------------

-- Coordinación administra todo; además quien creó el proyecto administra el suyo.
create or replace function public.can_manage(p uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.is_coordinator()
      or exists (select 1 from public.projects where id = p and created_by = auth.uid());
$$;

revoke execute on function public.can_manage(uuid) from public, anon;
grant execute on function public.can_manage(uuid) to authenticated;

-- Colores (paleta de la interfaz) y carpeta de Drive --------------------------

alter table public.projects
  add column if not exists color text check (color ~ '^#[0-9a-fA-F]{6}$'),
  add column if not exists drive_folder_id text check (char_length(drive_folder_id) <= 200),
  add column if not exists drive_folder_url text check (drive_folder_url ~ '^https://');

alter table public.project_tasks
  add column if not exists color text check (color ~ '^#[0-9a-fA-F]{6}$');

-- Autor forzado; solo coordinación puede reasignar un proyecto.
create or replace function public.guard_project()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
  elsif new.created_by is distinct from old.created_by and not public.is_coordinator() then
    raise exception 'Solo coordinación puede reasignar el proyecto';
  end if;
  return new;
end;
$$;

drop trigger if exists projects_guard on public.projects;
create trigger projects_guard before insert or update on public.projects
  for each row execute function public.guard_project();

-- Quien crea un proyecto queda como integrante aceptado e investigador principal.
-- Coordinación conserva su comportamiento: crea proyectos sin volverse autor.
create or replace function public.add_project_creator()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if new.created_by is not null
     and not exists (select 1 from public.profiles where id = new.created_by and role = 'coordinador') then
    insert into public.project_members (project_id, user_id, status, responded_at, role, author_order)
    values (new.id, new.created_by, 'aceptado', now(), 'Investigador principal', 1)
    on conflict (project_id, user_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists projects_add_creator on public.projects;
create trigger projects_add_creator after insert on public.projects
  for each row execute function public.add_project_creator();

revoke execute on function public.guard_project() from public, anon, authenticated;
revoke execute on function public.add_project_creator() from public, anon, authenticated;

-- Tareas: integrantes solo marcan hechas; quien administra edita todo.
create or replace function public.guard_task_update()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or public.can_manage(old.project_id) then
    if new.project_id is distinct from old.project_id and not public.is_coordinator() then
      raise exception 'Sin permiso';
    end if;
    new.done_by := case when new.done_at is null then null else coalesce(new.done_by, auth.uid()) end;
    return new;
  end if;
  if new.title is distinct from old.title
     or new.description is distinct from old.description
     or new.due_date is distinct from old.due_date
     or new.assignee_id is distinct from old.assignee_id
     or new.project_id is distinct from old.project_id
     or new.position is distinct from old.position
     or new.color is distinct from old.color then
    raise exception 'Solo quien administra el proyecto puede editar la tarea';
  end if;
  new.done_by := case when new.done_at is null then null else auth.uid() end;
  return new;
end;
$$;

-- Integrantes: quien administra acepta solicitudes y asigna roles; el residente
-- solo responde su invitación.
create or replace function public.guard_member_update()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null or public.is_coordinator() then
    new.responded_at := coalesce(new.responded_at, now());
    return new;
  end if;
  if new.user_id <> old.user_id or new.project_id <> old.project_id then
    raise exception 'Sin permiso';
  end if;
  -- Responder la invitación propia.
  if old.user_id = auth.uid() and old.status = 'invitado' and new.status in ('aceptado', 'rechazado')
     and new.role is not distinct from old.role and new.author_order is not distinct from old.author_order then
    new.responded_at := now();
    return new;
  end if;
  if public.can_manage(old.project_id) then
    if new.status is distinct from old.status
       and not (old.status = 'solicitado' and new.status in ('aceptado', 'rechazado')) then
      raise exception 'Cambio de estado no permitido';
    end if;
    if new.status is distinct from old.status then
      new.responded_at := now();
    end if;
    return new;
  end if;
  raise exception 'Cambio no permitido';
end;
$$;

-- Políticas que pasan de coordinación a "quien administra" ---------------------

drop policy if exists projects_read on public.projects;
drop policy if exists projects_write on public.projects;
drop policy if exists projects_read on public.projects;
create policy projects_read on public.projects for select to authenticated
  using (public.is_coordinator() or created_by = auth.uid() or status = 'abierto' or public.has_any_link(id));
drop policy if exists projects_insert on public.projects;
create policy projects_insert on public.projects for insert to authenticated
  with check (true);
drop policy if exists projects_update on public.projects;
create policy projects_update on public.projects for update to authenticated
  using (public.can_manage(id)) with check (public.can_manage(id));
drop policy if exists projects_delete on public.projects;
create policy projects_delete on public.projects for delete to authenticated
  using (public.can_manage(id));

drop policy if exists members_insert on public.project_members;
drop policy if exists members_update on public.project_members;
drop policy if exists members_delete on public.project_members;
drop policy if exists members_insert on public.project_members;
create policy members_insert on public.project_members for insert to authenticated
  with check (
    public.is_coordinator()
    or (status = 'invitado' and public.can_manage(project_id))
    or (user_id = auth.uid() and status = 'solicitado'
        and exists (select 1 from public.projects p where p.id = project_id and p.status = 'abierto'))
  );
drop policy if exists members_update on public.project_members;
create policy members_update on public.project_members for update to authenticated
  using (user_id = auth.uid() or public.can_manage(project_id))
  with check (user_id = auth.uid() or public.can_manage(project_id));
drop policy if exists members_delete on public.project_members;
create policy members_delete on public.project_members for delete to authenticated
  using (public.can_manage(project_id) or (user_id = auth.uid() and status = 'solicitado'));

drop policy if exists variables_write on public.project_variables;
drop policy if exists variables_write on public.project_variables;
create policy variables_write on public.project_variables for all to authenticated
  using (public.can_manage(project_id)) with check (public.can_manage(project_id));

drop policy if exists tasks_write on public.project_tasks;
drop policy if exists tasks_delete on public.project_tasks;
drop policy if exists tasks_write on public.project_tasks;
create policy tasks_write on public.project_tasks for insert to authenticated
  with check (public.can_manage(project_id));
drop policy if exists tasks_delete on public.project_tasks;
create policy tasks_delete on public.project_tasks for delete to authenticated
  using (public.can_manage(project_id));

drop policy if exists records_delete on public.records;
drop policy if exists records_delete on public.records;
create policy records_delete on public.records for delete to authenticated
  using (public.can_manage(project_id) or (created_by = auth.uid() and public.is_member(project_id)));

drop policy if exists ext_authors_write on public.project_external_authors;
drop policy if exists ext_authors_write on public.project_external_authors;
create policy ext_authors_write on public.project_external_authors for all to authenticated
  using (public.can_manage(project_id)) with check (public.can_manage(project_id));

drop policy if exists messages_delete on public.project_messages;
drop policy if exists messages_delete on public.project_messages;
create policy messages_delete on public.project_messages for delete to authenticated
  using (public.can_manage(project_id) or user_id = auth.uid());

drop policy if exists threads_delete on public.advisor_threads;
drop policy if exists threads_delete on public.advisor_threads;
create policy threads_delete on public.advisor_threads for delete to authenticated
  using (user_id = auth.uid() or (project_id is not null and public.can_manage(project_id)));

-- Documentos del proyecto ------------------------------------------------------

do $$ begin
  create type public.document_kind as enum ('carpeta', 'documento', 'hoja', 'presentacion', 'pdf', 'enlace');
exception when duplicate_object then null;
end $$;

create table if not exists public.project_documents (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects(id) on delete cascade,
  title       text not null check (char_length(title) between 1 and 200),
  url         text not null check (url ~ '^https://' and char_length(url) <= 2000),
  kind        public.document_kind not null default 'enlace',
  google_id   text check (char_length(google_id) <= 200),
  created_by  uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
comment on table public.project_documents is 'Enlaces a documentos del proyecto. Nunca subir datos identificables de pacientes.';

create index if not exists project_documents_project_id_created_at_idx on public.project_documents (project_id, created_at desc);

create or replace function public.guard_document()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
  elsif new.created_by is distinct from old.created_by or new.project_id is distinct from old.project_id then
    raise exception 'Sin permiso';
  end if;
  return new;
end;
$$;

drop trigger if exists project_documents_guard on public.project_documents;
create trigger project_documents_guard before insert or update on public.project_documents
  for each row execute function public.guard_document();

revoke execute on function public.guard_document() from public, anon, authenticated;

alter table public.project_documents enable row level security;

drop policy if exists documents_read on public.project_documents;
create policy documents_read on public.project_documents for select to authenticated
  using (public.can_manage(project_id) or public.is_member(project_id));
drop policy if exists documents_insert on public.project_documents;
create policy documents_insert on public.project_documents for insert to authenticated
  with check (public.can_manage(project_id) or public.is_member(project_id));
drop policy if exists documents_update on public.project_documents;
create policy documents_update on public.project_documents for update to authenticated
  using (public.can_manage(project_id) or created_by = auth.uid())
  with check (public.can_manage(project_id) or (created_by = auth.uid() and public.is_member(project_id)));
drop policy if exists documents_delete on public.project_documents;
create policy documents_delete on public.project_documents for delete to authenticated
  using (public.can_manage(project_id) or created_by = auth.uid());

-- Correos del equipo para compartir la carpeta de Drive. Solo los ve quien
-- pertenece al proyecto o lo administra, y solo de integrantes aceptados.
create or replace function public.project_member_emails(p uuid)
returns table (user_id uuid, email text)
language sql stable security definer set search_path = public, auth
as $$
  select m.user_id, u.email::text
  from public.project_members m
  join auth.users u on u.id = m.user_id
  where m.project_id = p and m.status = 'aceptado'
    and (public.is_member(p) or public.can_manage(p));
$$;

revoke execute on function public.project_member_emails(uuid) from public, anon;
grant execute on function public.project_member_emails(uuid) to authenticated;
