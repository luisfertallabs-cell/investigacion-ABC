-- Banco de ideas entre residentes: ideas, casos interesantes y preguntas clínicas con tema y tipo,
-- coautores que se suman y orden de autoría definido desde el inicio.
-- Requiere las migraciones 7 (ideas), 10 (avisos) y 11 (papelera). Se puede correr más de una vez.

do $$
begin
  if to_regclass('public.ideas') is null or to_regclass('public.notifications') is null or to_regclass('public.trash') is null then
    raise exception 'Primero aplica las migraciones 20261213000001, 20261218000001 y 20261219000001';
  end if;
end $$;

alter table public.ideas add column if not exists kind text not null default 'idea';
alter table public.ideas add column if not exists topic text;
alter table public.ideas add column if not exists study_kind text;
alter table public.ideas drop constraint if exists ideas_kind_check;
alter table public.ideas add constraint ideas_kind_check check (kind in ('idea', 'caso', 'pregunta'));
alter table public.ideas drop constraint if exists ideas_topic_check;
alter table public.ideas add constraint ideas_topic_check check (topic is null or topic in
  ('colorrectal', 'hpb', 'vascular', 'trauma', 'pared', 'bariatrica', 'endocrina', 'mama', 'esofago', 'oncologia', 'urgencias', 'educacion', 'otro'));
alter table public.ideas drop constraint if exists ideas_study_kind_check;
alter table public.ideas add constraint ideas_study_kind_check check (study_kind is null or study_kind in
  ('caso_clinico', 'serie_casos', 'retrospectivo', 'prospectivo', 'revision', 'otro'));
create index if not exists ideas_shared_idx on public.ideas (shared, created_at desc);

-- Autores de la idea ----------------------------------------------------------------------------

create table if not exists public.idea_members (
  idea_id      uuid not null references public.ideas(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  status       text not null default 'solicitado' check (status in ('solicitado', 'aceptado')),
  author_order smallint check (author_order between 1 and 30),
  role         text check (char_length(role) <= 80),
  note         text not null default '' check (char_length(note) <= 300),
  created_at   timestamptz not null default now(),
  primary key (idea_id, user_id)
);
create unique index if not exists idea_members_order_idx on public.idea_members (idea_id, author_order) where author_order is not null;
create index if not exists idea_members_user_idx on public.idea_members (user_id);

create or replace function public.idea_owner(i uuid)
returns uuid
language sql stable security definer set search_path = public
as $$ select user_id from public.ideas where id = i; $$;

create or replace function public.is_idea_member(i uuid)
returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.idea_members where idea_id = i and user_id = auth.uid() and status = 'aceptado'); $$;

create or replace function public.idea_is_shared(i uuid)
returns boolean
language sql stable security definer set search_path = public
as $$ select coalesce((select shared from public.ideas where id = i), false); $$;

grant execute on function public.idea_owner(uuid) to authenticated;
grant execute on function public.is_idea_member(uuid) to authenticated;
grant execute on function public.idea_is_shared(uuid) to authenticated;

-- Las ideas que se compartieron siguen visibles para sus coautores aunque se dejen de compartir.
drop policy if exists ideas_read on public.ideas;
create policy ideas_read on public.ideas for select to authenticated
  using (user_id = auth.uid() or shared or public.is_coordinator() or public.is_idea_member(id));

alter table public.idea_members enable row level security;
drop policy if exists idea_members_read on public.idea_members;
create policy idea_members_read on public.idea_members for select to authenticated
  using (
    user_id = auth.uid() or public.idea_owner(idea_id) = auth.uid()
    or (status = 'aceptado' and (public.idea_is_shared(idea_id) or public.is_idea_member(idea_id) or public.is_coordinator()))
  );
drop policy if exists idea_members_insert on public.idea_members;
create policy idea_members_insert on public.idea_members for insert to authenticated
  with check (user_id = auth.uid() and public.idea_is_shared(idea_id));
drop policy if exists idea_members_update on public.idea_members;
create policy idea_members_update on public.idea_members for update to authenticated
  using (public.idea_owner(idea_id) = auth.uid()) with check (public.idea_owner(idea_id) = auth.uid());
drop policy if exists idea_members_delete on public.idea_members;
create policy idea_members_delete on public.idea_members for delete to authenticated
  using ((user_id = auth.uid() and user_id <> public.idea_owner(idea_id)) or (public.idea_owner(idea_id) = auth.uid() and user_id <> auth.uid()));

create or replace function public.guard_idea_member()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  owner uuid := public.idea_owner(coalesce(new.idea_id, old.idea_id));
  st text;
begin
  if auth.uid() is null or current_setting('sara.restaurando', true) = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if pg_trigger_depth() > 1 then
      return new; -- quien publica, agregado por add_idea_owner
    end if;
    if new.user_id = owner then
      raise exception 'Quien publica la idea ya es autor';
    end if;
    select status into st from public.ideas where id = new.idea_id;
    if st in ('convertida', 'descartada') then
      raise exception 'Esta idea ya no recibe coautores';
    end if;
    -- Quien se suma solo pide; el orden y el rol los asigna quien publicó.
    new.status := 'solicitado';
    new.author_order := null;
    new.role := null;
    new.created_at := now();
    return new;
  end if;
  if new.idea_id is distinct from old.idea_id or new.user_id is distinct from old.user_id then
    raise exception 'Sin permiso';
  end if;
  if new.status = 'solicitado' and old.status = 'aceptado' then
    raise exception 'Cambio de estado no permitido';
  end if;
  return new;
end;
$$;
drop trigger if exists idea_members_guard on public.idea_members;
create trigger idea_members_guard before insert or update on public.idea_members
  for each row execute function public.guard_idea_member();

drop trigger if exists zz_trash on public.idea_members;
create trigger zz_trash before delete on public.idea_members
  for each row execute function public.capture_deleted('child');

-- Quien publica queda como autor desde el inicio (principal salvo que diga otra cosa).
create or replace function public.add_idea_owner()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if current_setting('sara.restaurando', true) = 'on' then
    return new;
  end if;
  insert into public.idea_members (idea_id, user_id, status, author_order, role)
  values (new.id, new.user_id, 'aceptado', 1, 'Autor principal')
  on conflict do nothing;
  return new;
end;
$$;
drop trigger if exists ideas_add_owner on public.ideas;
create trigger ideas_add_owner after insert on public.ideas
  for each row execute function public.add_idea_owner();

-- Ideas que ya existían: su titular como autor principal.
insert into public.idea_members (idea_id, user_id, status, author_order, role)
select i.id, i.user_id, 'aceptado', 1, 'Autor principal' from public.ideas i
where not exists (select 1 from public.idea_members m where m.idea_id = i.id and m.user_id = i.user_id)
  and not exists (select 1 from public.idea_members m where m.idea_id = i.id and m.author_order = 1)
on conflict do nothing;

-- Avisos: solicitud a quien publicó y respuesta a quien pidió.
create or replace function public.notify_idea_member()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  actor uuid := auth.uid();
  t text;
  owner uuid;
  link text;
begin
  if actor is null or current_setting('sara.restaurando', true) = 'on' then
    return coalesce(new, old);
  end if;
  select left(title, 120), user_id into t, owner from public.ideas where id = coalesce(new.idea_id, old.idea_id);
  if t is null then
    return coalesce(new, old); -- la idea se borró completa: sin avisos
  end if;
  link := '/proyectos?tab=ideas&idea=' || coalesce(new.idea_id, old.idea_id);
  if tg_op = 'INSERT' then
    perform public.notify(owner, actor, 'idea', null, null,
      public.person_name(actor) || ' quiere sumarse a «' || t || '»', coalesce(nullif(new.note, ''), 'Revisa la solicitud y asígnale su lugar en la autoría.'), link);
  elsif tg_op = 'UPDATE' and old.status = 'solicitado' and new.status = 'aceptado' then
    perform public.notify(new.user_id, actor, 'idea', null, null,
      'Ya eres coautor de «' || t || '»',
      case when new.author_order = 1 then 'Encabezas la autoría como autor principal.'
           when new.author_order is not null then 'Tu lugar en la autoría: ' || new.author_order || '.'
           else 'Quien publicó la idea definirá tu lugar en la autoría.' end, link);
  elsif tg_op = 'UPDATE' and new.author_order is distinct from old.author_order and new.status = 'aceptado' and new.author_order is not null then
    perform public.notify(new.user_id, actor, 'idea', null, null,
      'Cambió tu lugar en «' || t || '»', 'Ahora eres el autor ' || new.author_order || case when new.author_order = 1 then ', autor principal.' else '.' end, link);
  elsif tg_op = 'DELETE' and old.status = 'solicitado' and old.user_id <> actor then
    perform public.notify(old.user_id, actor, 'idea', null, null,
      'Tu solicitud para «' || t || '» no se aceptó por ahora', 'Hay más ideas en el banco esperando equipo.', '/proyectos?tab=ideas');
  end if;
  return coalesce(new, old);
end;
$$;
drop trigger if exists idea_members_notify on public.idea_members;
create trigger idea_members_notify after insert or update or delete on public.idea_members
  for each row execute function public.notify_idea_member();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'idea_members') then
    alter publication supabase_realtime add table public.idea_members;
  end if;
end $$;
