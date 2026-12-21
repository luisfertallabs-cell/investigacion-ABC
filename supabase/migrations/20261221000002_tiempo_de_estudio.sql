-- 13. Tiempo de estudio y meta diaria.
--   study_sessions: minutos estudiados por sesión (temporizador), con plan o tema opcional.
--   profiles.daily_goal_minutes: meta diaria (30 minutos por omisión).
--   La bitácora activity suma los minutos del día en una sola línea ("tiempo").
-- Requiere la 8 (estudio) y la 11 (papelera). Se puede ejecutar más de una vez.

do $$
begin
  if to_regclass('public.study_plans') is null or to_regprocedure('public.capture_deleted()') is null then
    raise exception 'Faltan migraciones previas: aplica primero la 8 (estudio) y la 11 (papelera).';
  end if;
end $$;

alter table public.profiles add column if not exists daily_goal_minutes smallint not null default 30;
alter table public.profiles drop constraint if exists profiles_daily_goal_minutes_check;
alter table public.profiles add constraint profiles_daily_goal_minutes_check check (daily_goal_minutes between 5 and 600);

create table if not exists public.study_sessions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  plan_id    uuid references public.study_plans(id) on delete set null,
  topic_id   uuid references public.study_topics(id) on delete set null,
  kind       text not null default 'estudio' check (kind in ('estudio', 'repaso', 'investigacion')),
  day        date not null default ((now() at time zone 'America/Mexico_City')::date),
  started_at timestamptz not null default now(),
  minutes    integer not null check (minutes between 1 and 720),
  note       text not null default '' check (char_length(note) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists study_sessions_user_idx on public.study_sessions (user_id, day desc);

drop trigger if exists study_sessions_owner on public.study_sessions;
create trigger study_sessions_owner before insert or update on public.study_sessions
  for each row execute function public.own_row();

alter table public.study_sessions enable row level security;
drop policy if exists study_sessions_read on public.study_sessions;
create policy study_sessions_read on public.study_sessions for select to authenticated
  using (user_id = auth.uid() or public.manages_user(user_id));
drop policy if exists study_sessions_insert on public.study_sessions;
create policy study_sessions_insert on public.study_sessions for insert to authenticated
  with check (user_id = auth.uid() and (plan_id is null or public.can_read_plan(plan_id)));
drop policy if exists study_sessions_delete on public.study_sessions;
create policy study_sessions_delete on public.study_sessions for delete to authenticated
  using (user_id = auth.uid());

drop trigger if exists zz_trash on public.study_sessions;
create trigger zz_trash before delete on public.study_sessions
  for each row execute function public.capture_deleted();

-- Bitácora: una línea por día con el total de minutos (n = minutos).
alter table public.activity drop constraint if exists activity_kind_check;
alter table public.activity add constraint activity_kind_check
  check (kind in ('tarea', 'registro', 'envio', 'estudio', 'evaluacion', 'mensaje', 'tiempo'));

create or replace function public.log_study_time()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  last_id bigint;
begin
  if current_setting('sara.restaurando', true) = 'on' then return new; end if;
  select id into last_id from public.activity
    where user_id = new.user_id and kind = 'tiempo' and created_at >= date_trunc('day', now()) order by id desc limit 1;
  if last_id is null then
    insert into public.activity (user_id, kind, detail, n) values (new.user_id, 'tiempo', 'Tiempo de estudio', new.minutes);
  else
    update public.activity set n = n + new.minutes where id = last_id;
  end if;
  return new;
end;
$$;
revoke execute on function public.log_study_time() from public, anon, authenticated;
drop trigger if exists study_sessions_activity on public.study_sessions;
create trigger study_sessions_activity after insert on public.study_sessions
  for each row execute function public.log_study_time();
