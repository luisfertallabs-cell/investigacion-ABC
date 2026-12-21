-- Compartir planes de estudio: cualquier persona envía su plan a otra o le pide uno.
-- Quien recibe acepta o rechaza. Al aceptar se crea una copia completa e independiente
-- (temas, subtemas, orden, guías y referencias de cada tema) a nombre de quien la recibe,
-- con las fechas recorridas para que empiece el día en que se acepta, conservando los
-- intervalos entre meses. Los cambios en una copia no afectan a la otra.
-- Requiere la 8, la 10 y la 11. Se puede ejecutar más de una vez.

do $$
begin
  if to_regclass('public.study_plans') is null or to_regprocedure('public.capture_deleted()') is null
     or to_regprocedure('public.notify(uuid,uuid,text,uuid,uuid,text,text,text,text)') is null then
    raise exception 'Faltan migraciones anteriores: aplica la 8, la 10 y la 11 antes de esta.';
  end if;
end $$;

-- De dónde viene una copia (solo informativo).
alter table public.study_plans add column if not exists copied_from uuid references public.study_plans(id) on delete set null;
alter table public.study_plans add column if not exists copied_at timestamptz;

-- Envíos y solicitudes -----------------------------------------------------------------
create table if not exists public.plan_shares (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null check (kind in ('envio', 'solicitud')),
  plan_id      uuid references public.study_plans(id) on delete cascade,
  from_user    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  to_user      uuid not null references public.profiles(id) on delete cascade,
  message      text not null default '' check (char_length(message) <= 500),
  status       text not null default 'pendiente' check (status in ('pendiente', 'aceptada', 'rechazada')),
  copy_plan_id uuid references public.study_plans(id) on delete set null,
  created_at   timestamptz not null default now(),
  answered_at  timestamptz,
  check (from_user <> to_user),
  check (kind = 'solicitud' or plan_id is not null)
);
create index if not exists plan_shares_to_idx on public.plan_shares (to_user, status, created_at desc);
create index if not exists plan_shares_from_idx on public.plan_shares (from_user, created_at desc);
create unique index if not exists plan_shares_pending_uq on public.plan_shares
  (from_user, to_user, kind, coalesce(plan_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status = 'pendiente';

create or replace function public.guard_plan_share()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'INSERT' then
    new.from_user := auth.uid();
    new.status := 'pendiente';
    new.copy_plan_id := null;
    new.answered_at := null;
    new.created_at := now();
    if new.kind = 'solicitud' then new.plan_id := null; end if;
    if (select count(*) from public.plan_shares where from_user = auth.uid() and created_at > now() - interval '1 day') >= 30 then
      raise exception 'Llegaste al límite de 30 envíos o solicitudes por día';
    end if;
    return new;
  end if;
  -- Desde el cliente no se cambia nada: responder es con answer_plan_share. Se permite que
  -- la copia borrada deje copy_plan_id en nulo (on delete set null).
  if current_setting('sara.responde_plan', true) = 'on' then return new; end if;
  if new.copy_plan_id is null and old.copy_plan_id is not null
     and (to_jsonb(new) - 'copy_plan_id') = (to_jsonb(old) - 'copy_plan_id') then
    return new;
  end if;
  raise exception 'Para responder usa Aceptar o Rechazar';
end;
$$;
drop trigger if exists plan_shares_guard on public.plan_shares;
create trigger plan_shares_guard before insert or update on public.plan_shares
  for each row execute function public.guard_plan_share();

alter table public.plan_shares enable row level security;
drop policy if exists plan_shares_read on public.plan_shares;
create policy plan_shares_read on public.plan_shares for select to authenticated
  using (from_user = auth.uid() or to_user = auth.uid());
drop policy if exists plan_shares_insert on public.plan_shares;
create policy plan_shares_insert on public.plan_shares for insert to authenticated
  with check (
    from_user = auth.uid() and to_user <> auth.uid()
    and ((kind = 'envio' and plan_id is not null and public.can_edit_plan(plan_id))
      or (kind = 'solicitud' and plan_id is null))
  );
drop policy if exists plan_shares_delete on public.plan_shares;
create policy plan_shares_delete on public.plan_shares for delete to authenticated
  using (from_user = auth.uid() or to_user = auth.uid());

-- Retirar una solicitud o limpiar el historial no va a la papelera; solo viaja en cascada con su plan.
drop trigger if exists zz_trash on public.plan_shares;
create trigger zz_trash before delete on public.plan_shares
  for each row execute function public.capture_deleted('child');

-- Aviso a quien recibe.
create or replace function public.notify_plan_share()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  who text := coalesce((select full_name from public.profiles where id = new.from_user), 'Alguien');
  pt  text;
begin
  if new.kind = 'envio' then
    select title into pt from public.study_plans where id = new.plan_id;
    perform public.notify(new.to_user, new.from_user, 'plan', null, null,
      who || ' te envió su plan de estudio', coalesce(pt, '') || case when new.message <> '' then '. ' || new.message else '' end, '/estudio');
  else
    perform public.notify(new.to_user, new.from_user, 'plan', null, null,
      who || ' te pide un plan de estudio', new.message, '/estudio');
  end if;
  return new;
end;
$$;
drop trigger if exists plan_shares_notify on public.plan_shares;
create trigger plan_shares_notify after insert on public.plan_shares
  for each row execute function public.notify_plan_share();

-- Copia completa ----------------------------------------------------------------------
-- Interna: no la ejecutan los usuarios. Corre sin usuario en la sesión para que la copia
-- quede a nombre de quien la recibe (los triggers de titular respetan el valor dado).
create or replace function public.copy_study_plan(src uuid, owner uuid)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  p       public.study_plans;
  base    date;
  shift   int;
  nid     uuid := gen_random_uuid();
  m       jsonb;
  claims  text := current_setting('request.jwt.claims', true);
  sub     text := current_setting('request.jwt.claim.sub', true);
begin
  select * into p from public.study_plans where id = src;
  if not found then raise exception 'El plan ya no existe'; end if;

  base := coalesce(p.start_date, (select min(month) from public.study_topics where plan_id = src));
  shift := case when base is null then 0
    else (extract(year from current_date)::int * 12 + extract(month from current_date)::int)
       - (extract(year from base)::int * 12 + extract(month from base)::int) end;

  select coalesce(jsonb_object_agg(id::text, gen_random_uuid()), '{}'::jsonb) into m
  from public.study_topics where plan_id = src;

  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  insert into public.study_plans (id, user_id, program_id, title, description, start_date, end_date, source_text, copied_from, copied_at)
  values (nid, owner, null, p.title, p.description,
    case when base is null then null else current_date end,
    case when base is null or p.end_date is null then null
         else current_date + (p.end_date - coalesce(p.start_date, base)) end,
    p.source_text, src, now());

  insert into public.study_topics (id, plan_id, parent_id, month, title, summary, guide, position)
  select (m ->> t.id::text)::uuid, nid,
    case when t.parent_id is null then null else (m ->> t.parent_id::text)::uuid end,
    case when t.month is null then null else (date_trunc('month', t.month) + make_interval(months => shift))::date end,
    t.title, t.summary, t.guide, t.position
  from public.study_topics t where t.plan_id = src;

  insert into public.refs (user_id, topic_id, kind, title, authors, editors, container, container_abbr, year, volume,
    issue, pages, doi, pmid, url, publisher, place, edition, accessed, abstract, notes, tags, position)
  select owner, (m ->> r.topic_id::text)::uuid, r.kind, r.title, r.authors, r.editors, r.container, r.container_abbr, r.year, r.volume,
    r.issue, r.pages, r.doi, r.pmid, r.url, r.publisher, r.place, r.edition, r.accessed, r.abstract, r.notes, r.tags, r.position
  from public.refs r where r.topic_id is not null and m ? r.topic_id::text;

  perform set_config('request.jwt.claims', coalesce(claims, ''), true);
  perform set_config('request.jwt.claim.sub', coalesce(sub, ''), true);
  return nid;
end;
$$;
revoke all on function public.copy_study_plan(uuid, uuid) from public, anon, authenticated;

-- Responder: quien recibe acepta o rechaza. En una solicitud, quien la recibe elige cuál de
-- sus planes comparte y la copia se crea para quien la pidió.
create or replace function public.answer_plan_share(s uuid, accept boolean, p_plan uuid default null)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  r     public.plan_shares;
  me    uuid := auth.uid();
  src   uuid;
  owner uuid;
  cp    uuid;
  who   text;
  pt    text;
begin
  if me is null then raise exception 'Inicia sesión'; end if;
  select * into r from public.plan_shares where id = s for update;
  if not found or r.to_user <> me then raise exception 'Solicitud no encontrada'; end if;
  if r.status <> 'pendiente' then raise exception 'Esta solicitud ya se respondió'; end if;

  perform set_config('sara.responde_plan', 'on', true);
  if not accept then
    update public.plan_shares set status = 'rechazada', answered_at = now() where id = s;
    perform set_config('sara.responde_plan', 'off', true);
    return null;
  end if;

  if r.kind = 'envio' then
    src := r.plan_id; owner := me;
    if src is null then raise exception 'El plan ya no existe'; end if;
  else
    if p_plan is null then raise exception 'Elige qué plan compartir'; end if;
    if not public.can_edit_plan(p_plan) then raise exception 'Solo puedes compartir un plan tuyo'; end if;
    src := p_plan; owner := r.from_user;
  end if;

  cp := public.copy_study_plan(src, owner);
  update public.plan_shares set status = 'aceptada', answered_at = now(), copy_plan_id = cp, plan_id = src where id = s;
  perform set_config('sara.responde_plan', 'off', true);

  who := coalesce((select full_name from public.profiles where id = me), 'Alguien');
  select title into pt from public.study_plans where id = src;
  if r.kind = 'envio' then
    perform public.notify(r.from_user, me, 'plan', null, null, who || ' aceptó tu plan de estudio', coalesce(pt, ''), '/estudio');
  else
    perform public.notify(r.from_user, me, 'plan', null, null, who || ' te compartió su plan de estudio', coalesce(pt, ''), '/estudio/plan/' || cp);
  end if;
  return cp;
end;
$$;
grant execute on function public.answer_plan_share(uuid, boolean, uuid) to authenticated;

-- Vista previa para quien recibe un plan (aún no puede leerlo).
create or replace function public.plan_share_preview(s uuid)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'title', p.title,
    'description', p.description,
    'start_date', p.start_date,
    'end_date', p.end_date,
    'topics', (select count(*) from public.study_topics where plan_id = p.id and parent_id is null),
    'subtopics', (select count(*) from public.study_topics where plan_id = p.id and parent_id is not null),
    'months', (select count(distinct month) from public.study_topics where plan_id = p.id and month is not null),
    'sample', coalesce((select jsonb_agg(x.title) from (
       select title from public.study_topics where plan_id = p.id and parent_id is null
       order by month nulls last, position limit 8) x), '[]'::jsonb)
  )
  from public.plan_shares r join public.study_plans p on p.id = r.plan_id
  where r.id = s and (r.to_user = auth.uid() or r.from_user = auth.uid());
$$;
grant execute on function public.plan_share_preview(uuid) to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'plan_shares')
     and exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.plan_shares;
  end if;
end $$;
