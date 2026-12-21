-- SARA: programas con administración autorizada por código, lista pública de administradores,
-- disponibilidad (rotaciones y vacaciones), calendario de clases repartido entre residentes
-- y cambio de año de residencia cada marzo.
--
-- Requiere la migración 20261218000001 (avisos y coordinación de programas) y la 20261219000001
-- (papelera). Se puede ejecutar más de una vez.

do $$
begin
  if to_regclass('public.notifications') is null or to_regclass('public.trash') is null then
    raise exception 'Aplica antes las migraciones 20261218000001 y 20261219000001';
  end if;
end $$;

-- Programa: duración en años (para egresar) ----------------------------------------------

alter table public.programs add column if not exists duration_years smallint not null default 4;
alter table public.programs drop constraint if exists programs_duration_check;
alter table public.programs add constraint programs_duration_check check (duration_years between 1 and 8);

-- Integrante: si quiere dar clases (R3 y R4) y fecha de egreso.
alter table public.program_members add column if not exists wants_classes boolean;
alter table public.program_members add column if not exists graduated_at timestamptz;

-- Año en que ya se hizo el cambio de marzo (para no subir dos veces).
alter table public.profiles add column if not exists rolled_year smallint;

-- Solicitudes de administración ----------------------------------------------------------
-- La Edge Function "codigo" genera un código de 6 dígitos, guarda solo su huella
-- sha256(código || id) y lo manda por correo al dueño de la plataforma, que lo entrega
-- a la persona si la autoriza. La huella nunca es visible desde el cliente.

create table if not exists public.admin_requests (
  id          uuid primary key default gen_random_uuid(),
  program_id  uuid not null references public.programs(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade,
  code_hash   text not null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '72 hours',
  attempts    smallint not null default 0,
  status      text not null default 'pendiente' check (status in ('pendiente', 'aprobada', 'vencida'))
);
create index if not exists admin_requests_user_idx on public.admin_requests (user_id, program_id, created_at desc);

alter table public.admin_requests enable row level security;
revoke all on public.admin_requests from anon, authenticated;
grant select (id, program_id, user_id, created_at, expires_at, attempts, status) on public.admin_requests to authenticated;
drop policy if exists admin_requests_read on public.admin_requests;
create policy admin_requests_read on public.admin_requests for select to authenticated
  using (user_id = auth.uid());

-- Canjea el código: 5 intentos por solicitud, vence a las 72 horas.
-- Devuelve ok, incorrecto, vencido, bloqueado o sin_solicitud. Nunca lanza error
-- al fallar para que el intento quede contado.
create or replace function public.redeem_admin_code(p_program uuid, p_code text)
returns text
language plpgsql security definer set search_path = public
as $$
declare
  r public.admin_requests;
  uid uuid := auth.uid();
begin
  if uid is null then return 'sin_solicitud'; end if;
  if not exists (select 1 from public.program_members where program_id = p_program and user_id = uid and status = 'aceptado') then
    return 'sin_solicitud';
  end if;
  select * into r from public.admin_requests
  where program_id = p_program and user_id = uid and status = 'pendiente'
  order by created_at desc limit 1 for update;
  if not found then return 'sin_solicitud'; end if;
  if r.expires_at < now() then
    update public.admin_requests set status = 'vencida' where id = r.id;
    return 'vencido';
  end if;
  if r.attempts >= 5 then
    update public.admin_requests set status = 'vencida' where id = r.id;
    return 'bloqueado';
  end if;
  update public.admin_requests set attempts = attempts + 1 where id = r.id;
  if encode(sha256(convert_to(regexp_replace(coalesce(p_code, ''), '\D', '', 'g') || r.id::text, 'utf8')), 'hex') <> r.code_hash then
    if r.attempts + 1 >= 5 then
      update public.admin_requests set status = 'vencida' where id = r.id;
      return 'bloqueado';
    end if;
    return 'incorrecto';
  end if;
  update public.admin_requests set status = 'aprobada' where id = r.id;
  perform set_config('sara.autoriza_admin', 'on', true);
  update public.program_members set role = 'admin' where program_id = p_program and user_id = uid;
  perform set_config('sara.autoriza_admin', 'off', true);
  return 'ok';
end;
$$;
revoke execute on function public.redeem_admin_code(uuid, text) from public, anon;
grant execute on function public.redeem_admin_code(uuid, text) to authenticated;

-- Lista pública de administradores de todos los programas.
create or replace function public.program_admins()
returns table (program_id uuid, user_id uuid, full_name text, designated_at timestamptz)
language sql stable security definer set search_path = public
as $$
  select m.program_id, m.user_id, p.full_name, m.designated_at
  from public.program_members m join public.profiles p on p.id = m.user_id
  where m.role = 'admin' and m.status = 'aceptado'
  order by m.program_id, coalesce(m.designated_at, m.joined_at);
$$;
revoke execute on function public.program_admins() from public, anon;
grant execute on function public.program_admins() to authenticated;

-- Quien crea un programa entra como integrante (salvo coordinación): para administrar
-- necesita el código autorizado.
create or replace function public.after_program_insert()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null then
    insert into public.program_members (program_id, user_id, role, status)
    values (new.id, auth.uid(), case when public.is_coordinator() then 'admin' else 'integrante' end, 'aceptado')
    on conflict do nothing;
  end if;
  return new;
end;
$$;

-- Reglas de integrantes:
--   llegar a admin solo con código (redeem_admin_code), coordinación o SQL Editor;
--   un admin acepta, quita y retira administración, pero no nombra admins;
--   cada quien cambia solo si quiere dar clases.
create or replace function public.guard_program_member()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  is_open boolean;
  authorized boolean := auth.uid() is null or current_setting('sara.autoriza_admin', true) = 'on' or public.is_coordinator();
begin
  if tg_op = 'UPDATE' and (new.user_id is distinct from old.user_id or new.program_id is distinct from old.program_id) then
    raise exception 'Sin permiso';
  end if;

  if authorized then
    if tg_op = 'UPDATE' and new.role is distinct from old.role then
      new.designated_at := case when new.role = 'admin' then now() else null end;
      new.designated_by := case when new.role = 'admin' then auth.uid() else null end;
    end if;
    return new;
  end if;

  if tg_op = 'INSERT' then
    if public.is_program_admin(new.program_id)
       or exists (select 1 from public.programs where id = new.program_id and created_by = auth.uid() and new.user_id = auth.uid()) then
      new.role := 'integrante';
      new.designated_at := null;
      new.designated_by := null;
      return new;
    end if;
    select open into is_open from public.programs where id = new.program_id;
    new.user_id := auth.uid();
    new.role := 'integrante';
    new.status := case when coalesce(is_open, false) then 'aceptado' else 'solicitado' end;
    new.joined_at := now();
    new.designated_at := null;
    new.designated_by := null;
    new.graduated_at := null;
    return new;
  end if;

  -- UPDATE sin autorización especial.
  if new.role = 'admin' and old.role is distinct from 'admin' then
    raise exception 'Para administrar un programa se necesita un código autorizado';
  end if;
  if public.is_program_admin(new.program_id) then
    if new.role is distinct from old.role then
      new.designated_at := null;
      new.designated_by := null;
    end if;
    return new;
  end if;
  if old.user_id = auth.uid() then
    -- El propio integrante: solo si quiere dar clases, o dejar de administrar.
    if new.status is distinct from old.status or new.graduated_at is distinct from old.graduated_at
       or new.joined_at is distinct from old.joined_at then
      raise exception 'Solo quien administra el programa cambia solicitudes';
    end if;
    if new.role is distinct from old.role then
      new.designated_at := null;
      new.designated_by := null;
    else
      new.designated_at := old.designated_at;
      new.designated_by := old.designated_by;
    end if;
    return new;
  end if;
  raise exception 'Solo quien administra el programa cambia roles o solicitudes';
end;
$$;

-- Aviso al autorizar: nadie se autodesigna ya; se lee "X ahora administra".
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
        perform public.notify(r.user_id, new.user_id, 'coordinacion', null, new.program_id,
          public.person_name(new.user_id) || ' ahora administra ' || pname,
          'Autorizado con código; puede ver la actividad de los integrantes', link);
      end loop;
      perform public.notify(new.user_id, null, 'coordinacion', null, new.program_id,
        'Ya administras ' || pname, 'Todos los integrantes recibieron el aviso', link);
    elsif new.status = 'aceptado' and old.status = 'solicitado' then
      perform public.notify(new.user_id, auth.uid(), 'programa', null, new.program_id, 'Ya estás dado de alta en ' || pname, '', link);
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

-- Inscripción desde el registro: options.data.program_id y options.data.wants_classes.
create or replace function public.join_program_on_signup()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  pid text;
  wc text;
  is_open boolean;
begin
  select raw_user_meta_data->>'program_id', raw_user_meta_data->>'wants_classes' into pid, wc from auth.users where id = new.id;
  if pid ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select open into is_open from public.programs where id = pid::uuid;
    if found then
      insert into public.program_members (program_id, user_id, role, status, wants_classes)
      values (pid::uuid, new.id, 'integrante', case when is_open then 'aceptado' else 'solicitado' end,
              case wc when 'true' then true when 'false' then false else null end)
      on conflict do nothing;
    end if;
  end if;
  return new;
end;
$$;

-- Disponibilidad: rotaciones, vacaciones y otros periodos fuera del servicio ---------------

create table if not exists public.program_availability (
  id          uuid primary key default gen_random_uuid(),
  program_id  uuid not null references public.programs(id) on delete cascade,
  user_id     uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  kind        text not null default 'rotacion' check (kind in ('rotacion', 'vacaciones', 'disponible', 'otro')),
  start_date  date not null,
  end_date    date not null,
  place       text not null default '' check (char_length(place) <= 200),
  notes       text not null default '' check (char_length(notes) <= 1000),
  created_at  timestamptz not null default now(),
  check (end_date >= start_date)
);
create index if not exists program_availability_idx on public.program_availability (program_id, start_date);

-- El integrante registra lo suyo; el admin puede registrar por otros.
create or replace function public.guard_availability()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'INSERT' then
    if new.user_id is null or not public.is_program_admin(new.program_id) then new.user_id := auth.uid(); end if;
  elsif new.user_id is distinct from old.user_id or new.program_id is distinct from old.program_id then
    raise exception 'No se puede cambiar el titular';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_availability() from public, anon, authenticated;
drop trigger if exists program_availability_guard on public.program_availability;
create trigger program_availability_guard before insert or update on public.program_availability
  for each row execute function public.guard_availability();

alter table public.program_availability enable row level security;
drop policy if exists availability_read on public.program_availability;
create policy availability_read on public.program_availability for select to authenticated
  using (user_id = auth.uid() or public.is_program_admin(program_id));
drop policy if exists availability_insert on public.program_availability;
create policy availability_insert on public.program_availability for insert to authenticated
  with check (
    (user_id = auth.uid() and public.is_program_member(program_id))
    or public.is_program_admin(program_id));
drop policy if exists availability_update on public.program_availability;
create policy availability_update on public.program_availability for update to authenticated
  using (user_id = auth.uid() or public.is_program_admin(program_id))
  with check (user_id = auth.uid() or public.is_program_admin(program_id));
drop policy if exists availability_delete on public.program_availability;
create policy availability_delete on public.program_availability for delete to authenticated
  using (user_id = auth.uid() or public.is_program_admin(program_id));

-- Calendario de clases --------------------------------------------------------------------
-- El admin sube el calendario con los médicos; SARA propone quién presenta (R1 y R2 por igual,
-- R3 y R4 si quieren) y al guardar a quien presenta le aparece la clase en su agenda.

create table if not exists public.program_classes (
  id            uuid primary key default gen_random_uuid(),
  program_id    uuid not null references public.programs(id) on delete cascade,
  class_date    date not null,
  start_time    time,
  end_time      time,
  title         text not null check (char_length(title) between 1 and 300),
  doctor        text not null default '' check (char_length(doctor) <= 200),
  place         text not null default '' check (char_length(place) <= 200),
  presenter_id  uuid references public.profiles(id) on delete set null,
  created_by    uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now()
);
create index if not exists program_classes_idx on public.program_classes (program_id, class_date);

alter table public.agenda_items add column if not exists program_class_id uuid references public.program_classes(id) on delete cascade;
create index if not exists agenda_items_class_idx on public.agenda_items (program_class_id);

create or replace function public.guard_program_class()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' then new.created_by := auth.uid();
    else
      new.created_by := old.created_by;
      if new.program_id is distinct from old.program_id then raise exception 'No se puede cambiar el programa'; end if;
    end if;
  end if;
  if new.presenter_id is not null and not exists (
    select 1 from public.program_members where program_id = new.program_id and user_id = new.presenter_id and status = 'aceptado') then
    raise exception 'Quien presenta debe ser integrante del programa';
  end if;
  return new;
end;
$$;
revoke execute on function public.guard_program_class() from public, anon, authenticated;
drop trigger if exists program_classes_guard on public.program_classes;
create trigger program_classes_guard before insert or update on public.program_classes
  for each row execute function public.guard_program_class();

-- Mantiene el pendiente de agenda de quien presenta.
create or replace function public.sync_class_agenda()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  pname text;
  body text;
begin
  if current_setting('sara.restaurando', true) = 'on' then return new; end if;
  if tg_op = 'UPDATE' and new.presenter_id is distinct from old.presenter_id then
    delete from public.agenda_items where program_class_id = new.id and done_at is null;
  end if;
  if new.presenter_id is null then return new; end if;
  body := concat_ws('. ',
    nullif(case when new.doctor <> '' then 'Con ' || new.doctor end, ''),
    nullif(new.place, ''),
    case when new.end_time is not null then 'Hasta ' || to_char(new.end_time, 'HH24:MI') end);
  if exists (select 1 from public.agenda_items where program_class_id = new.id and user_id = new.presenter_id) then
    update public.agenda_items
    set title = left('Presentar clase: ' || new.title, 300), notes = left(coalesce(body, ''), 4000),
        due_date = new.class_date, due_time = new.start_time
    where program_class_id = new.id and user_id = new.presenter_id;
  else
    insert into public.agenda_items (user_id, category, title, notes, due_date, due_time, program_class_id, assigned_by)
    values (new.presenter_id, 'clase', left('Presentar clase: ' || new.title, 300), left(coalesce(body, ''), 4000),
            new.class_date, new.start_time, new.id, case when auth.uid() = new.presenter_id then null else auth.uid() end);
    select name into pname from public.programs where id = new.program_id;
    perform public.notify(new.presenter_id, auth.uid(), 'programa', null, new.program_id,
      'Te toca presentar ' || new.title, to_char(new.class_date, 'DD/MM/YYYY') || ', ' || coalesce(pname, ''),
      '/agenda');
  end if;
  return new;
end;
$$;
revoke execute on function public.sync_class_agenda() from public, anon, authenticated;
drop trigger if exists program_classes_agenda on public.program_classes;
create trigger program_classes_agenda after insert or update on public.program_classes
  for each row execute function public.sync_class_agenda();

alter table public.program_classes enable row level security;
drop policy if exists program_classes_read on public.program_classes;
create policy program_classes_read on public.program_classes for select to authenticated
  using (public.is_program_member(program_id) or public.is_program_admin(program_id));
drop policy if exists program_classes_write on public.program_classes;
create policy program_classes_write on public.program_classes for all to authenticated
  using (public.is_program_admin(program_id)) with check (public.is_program_admin(program_id));

-- Papelera.
drop trigger if exists zz_trash on public.program_availability;
create trigger zz_trash before delete on public.program_availability
  for each row execute function public.capture_deleted();
drop trigger if exists zz_trash on public.program_classes;
create trigger zz_trash before delete on public.program_classes
  for each row execute function public.capture_deleted();

-- Cambio de año cada marzo ------------------------------------------------------------------
-- Sube un año a cada residente inscrito en un programa; quien ya cursó los años del programa
-- egresa (graduated_at). Una sola vez por año, aunque se ejecute varias veces.

create or replace function public.march_rollover(force boolean default false)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  y smallint := extract(year from (now() at time zone 'America/Mexico_City'))::smallint;
  m int := extract(month from (now() at time zone 'America/Mexico_City'))::int;
  r record;
  n integer := 0;
begin
  if auth.uid() is not null and not public.is_coordinator() then
    raise exception 'Solo coordinación';
  end if;
  if m < 3 and not force then return 0; end if;
  for r in
    select p.id, p.residency_year,
           max(pr.duration_years) as dur
    from public.profiles p
    join public.program_members pm on pm.user_id = p.id and pm.status = 'aceptado' and pm.graduated_at is null
    join public.programs pr on pr.id = pm.program_id
    where p.residency_year is not null and coalesce(p.rolled_year, 0) < y
    group by p.id, p.residency_year
  loop
    if r.residency_year >= r.dur then
      update public.program_members pm set graduated_at = now()
      from public.programs pr
      where pm.user_id = r.id and pm.program_id = pr.id and pm.graduated_at is null and r.residency_year >= pr.duration_years;
    else
      update public.profiles set residency_year = least(residency_year + 1, 8) where id = r.id;
    end if;
    update public.profiles set rolled_year = y where id = r.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function public.march_rollover(boolean) from public, anon;
grant execute on function public.march_rollover(boolean) to authenticated;

-- Programa automático el 1 de marzo a las 06:00 UTC si pg_cron está disponible.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      perform cron.unschedule(jobid) from cron.job where jobname = 'sara_cambio_de_anio';
      perform cron.schedule('sara_cambio_de_anio', '0 6 1 3 *', 'select public.march_rollover()');
    exception when others then
      raise notice 'No se pudo programar el cambio de año con pg_cron: %', sqlerrm;
    end;
  end if;
end $$;
