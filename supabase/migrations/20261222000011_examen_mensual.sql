-- Examen mensual y panel de resultados. El examen mensual usa las tablas de la migración 24
-- (kind = 'mensual', month = primer día del mes) con la misma lógica: preguntas únicas por
-- residente y calificación por acierto y velocidad. Su banco puede tomar las preguntas activas
-- de los exámenes de las clases del mes (cada clase es un objetivo, para que entren todas) o
-- generarse con la IA. Panel para admins: calificaciones por clase y por mes, tiempos promedio y
-- temas con más errores. Requiere la 24. Se puede ejecutar más de una vez.

do $$
begin
  if to_regclass('public.exams') is null then
    raise exception 'Falta la migración 24 (examen por clase): aplícala antes de esta.';
  end if;
end $$;

-- El mes siempre es el primer día; el título por omisión lo pone la app.
create or replace function public.exam_month_norm()
returns trigger
language plpgsql
as $$
begin
  if new.month is not null then new.month := date_trunc('month', new.month)::date; end if;
  return new;
end;
$$;
drop trigger if exists exams_month_norm on public.exams;
create trigger exams_month_norm before insert or update of month on public.exams
  for each row execute function public.exam_month_norm();

-- Copia al examen mensual las preguntas activas de los exámenes de las clases del mes. Cada clase
-- es un objetivo (con su título), así el reparto de 1 o 2 por objetivo cubre todas las clases.
-- No duplica preguntas ya copiadas. Devuelve cuántas agregó.
create or replace function public.monthly_bank_from_classes(e uuid)
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  x  public.exams;
  n  integer;
begin
  select * into x from public.exams where id = e;
  if not found or x.kind <> 'mensual' then raise exception 'Examen mensual no encontrado'; end if;
  if not (public.is_program_admin(x.program_id) or public.is_coordinator()) then
    raise exception 'Solo los administradores preparan el examen';
  end if;
  with cls as (
    select pc.id, pc.title, row_number() over (order by pc.class_date, pc.start_time nulls last, pc.title) - 1 as k
    from public.program_classes pc
    where pc.program_id = x.program_id and date_trunc('month', pc.class_date)::date = x.month
      and exists (select 1 from public.exams ce join public.exam_questions q on q.exam_id = ce.id and q.active where ce.class_id = pc.id)
  ), ins as (
    insert into public.exam_questions (exam_id, objective_idx, objective, kind, stem, options, answer_index, accepted, explanation, difficulty, source_class)
    select e, least(cls.k, 30), left(cls.title, 400), q.kind, q.stem, q.options, q.answer_index, q.accepted, q.explanation, q.difficulty, cls.id
    from cls join public.exams ce on ce.class_id = cls.id join public.exam_questions q on q.exam_id = ce.id and q.active
    where not exists (select 1 from public.exam_questions m where m.exam_id = e and m.stem = q.stem and m.source_class is not distinct from cls.id)
    returning 1
  )
  select count(*) into n from ins;
  return n;
end;
$$;
grant execute on function public.monthly_bank_from_classes(uuid) to authenticated;

-- Panel de un mes para admins: cada examen (de clase con fecha en el mes y el mensual) con sus
-- promedios; cada residente con su calificación por examen; y los temas con más errores.
create or replace function public.exam_dashboard(prog uuid, m date)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  mo date := date_trunc('month', m)::date;
  res jsonb;
begin
  if not (public.is_program_admin(prog) or public.is_coordinator()) then
    raise exception 'Solo los administradores ven el panel de exámenes';
  end if;
  with ex as (
    select x.*, pc.class_date, pc.presenter_id
    from public.exams x left join public.program_classes pc on pc.id = x.class_id
    where x.program_id = prog and x.status <> 'borrador'
      and ((x.kind = 'clase' and date_trunc('month', pc.class_date)::date = mo) or (x.kind = 'mensual' and x.month = mo))
  ),
  sc as (
    select ex.id as exam_id, s.* from ex cross join lateral public.exam_scores(ex.id) s
  ),
  ans as (
    select a.exam_id, r.*, q.objective, q.objective_idx, q.source_class
    from public.exam_attempts a join ex on ex.id = a.exam_id
    join public.exam_answers r on r.attempt_id = a.id and r.answered_at is not null
    left join public.exam_questions q on q.id = r.question_id
  ),
  people as (
    select pm.user_id, p.full_name, p.residency_year
    from public.program_members pm join public.profiles p on p.id = pm.user_id
    where pm.program_id = prog and pm.status = 'aceptado' and pm.role <> 'admin' and pm.graduated_at is null
    union
    select distinct sc.user_id, p.full_name, p.residency_year from sc join public.profiles p on p.id = sc.user_id
  )
  select jsonb_build_object(
    'month', mo,
    'exams', coalesce((select jsonb_agg(jsonb_build_object(
        'id', ex.id, 'kind', ex.kind, 'title', ex.title, 'status', ex.status, 'date', coalesce(ex.class_date, ex.month),
        'presenter_id', ex.presenter_id, 'mode', ex.mode,
        'finished', (select count(*) from sc where sc.exam_id = ex.id and sc.finished),
        'started', (select count(*) from sc where sc.exam_id = ex.id),
        'avg_score', (select round(avg(score), 2) from sc where sc.exam_id = ex.id and sc.finished),
        'avg_ms', (select round(avg(elapsed_ms)) from ans where ans.exam_id = ex.id),
        'pct_ok', (select round(100.0 * count(*) filter (where correct) / nullif(count(*), 0)) from ans where ans.exam_id = ex.id),
        'focus', (select coalesce(sum(a.focus_events), 0) from public.exam_attempts a where a.exam_id = ex.id))
      order by ex.kind, coalesce(ex.class_date, ex.month)) from ex), '[]'::jsonb),
    'people', coalesce((select jsonb_agg(jsonb_build_object(
        'user_id', pe.user_id, 'name', pe.full_name, 'year', pe.residency_year,
        'scores', coalesce((select jsonb_object_agg(sc.exam_id, jsonb_build_object('score', case when sc.finished then sc.score end, 'finished', sc.finished, 'ms', sc.total_ms))
          from sc where sc.user_id = pe.user_id), '{}'::jsonb),
        'avg', (select round(avg(sc.score), 2) from sc where sc.user_id = pe.user_id and sc.finished),
        'focus', (select coalesce(sum(a.focus_events), 0) from public.exam_attempts a join ex on ex.id = a.exam_id where a.user_id = pe.user_id))
      order by pe.full_name) from people pe), '[]'::jsonb),
    -- Temas con más errores: objetivo y clase de origen, con al menos 3 respuestas.
    'weak', coalesce((select jsonb_agg(w order by (w->>'pct_ok')::numeric, (w->>'n')::int desc) from (
        select jsonb_build_object('objective', ans.objective, 'exam', (select title from ex where ex.id = ans.exam_id),
          'class_title', (select title from public.program_classes where id = ans.source_class),
          'n', count(*), 'errors', count(*) filter (where not correct),
          'pct_ok', round(100.0 * count(*) filter (where correct) / count(*)), 'avg_ms', round(avg(elapsed_ms))) as w
        from ans where ans.objective is not null
        group by ans.exam_id, ans.objective, ans.source_class
        having count(*) >= 3
        order by count(*) filter (where correct)::numeric / count(*), count(*) desc
        limit 12) z), '[]'::jsonb)
  ) into res;
  return res;
end;
$$;
grant execute on function public.exam_dashboard(uuid, date) to authenticated;

-- Exámenes del programa para quien los responde: estado y su calificación.
create or replace function public.my_exams(prog uuid)
returns table (id uuid, kind text, title text, status text, class_id uuid, date date, n_questions smallint,
               started boolean, finished boolean, score numeric, presenter boolean)
language sql stable security definer set search_path = public
as $$
  select x.id, x.kind, x.title, x.status, x.class_id, coalesce(pc.class_date, x.month), x.n_questions,
    a.id is not null, a.finished_at is not null,
    case when a.finished_at is not null then (select s.score from public.exam_scores(x.id) s where s.attempt_id = a.id) end,
    coalesce(pc.presenter_id = auth.uid(), false)
  from public.exams x
  left join public.program_classes pc on pc.id = x.class_id
  left join public.exam_attempts a on a.exam_id = x.id and a.user_id = auth.uid()
  where x.program_id = prog and x.status <> 'borrador'
    and (public.is_program_member(prog) or public.is_program_admin(prog))
  order by coalesce(pc.class_date, x.month) desc, x.kind;
$$;
grant execute on function public.my_exams(uuid) to authenticated;
