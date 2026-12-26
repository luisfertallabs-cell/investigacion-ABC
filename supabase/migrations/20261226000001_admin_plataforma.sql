-- Rol de administrador de la plataforma (dueño): monitoreo de uso, costo de IA y "ver como".
-- Idempotente. Requiere la 8 (profiles, ai_usage, study_*) y la 13 (study_sessions).

-- 0. Nuevo valor del enum de rol. Las funciones comparan con role::text para poder crearse
--    en la misma transacción (Postgres no deja usar el valor nuevo del enum hasta que confirma).
alter type public.user_role add value if not exists 'admin';

-- 1. Costo real de IA: tokens y costo por llamada (los llena la Edge Function ia con service role).
alter table public.ai_usage add column if not exists model text;
alter table public.ai_usage add column if not exists input_tokens integer not null default 0;
alter table public.ai_usage add column if not exists output_tokens integer not null default 0;
alter table public.ai_usage add column if not exists cost_usd numeric(12,6) not null default 0;
create index if not exists ai_usage_created_idx on public.ai_usage (created_at);
create index if not exists ai_usage_user_created_idx on public.ai_usage (user_id, created_at);

-- 2. is_admin() y is_coordinator() que incluye al admin (hereda todo lo de coordinación).
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role::text = 'admin');
$$;
grant execute on function public.is_admin() to authenticated;

create or replace function public.is_coordinator()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role::text in ('coordinador', 'admin'));
$$;

-- 3. El trigger de profiles ya permite a coordinación cambiar roles; el admin ahora cuenta como tal.
--    (guard_profile_update usa is_coordinator(), que ya incluye admin.)

-- 4. Resumen de usuarios para el panel de administración (solo admin).
drop function if exists public.admin_users();
create function public.admin_users()
returns table (
  id uuid, full_name text, email text, role text,
  specialty_id integer, subspecialty_id integer, residency_year integer,
  last_seen timestamptz, created_at timestamptz,
  study_min_total bigint, study_min_7d bigint,
  ai_calls_total bigint, ai_calls_30d bigint,
  ai_cost_total numeric, ai_cost_30d numeric,
  cards bigint, reviews_7d bigint, last_activity timestamptz
) language sql stable security definer set search_path = public as $$
  select p.id, p.full_name, u.email, p.role::text,
         p.specialty_id, p.subspecialty_id, p.residency_year,
         p.last_seen_at, p.created_at,
         coalesce((select sum(s.minutes) from study_sessions s where s.user_id = p.id), 0),
         coalesce((select sum(s.minutes) from study_sessions s where s.user_id = p.id and s.day >= current_date - 7), 0),
         coalesce((select count(*) from ai_usage a where a.user_id = p.id), 0),
         coalesce((select count(*) from ai_usage a where a.user_id = p.id and a.created_at >= now() - interval '30 days'), 0),
         coalesce((select sum(a.cost_usd) from ai_usage a where a.user_id = p.id), 0),
         coalesce((select sum(a.cost_usd) from ai_usage a where a.user_id = p.id and a.created_at >= now() - interval '30 days'), 0),
         coalesce((select count(*) from flashcards f where f.user_id = p.id), 0),
         coalesce((select count(*) from study_reviews r where r.user_id = p.id and r.reviewed_at >= now() - interval '7 days'), 0),
         (select max(x) from (values
            ((select max(s.created_at) from study_sessions s where s.user_id = p.id)),
            ((select max(a.created_at) from ai_usage a where a.user_id = p.id)),
            (p.last_seen_at)) as t(x))
  from public.profiles p
  join auth.users u on u.id = p.id
  where public.is_admin()
  order by p.last_seen_at desc nulls last;
$$;
grant execute on function public.admin_users() to authenticated;

-- 5. Totales de la plataforma (solo admin).
create or replace function public.admin_overview()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not public.is_admin() then '{}'::jsonb else jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'active_7d', (select count(*) from public.profiles where last_seen_at >= now() - interval '7 days'),
    'study_min_total', coalesce((select sum(minutes) from study_sessions), 0),
    'study_min_7d', coalesce((select sum(minutes) from study_sessions where day >= current_date - 7), 0),
    'ai_calls_total', (select count(*) from ai_usage),
    'ai_calls_30d', (select count(*) from ai_usage where created_at >= now() - interval '30 days'),
    'ai_cost_total', coalesce((select sum(cost_usd) from ai_usage), 0),
    'ai_cost_30d', coalesce((select sum(cost_usd) from ai_usage where created_at >= now() - interval '30 days'), 0),
    'cost_by_day', coalesce((select jsonb_agg(d order by (d->>'day')) from (
        select jsonb_build_object('day', created_at::date, 'cost', round(sum(cost_usd), 4), 'calls', count(*)) as d
        from ai_usage where created_at >= now() - interval '30 days' group by created_at::date) q), '[]'::jsonb)
  ) end;
$$;
grant execute on function public.admin_overview() to authenticated;

-- 6. Detalle de un usuario, para "Ver como" (solo lectura, solo admin).
create or replace function public.admin_user_detail(uid uuid)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when not public.is_admin() then '{}'::jsonb else (
    select jsonb_build_object(
      'profile', (select jsonb_build_object(
          'id', p.id, 'full_name', p.full_name, 'email', u.email, 'role', p.role::text,
          'specialty_id', p.specialty_id, 'subspecialty_id', p.subspecialty_id,
          'residency_year', p.residency_year, 'phone', p.phone,
          'last_seen', p.last_seen_at, 'created_at', p.created_at, 'daily_goal_minutes', p.daily_goal_minutes)
        from public.profiles p join auth.users u on u.id = p.id where p.id = uid),
      'study', jsonb_build_object(
        'min_total', coalesce((select sum(minutes) from study_sessions where user_id = uid), 0),
        'min_7d', coalesce((select sum(minutes) from study_sessions where user_id = uid and day >= current_date - 7), 0),
        'min_30d', coalesce((select sum(minutes) from study_sessions where user_id = uid and day >= current_date - 30), 0),
        'by_day', coalesce((select jsonb_agg(d order by (d->>'day')) from (
            select jsonb_build_object('day', day, 'min', sum(minutes)) as d
            from study_sessions where user_id = uid and day >= current_date - 14 group by day) q), '[]'::jsonb)),
      'cards', jsonb_build_object(
        'total', (select count(*) from flashcards where user_id = uid),
        'due', (select count(*) from flashcards where user_id = uid and suspended = false and due <= current_date),
        'reviews_total', (select count(*) from study_reviews where user_id = uid),
        'reviews_7d', (select count(*) from study_reviews where user_id = uid and reviewed_at >= now() - interval '7 days')),
      'plans', coalesce((select jsonb_agg(jsonb_build_object(
          'id', pl.id, 'title', pl.title,
          'topics', (select count(*) from study_topics t where t.plan_id = pl.id and t.parent_id is null),
          'mastered', (select count(*) from study_progress g join study_topics t on t.id = g.topic_id
                       where t.plan_id = pl.id and t.parent_id is null and g.user_id = uid and g.status = 'dominado'))
          order by pl.created_at) from public.study_plans pl where pl.user_id = uid), '[]'::jsonb),
      'projects', (select count(*) from project_members where user_id = uid and status = 'aceptado'),
      'agenda_open', (select count(*) from agenda_items where user_id = uid and done_at is null),
      'ai', jsonb_build_object(
        'calls_total', (select count(*) from ai_usage where user_id = uid),
        'calls_30d', (select count(*) from ai_usage where user_id = uid and created_at >= now() - interval '30 days'),
        'cost_total', coalesce((select sum(cost_usd) from ai_usage where user_id = uid), 0),
        'cost_30d', coalesce((select sum(cost_usd) from ai_usage where user_id = uid and created_at >= now() - interval '30 days'), 0),
        'by_fn', coalesce((select jsonb_agg(d order by (d->>'calls')::int desc) from (
            select jsonb_build_object('fn', fn, 'calls', count(*), 'cost', round(sum(cost_usd), 4)) as d
            from ai_usage where user_id = uid group by fn) q), '[]'::jsonb))
    )
  ) end;
$$;
grant execute on function public.admin_user_detail(uuid) to authenticated;
