-- Papelera: todo lo que un usuario elimina se guarda 30 días y se puede restaurar.
-- Requiere la migración 10 (20261218000001_notificaciones_autoria_documentos.sql).
-- Se puede ejecutar más de una vez.
--
-- Cómo funciona:
--   Un trigger antes de borrar copia cada fila (y las que caen en cascada, en la misma
--   transacción) a public.trash con el número de transacción como lote. La fila que borró
--   el usuario queda como "head"; las de la cascada (pg_trigger_depth() > 1), como
--   dependientes (se mide en el trigger previo, que corre dentro del borrado en cascada). Restaurar reinserta todo el lote tal como estaba (mismos id, autores y
--   fechas), sin avisos ni bitácora, y lo saca de la papelera. Solo quien eliminó ve y
--   restaura su lote. Los borrados sin sesión (SQL Editor, service role, baja de cuenta)
--   no se guardan.

do $$
begin
  if to_regclass('public.docs') is null then
    raise exception 'Falta la migración 20261218000001_notificaciones_autoria_documentos.sql. Ejecútala primero.';
  end if;
end $$;

create table if not exists public.trash (
  id          bigint generated always as identity primary key,
  batch       bigint not null,
  deleted_by  uuid not null references public.profiles(id) on delete cascade,
  deleted_at  timestamptz not null default now(),
  table_name  text not null,
  head        boolean not null,
  row         jsonb not null
);
create index if not exists trash_owner_idx on public.trash (deleted_by, batch);
create index if not exists trash_date_idx on public.trash (deleted_at);

alter table public.trash enable row level security;
drop policy if exists trash_read on public.trash;
create policy trash_read on public.trash for select to authenticated using (deleted_by = auth.uid());
-- Sin políticas de escritura: solo los triggers y las funciones de abajo escriben.

-- Captura -------------------------------------------------------------------------

create or replace function public.capture_deleted()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  uid uuid := auth.uid();
  is_head boolean := pg_trigger_depth() <= 1;
  j jsonb;
begin
  if uid is null or current_setting('sara.restaurando', true) = 'on' then
    return old;
  end if;
  -- Tablas que solo se guardan cuando caen en cascada (historial, fragmentos, compactación).
  if tg_nargs > 0 and tg_argv[0] = 'child' and is_head then
    return old;
  end if;
  j := to_jsonb(old);
  if tg_table_name = 'study_chunks' then j := j - 'tsv'; end if;
  insert into public.trash (batch, deleted_by, table_name, head, row)
  values (txid_current(), uid, tg_table_name, is_head, j);
  return old;
end;
$$;
revoke execute on function public.capture_deleted() from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array[
    'projects', 'project_members', 'project_variables', 'project_tasks', 'records',
    'project_external_authors', 'project_messages', 'project_documents', 'submissions',
    'agenda_items', 'groups', 'group_members', 'calendar_events', 'advisor_threads',
    'patients', 'clinical_notes', 'ideas', 'programs', 'program_members', 'direct_messages',
    'shared_docs', 'study_plans', 'study_topics', 'study_sources', 'flashcards', 'quizzes',
    'presentations', 'refs', 'docs', 'congresses'
  ] loop
    execute format('drop trigger if exists zz_trash on public.%I', t);
    execute format('create trigger zz_trash before delete on public.%I for each row execute function public.capture_deleted()', t);
  end loop;
  foreach t in array array[
    'advisor_messages', 'doc_updates', 'study_chunks', 'study_reviews', 'quiz_attempts',
    'project_nudges', 'congress_plans'
  ] loop
    execute format('drop trigger if exists zz_trash on public.%I', t);
    execute format('create trigger zz_trash before delete on public.%I for each row execute function public.capture_deleted(%L)', t, 'child');
  end loop;
end $$;

-- Al restaurar no se mandan avisos ni se escribe bitácora, y se respetan titulares y autores.

create or replace function public.notify(
  recipient uuid, actor uuid, k text, proj uuid, prog uuid, t text, b text, l text, plural text default null)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  prev bigint;
begin
  if current_setting('sara.restaurando', true) = 'on' then return; end if;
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

create or replace function public.log_activity()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  actor uuid;
  last_id bigint;
begin
  if current_setting('sara.restaurando', true) = 'on' then return new; end if;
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

create or replace function public.guard_doc()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if current_setting('sara.restaurando', true) = 'on' then return new; end if;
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

create or replace function public.add_project_creator()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if current_setting('sara.restaurando', true) = 'on' then return new; end if;
  if new.created_by is not null
     and not exists (select 1 from public.profiles where id = new.created_by and role = 'coordinador') then
    insert into public.project_members (project_id, user_id, status, responded_at, role, author_order)
    values (new.id, new.created_by, 'aceptado', now(), 'Investigador principal', 1)
    on conflict (project_id, user_id) do nothing;
  end if;
  return new;
end;
$$;

revoke execute on function public.notify(uuid, uuid, text, uuid, uuid, text, text, text, text) from public, anon, authenticated;
revoke execute on function public.log_activity() from public, anon, authenticated;
revoke execute on function public.guard_doc() from public, anon, authenticated;
revoke execute on function public.add_project_creator() from public, anon, authenticated;

-- Consulta ----------------------------------------------------------------------

create or replace function public.trash_label(t text, j jsonb)
returns text
language sql stable security definer set search_path = public
as $$
  select left(coalesce(case t
    when 'records' then 'Folio ' || (j->>'folio')
    when 'project_members' then public.person_name((j->>'user_id')::uuid) || ' en «' || public.project_title((j->>'project_id')::uuid) || '»'
    when 'program_members' then public.person_name((j->>'user_id')::uuid) || ' en '
      || coalesce((select name from public.programs where id = (j->>'program_id')::uuid), 'un programa')
    when 'group_members' then public.person_name((j->>'user_id')::uuid)
    when 'clinical_notes' then 'Nota de ' || (j->>'kind') || ' del ' || to_char((j->>'note_date')::date, 'DD/MM/YYYY')
    when 'flashcards' then j->>'front'
    when 'project_messages' then j->>'body'
    when 'direct_messages' then j->>'body'
    when 'submissions' then j->>'venue'
    when 'project_external_authors' then j->>'full_name'
    when 'patients' then j->>'full_name'
    when 'project_variables' then j->>'label'
    else coalesce(j->>'title', j->>'name')
  end, ''), 160);
$$;
revoke execute on function public.trash_label(text, jsonb) from public, anon, authenticated;

-- Lotes del usuario de los últimos 30 días; borra lo más antiguo.
create or replace function public.trash_list()
returns table (batch bigint, deleted_at timestamptz, items jsonb, dependents integer)
language plpgsql security definer set search_path = public
as $$
begin
  delete from public.trash where trash.deleted_at < now() - interval '30 days';
  return query
    select t.batch, max(t.deleted_at),
      jsonb_agg(jsonb_build_object('t', t.table_name, 'label', public.trash_label(t.table_name, t.row)) order by t.id)
        filter (where t.head),
      (count(*) filter (where not t.head))::integer
    from public.trash t
    where t.deleted_by = auth.uid()
    group by t.batch
    having bool_or(t.head)
    order by 2 desc
    limit 300;
end;
$$;
revoke execute on function public.trash_list() from public, anon;
grant execute on function public.trash_list() to authenticated;

-- Restaurar ---------------------------------------------------------------------

create or replace function public.trash_restore(b bigint)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  uid uuid := auth.uid();
  claims text := current_setting('request.jwt.claims', true);
  sub text := current_setting('request.jwt.claim.sub', true);
  pending bigint[];
  remaining bigint[];
  tid bigint;
  r public.trash%rowtype;
  cols text;
  restored integer := 0;
  failed integer := 0;
  pass integer := 0;
  progress boolean;
begin
  if uid is null then raise exception 'Inicia sesión'; end if;
  select array_agg(id order by id) into pending from public.trash where batch = b and deleted_by = uid;
  if pending is null then raise exception 'Ya no está en la papelera'; end if;

  -- Sin usuario en la sesión los triggers conservan titulares y autores originales;
  -- la bandera evita avisos, bitácora y que el creador se agregue dos veces.
  perform set_config('sara.restaurando', 'on', true);
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- Primero los padres (se capturan antes que su cascada); lo que falle por llave foránea se reintenta.
  loop
    pass := pass + 1;
    progress := false;
    remaining := '{}';
    foreach tid in array pending loop
      select * into r from public.trash where id = tid;
      select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into cols
      from pg_attribute a
      where a.attrelid = format('public.%I', r.table_name)::regclass
        and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
        and r.row ? a.attname;
      begin
        execute format(
          'insert into public.%I (%s) overriding system value select %s from jsonb_populate_record(null::public.%I, $1) on conflict do nothing',
          r.table_name, cols, cols, r.table_name) using r.row;
        restored := restored + 1;
        progress := true;
      exception
        when foreign_key_violation then remaining := remaining || tid;
        when others then failed := failed + 1;
      end;
    end loop;
    pending := remaining;
    exit when cardinality(pending) = 0 or not progress or pass >= 10;
  end loop;
  failed := failed + coalesce(cardinality(pending), 0);

  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(sub, ''), true);
  perform set_config('sara.restaurando', 'off', true);

  delete from public.trash where batch = b and deleted_by = uid;
  return jsonb_build_object('restored', restored, 'failed', failed);
end;
$$;
revoke execute on function public.trash_restore(bigint) from public, anon;
grant execute on function public.trash_restore(bigint) to authenticated;

-- Eliminar definitivamente un lote, o vaciar la papelera (b nulo).
create or replace function public.trash_purge(b bigint default null)
returns void
language sql security definer set search_path = public
as $$
  delete from public.trash where deleted_by = auth.uid() and (b is null or batch = b);
$$;
revoke execute on function public.trash_purge(bigint) from public, anon;
grant execute on function public.trash_purge(bigint) to authenticated;
