-- Examen por clase. Por cada clase, la IA genera un banco de 30 a 40 preguntas agrupadas por
-- objetivo; el admin lo revisa y abre el examen. Cada residente recibe 10 preguntas distintas
-- (1 o 2 por objetivo, la misma mezcla de dificultad para todos, opciones en orden aleatorio),
-- una a la vez y sin regresar; el tiempo de cada respuesta lo mide el servidor. Calificación:
-- incorrecta 0; correcta 0.85 más un bono de hasta 0.15 (completo a 20 s o menos, lineal hasta
-- 0 a los 60 s; umbrales configurables). Modo competencia opcional (apagado): todo correcto va
-- de 8.5 a 10 según el lugar por tiempo dentro del grupo. Cambios de pestaña o de foco se
-- registran solo para los admins. El examen mensual (fase 5) usa las mismas tablas.
-- Requiere la 14 y la 22. Se puede ejecutar más de una vez.

do $$
begin
  if to_regclass('public.class_videos') is null then
    raise exception 'Falta la migración 22 (clases grabadas): aplícala antes de esta.';
  end if;
end $$;

-- Exámenes ------------------------------------------------------------------------------------
create table if not exists public.exams (
  id           uuid primary key default gen_random_uuid(),
  program_id   uuid not null references public.programs(id) on delete cascade,
  kind         text not null default 'clase' check (kind in ('clase', 'mensual')),
  class_id     uuid unique references public.program_classes(id) on delete cascade,
  month        date,
  title        text not null check (char_length(title) between 1 and 300),
  status       text not null default 'borrador' check (status in ('borrador', 'abierto', 'cerrado')),
  n_questions  smallint not null default 10 check (n_questions between 3 and 30),
  fast_s       smallint not null default 20 check (fast_s between 3 and 600),
  slow_s       smallint not null default 60 check (slow_s between 5 and 1200),
  mode         text not null default 'bono' check (mode in ('bono', 'competencia')),
  opened_at    timestamptz,
  closed_at    timestamptz,
  created_by   uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  check (slow_s > fast_s),
  check ((kind = 'clase' and class_id is not null) or (kind = 'mensual' and month is not null))
);
create unique index if not exists exams_month_uq on public.exams (program_id, month) where kind = 'mensual';

create table if not exists public.exam_questions (
  id            uuid primary key default gen_random_uuid(),
  exam_id       uuid not null references public.exams(id) on delete cascade,
  objective_idx smallint not null default 0 check (objective_idx between 0 and 30),
  objective     text not null default '' check (char_length(objective) <= 400),
  kind          text not null default 'opcion' check (kind in ('opcion', 'corta')),
  stem          text not null check (char_length(stem) between 5 and 2000),
  options       jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  answer_index  smallint,
  accepted      jsonb not null default '[]'::jsonb check (jsonb_typeof(accepted) = 'array'),
  explanation   text not null default '' check (char_length(explanation) <= 3000),
  difficulty    smallint not null default 2 check (difficulty between 1 and 3),
  source_class  uuid references public.program_classes(id) on delete set null,
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  check ((kind = 'opcion' and jsonb_array_length(options) between 2 and 6 and answer_index between 0 and jsonb_array_length(options) - 1)
      or (kind = 'corta' and jsonb_array_length(accepted) between 1 and 10))
);
create index if not exists exam_questions_idx on public.exam_questions (exam_id, objective_idx);

create table if not exists public.exam_attempts (
  id           uuid primary key default gen_random_uuid(),
  exam_id      uuid not null references public.exams(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  questions    jsonb not null check (jsonb_typeof(questions) = 'array'),
  current      smallint not null default 0,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  focus_events integer not null default 0,
  unique (exam_id, user_id)
);

create table if not exists public.exam_answers (
  attempt_id   uuid not null references public.exam_attempts(id) on delete cascade,
  idx          smallint not null,
  question_id  uuid references public.exam_questions(id) on delete set null,
  shown_at     timestamptz not null default now(),
  answered_at  timestamptz,
  elapsed_ms   integer,
  answer       text check (char_length(answer) <= 500),
  correct      boolean,
  primary key (attempt_id, idx)
);

create table if not exists public.exam_focus_log (
  id          bigserial primary key,
  attempt_id  uuid not null references public.exam_attempts(id) on delete cascade,
  idx         smallint,
  kind        text not null check (kind in ('oculta', 'visible', 'sin_foco', 'foco')),
  at          timestamptz not null default now()
);
create index if not exists exam_focus_log_idx on public.exam_focus_log (attempt_id, at);

-- Permisos de apoyo ---------------------------------------------------------------------------
create or replace function public.exam_admin(e uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (select 1 from public.exams x where x.id = e and (public.is_program_admin(x.program_id) or public.is_coordinator()));
$$;

-- Quién presenta no responde el examen de su propia clase.
create or replace function public.exam_presenter(e uuid)
returns uuid
language sql stable security definer set search_path = public
as $$
  select pc.presenter_id from public.exams x join public.program_classes pc on pc.id = x.class_id where x.id = e;
$$;

create or replace function public.guard_exam()
returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
    if new.kind = 'clase' then
      select program_id into new.program_id from public.program_classes where id = new.class_id;
    end if;
  else
    new.program_id := old.program_id; new.kind := old.kind; new.class_id := old.class_id; new.month := old.month;
    new.created_by := old.created_by; new.created_at := old.created_at;
  end if;
  if new.status = 'abierto' and (tg_op = 'INSERT' or old.status <> 'abierto') then
    if (select count(*) from public.exam_questions where exam_id = new.id and active) < new.n_questions then
      raise exception 'El banco necesita al menos % preguntas activas para abrir el examen', new.n_questions;
    end if;
    new.opened_at := coalesce(new.opened_at, now());
  end if;
  if new.status = 'cerrado' and (tg_op = 'INSERT' or old.status <> 'cerrado') then new.closed_at := now(); end if;
  if tg_op = 'UPDATE' and new.n_questions <> old.n_questions
     and exists (select 1 from public.exam_attempts where exam_id = new.id) then
    raise exception 'Ya hay residentes que empezaron: no se puede cambiar el número de preguntas';
  end if;
  return new;
end;
$$;
drop trigger if exists exams_guard on public.exams;
create trigger exams_guard before insert or update on public.exams
  for each row execute function public.guard_exam();

-- Aviso al abrir el examen.
create or replace function public.notify_exam_open()
returns trigger
language plpgsql security definer set search_path = public
as $$
declare m uuid; pres uuid;
begin
  if current_setting('sara.restaurando', true) = 'on' then return new; end if;
  if new.status = 'abierto' and (tg_op = 'INSERT' or old.status is distinct from 'abierto') then
    pres := public.exam_presenter(new.id);
    for m in select user_id from public.program_members where program_id = new.program_id and status = 'aceptado' and graduated_at is null loop
      if m is distinct from pres then
        perform public.notify(m, auth.uid(), 'examen', null, new.program_id, 'Examen disponible: ' || new.title,
          new.n_questions || ' preguntas, una a la vez', '/examen/' || new.id);
      end if;
    end loop;
  end if;
  return new;
end;
$$;
revoke execute on function public.notify_exam_open() from public, anon, authenticated;
drop trigger if exists exams_notify on public.exams;
create trigger exams_notify after insert or update of status on public.exams
  for each row execute function public.notify_exam_open();

-- RLS ------------------------------------------------------------------------------------------
alter table public.exams enable row level security;
drop policy if exists exams_read on public.exams;
create policy exams_read on public.exams for select to authenticated
  using (public.is_program_admin(program_id) or public.is_coordinator()
    or (status <> 'borrador' and public.is_program_member(program_id)));
drop policy if exists exams_write on public.exams;
create policy exams_write on public.exams for all to authenticated
  using (public.is_program_admin(program_id) or public.is_coordinator())
  with check (public.is_coordinator() or public.is_program_admin(program_id)
    or (kind = 'clase' and exists (select 1 from public.program_classes pc where pc.id = class_id and public.is_program_admin(pc.program_id))));

-- El banco (con las respuestas) solo lo ven los admins.
alter table public.exam_questions enable row level security;
drop policy if exists exam_questions_admin on public.exam_questions;
create policy exam_questions_admin on public.exam_questions for all to authenticated
  using (public.exam_admin(exam_id)) with check (public.exam_admin(exam_id));

-- Intentos y respuestas: el titular los ve al terminar; los admins siempre. Se escriben solo con
-- las funciones del examen.
alter table public.exam_attempts enable row level security;
drop policy if exists exam_attempts_read on public.exam_attempts;
create policy exam_attempts_read on public.exam_attempts for select to authenticated
  using (user_id = auth.uid() or public.exam_admin(exam_id));
alter table public.exam_answers enable row level security;
drop policy if exists exam_answers_read on public.exam_answers;
create policy exam_answers_read on public.exam_answers for select to authenticated
  using (exists (select 1 from public.exam_attempts a where a.id = attempt_id
    and ((a.user_id = auth.uid() and a.finished_at is not null) or public.exam_admin(a.exam_id))));
alter table public.exam_focus_log enable row level security;
drop policy if exists exam_focus_read on public.exam_focus_log;
create policy exam_focus_read on public.exam_focus_log for select to authenticated
  using (exists (select 1 from public.exam_attempts a where a.id = attempt_id and public.exam_admin(a.exam_id)));

-- Papelera: el examen va como cabeza; el resto en cascada.
drop trigger if exists zz_trash on public.exams;
create trigger zz_trash before delete on public.exams for each row execute function public.capture_deleted();
drop trigger if exists zz_trash on public.exam_questions;
create trigger zz_trash before delete on public.exam_questions for each row execute function public.capture_deleted('child');
drop trigger if exists zz_trash on public.exam_attempts;
create trigger zz_trash before delete on public.exam_attempts for each row execute function public.capture_deleted('child');
drop trigger if exists zz_trash on public.exam_answers;
create trigger zz_trash before delete on public.exam_answers for each row execute function public.capture_deleted('child');

-- Calificación -----------------------------------------------------------------------------
create or replace function public.exam_norm(t text)
returns text
language sql immutable
as $$
  select trim(regexp_replace(translate(lower(coalesce(t, '')), 'áéíóúüñàèìòù', 'aeiouunaeiou'), '[^a-z0-9 ]+', ' ', 'g'));
$$;

-- Puntos de una respuesta en modo bono: 0.85 más el bono por rapidez.
create or replace function public.exam_points(ok boolean, ms integer, fast_s integer, slow_s integer)
returns numeric
language sql immutable
as $$
  select case when not coalesce(ok, false) then 0::numeric
    else 0.85 + 0.15 * greatest(0, least(1, (slow_s * 1000.0 - coalesce(ms, slow_s * 1000)) / ((slow_s - fast_s) * 1000.0))) end;
$$;

-- Calificaciones del examen (interna): bono o competencia, sobre 10.
create or replace function public.exam_scores(e uuid)
returns table (attempt_id uuid, user_id uuid, correct integer, n integer, total_ms bigint, finished boolean, score numeric)
language sql stable security definer set search_path = public
as $$
  with x as (select * from public.exams where id = e),
  base as (
    select a.id, a.user_id, a.finished_at is not null as finished,
      count(*) filter (where s.correct)::int as correct,
      jsonb_array_length(a.questions) as n,
      coalesce(sum(s.elapsed_ms), 0)::bigint as total_ms,
      coalesce(sum(public.exam_points(s.correct, s.elapsed_ms, x.fast_s, x.slow_s)), 0) as pts
    from public.exam_attempts a cross join x
    left join public.exam_answers s on s.attempt_id = a.id and s.answered_at is not null
    where a.exam_id = e
    group by a.id, a.user_id, a.finished_at, a.questions
  ),
  rk as (
    select b.*, min(total_ms) filter (where finished) over () as fastest, max(total_ms) filter (where finished) over () as slowest
    from base b
  )
  select rk.id, rk.user_id, rk.correct, rk.n, rk.total_ms, rk.finished,
    round(case
      when (select mode from x) = 'competencia' and rk.finished then
        8.5 * rk.correct / greatest(rk.n, 1)
        + 1.5 * rk.correct / greatest(rk.n, 1)
          * case when rk.slowest = rk.fastest then 1 else (rk.slowest - rk.total_ms)::numeric / (rk.slowest - rk.fastest) end
      else rk.pts * 10 / greatest(rk.n, 1) end, 2)
  from rk;
$$;
revoke execute on function public.exam_scores(uuid) from public, anon, authenticated;

-- Resultados para admins: una fila por residente con detalle por pregunta.
create or replace function public.exam_results(e uuid)
returns table (user_id uuid, full_name text, started_at timestamptz, finished_at timestamptz, correct integer, n integer,
               total_ms bigint, score numeric, focus_events integer, answers jsonb)
language plpgsql stable security definer set search_path = public
as $$
begin
  if not public.exam_admin(e) then raise exception 'Solo los administradores ven los resultados'; end if;
  return query
  select s.user_id, p.full_name, a.started_at, a.finished_at, s.correct, s.n, s.total_ms, s.score, a.focus_events,
    coalesce((select jsonb_agg(jsonb_build_object('idx', r.idx, 'objective', q.objective, 'objective_idx', q.objective_idx,
        'difficulty', q.difficulty, 'correct', r.correct, 'ms', r.elapsed_ms, 'answer', r.answer) order by r.idx)
      from public.exam_answers r left join public.exam_questions q on q.id = r.question_id where r.attempt_id = a.id), '[]'::jsonb)
  from public.exam_scores(e) s
  join public.exam_attempts a on a.id = s.attempt_id
  left join public.profiles p on p.id = s.user_id
  order by p.full_name;
end;
$$;
grant execute on function public.exam_results(uuid) to authenticated;

-- Selección ------------------------------------------------------------------------------
-- 10 preguntas (o las que diga el examen): 1 o 2 por objetivo, misma mezcla de dificultad para
-- todos (proporcional al banco), en orden aleatorio y con las opciones barajadas.
create or replace function public.exam_pick(e uuid)
returns jsonb
language plpgsql volatile security definer set search_path = public
as $$
declare
  n       int := (select n_questions from public.exams where id = e);
  total   int;
  target  int[] := array[0, 0, 0];
  have    int[] := array[0, 0, 0];
  per     jsonb := '{}'::jsonb;
  picked  uuid[] := '{}';
  q       record;
  d       int;
  rem     int;
  lim     int;
  pass    int;
  out     jsonb := '[]'::jsonb;
  perm    jsonb;
begin
  select count(*) into total from public.exam_questions where exam_id = e and active;
  if total < n then raise exception 'El banco no tiene suficientes preguntas'; end if;
  -- Metas por dificultad, proporcionales al banco y que sumen n.
  for d in 1..3 loop
    target[d] := floor(n * (select count(*) from public.exam_questions where exam_id = e and active and difficulty = d)::numeric / total);
  end loop;
  rem := n - (target[1] + target[2] + target[3]);
  for q in select difficulty, count(*) c from public.exam_questions where exam_id = e and active group by difficulty
           order by (n * count(*)::numeric / total) - floor(n * count(*)::numeric / total) desc, difficulty = 2 desc loop
    exit when rem <= 0;
    target[q.difficulty] := target[q.difficulty] + 1; rem := rem - 1;
  end loop;

  -- Pasada 1: una por objetivo. Pasada 2: hasta dos por objetivo. Pasada 3: sin límite (bancos con
  -- pocos objetivos). En cada pasada primero las dificultades que aún faltan.
  for pass in 1..3 loop
    lim := case pass when 1 then 1 when 2 then 2 else 1000 end;
    for q in
      select id, objective_idx, difficulty from public.exam_questions
      where exam_id = e and active order by random()
    loop
      exit when coalesce(array_length(picked, 1), 0) >= n;
      continue when q.id = any(picked);
      continue when coalesce((per ->> q.objective_idx::text)::int, 0) >= lim;
      continue when pass < 3 and have[q.difficulty] >= target[q.difficulty];
      picked := picked || q.id;
      have[q.difficulty] := have[q.difficulty] + 1;
      per := jsonb_set(per, array[q.objective_idx::text], to_jsonb(coalesce((per ->> q.objective_idx::text)::int, 0) + 1));
    end loop;
  end loop;

  for q in select x.id, x.kind, jsonb_array_length(x.options) k from unnest(picked) as u(id) join public.exam_questions x on x.id = u.id order by random() loop
    if q.kind = 'opcion' then
      select jsonb_agg(i order by random()) into perm from generate_series(0, q.k - 1) i;
    else perm := '[]'::jsonb; end if;
    out := out || jsonb_build_array(jsonb_build_object('q', q.id, 'perm', perm));
  end loop;
  return out;
end;
$$;
revoke execute on function public.exam_pick(uuid) from public, anon, authenticated;

-- Funciones del residente --------------------------------------------------------------------
create or replace function public.start_exam(e uuid)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  x  public.exams;
  id uuid;
begin
  select * into x from public.exams where exams.id = e;
  if not found or not (public.is_program_member(x.program_id) or public.is_program_admin(x.program_id)) then
    raise exception 'Examen no encontrado';
  end if;
  select a.id into id from public.exam_attempts a where a.exam_id = e and a.user_id = auth.uid();
  if id is not null then return id; end if;
  if x.status <> 'abierto' then raise exception 'El examen no está abierto'; end if;
  if public.exam_presenter(e) = auth.uid() then raise exception 'Quien presenta la clase no responde su examen'; end if;
  insert into public.exam_attempts (exam_id, user_id, questions) values (e, auth.uid(), public.exam_pick(e))
  returning exam_attempts.id into id;
  return id;
end;
$$;
grant execute on function public.start_exam(uuid) to authenticated;

-- La pregunta actual sin la respuesta; el servidor anota cuándo se mostró.
create or replace function public.exam_next(a uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  t   public.exam_attempts;
  x   public.exams;
  it  jsonb;
  q   public.exam_questions;
  r   public.exam_answers;
  opts jsonb;
begin
  select * into t from public.exam_attempts where id = a for update;
  if not found or t.user_id <> auth.uid() then raise exception 'Intento no encontrado'; end if;
  if t.finished_at is not null then return jsonb_build_object('done', true); end if;
  select * into x from public.exams where id = t.exam_id;
  if x.status <> 'abierto' then raise exception 'El examen ya se cerró'; end if;
  it := t.questions -> t.current;
  select * into q from public.exam_questions where id = (it ->> 'q')::uuid;
  insert into public.exam_answers (attempt_id, idx, question_id) values (a, t.current, q.id) on conflict do nothing;
  select * into r from public.exam_answers where attempt_id = a and idx = t.current;
  if q.kind = 'opcion' then
    select jsonb_agg(q.options -> (p #>> '{}')::int order by o) into opts
    from jsonb_array_elements(it -> 'perm') with ordinality as z(p, o);
  end if;
  return jsonb_build_object('done', false, 'idx', t.current, 'total', jsonb_array_length(t.questions),
    'kind', q.kind, 'stem', q.stem, 'options', coalesce(opts, '[]'::jsonb),
    'elapsed_ms', floor(extract(epoch from (now() - r.shown_at)) * 1000)::int,
    'fast_s', x.fast_s, 'slow_s', x.slow_s);
end;
$$;
grant execute on function public.exam_next(uuid) to authenticated;

-- Responder la pregunta actual (no se puede regresar). El tiempo lo mide el servidor.
create or replace function public.exam_answer(a uuid, i integer, ans text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  t   public.exam_attempts;
  x   public.exams;
  it  jsonb;
  q   public.exam_questions;
  r   public.exam_answers;
  ok  boolean;
  shown int;
begin
  select * into t from public.exam_attempts where id = a for update;
  if not found or t.user_id <> auth.uid() then raise exception 'Intento no encontrado'; end if;
  if t.finished_at is not null then raise exception 'El examen ya terminó'; end if;
  if i <> t.current then raise exception 'Solo se responde la pregunta actual'; end if;
  select * into x from public.exams where id = t.exam_id;
  if x.status <> 'abierto' then raise exception 'El examen ya se cerró'; end if;
  select * into r from public.exam_answers where attempt_id = a and idx = i;
  if not found then raise exception 'Primero abre la pregunta'; end if;
  it := t.questions -> i;
  select * into q from public.exam_questions where id = (it ->> 'q')::uuid;
  ans := left(coalesce(trim(ans), ''), 500);
  if q.kind = 'opcion' then
    shown := case when ans ~ '^[0-9]{1,2}$' then ans::int else -1 end;
    ok := shown >= 0 and shown < jsonb_array_length(it -> 'perm') and ((it -> 'perm' ->> shown)::int = q.answer_index);
    ans := case when shown >= 0 and shown < jsonb_array_length(it -> 'perm') then (it -> 'perm' ->> shown) else '' end;
  else
    ok := public.exam_norm(ans) <> '' and exists (
      select 1 from jsonb_array_elements_text(q.accepted) v(w)
      where public.exam_norm(ans) = public.exam_norm(w)
         or (char_length(public.exam_norm(w)) >= 4 and position(public.exam_norm(w) in public.exam_norm(ans)) > 0));
  end if;
  update public.exam_answers set answered_at = now(), answer = ans, correct = ok,
    elapsed_ms = least(2147483647, floor(extract(epoch from (now() - r.shown_at)) * 1000))::int
  where attempt_id = a and idx = i;
  update public.exam_attempts set current = current + 1,
    finished_at = case when current + 1 >= jsonb_array_length(questions) then now() end
  where id = a;
  return jsonb_build_object('done', i + 1 >= jsonb_array_length(t.questions));
end;
$$;
grant execute on function public.exam_answer(uuid, integer, text) to authenticated;

-- Cambio de pestaña o pérdida de foco (solo lo ven los admins).
create or replace function public.exam_focus(a uuid, k text)
returns void
language plpgsql security definer set search_path = public
as $$
declare t public.exam_attempts;
begin
  select * into t from public.exam_attempts where id = a;
  if not found or t.user_id <> auth.uid() or t.finished_at is not null then return; end if;
  if k not in ('oculta', 'visible', 'sin_foco', 'foco') then return; end if;
  if (select count(*) from public.exam_focus_log where attempt_id = a) >= 500 then return; end if;
  insert into public.exam_focus_log (attempt_id, idx, kind) values (a, t.current, k);
  if k in ('oculta', 'sin_foco') then update public.exam_attempts set focus_events = focus_events + 1 where id = a; end if;
end;
$$;
grant execute on function public.exam_focus(uuid, text) to authenticated;

-- Resultado propio al terminar: calificación y revisión de cada pregunta con su explicación.
create or replace function public.my_exam_result(e uuid)
returns jsonb
language plpgsql stable security definer set search_path = public
as $$
declare
  t public.exam_attempts;
  s record;
  x public.exams;
begin
  select * into t from public.exam_attempts where exam_id = e and user_id = auth.uid();
  if not found then return null; end if;
  if t.finished_at is null then return jsonb_build_object('finished', false, 'current', t.current, 'total', jsonb_array_length(t.questions)); end if;
  select * into x from public.exams where id = e;
  select * into s from public.exam_scores(e) z where z.attempt_id = t.id;
  return jsonb_build_object('finished', true, 'closed', x.status = 'cerrado', 'score', s.score, 'correct', s.correct, 'n', s.n, 'total_ms', s.total_ms,
    'mode', x.mode, 'fast_s', x.fast_s, 'slow_s', x.slow_s,
    'items', (select jsonb_agg(jsonb_build_object(
        'idx', r.idx, 'stem', q.stem, 'kind', q.kind, 'correct', r.correct, 'ms', r.elapsed_ms,
        'points', public.exam_points(r.correct, r.elapsed_ms, x.fast_s, x.slow_s),
        'answer', case when q.kind = 'opcion' then q.options ->> (nullif(r.answer, ''))::int else r.answer end,
        -- La respuesta correcta y la explicación se muestran al cerrarse el examen, para que no
        -- circulen mientras otros lo responden.
        'right', case when x.status <> 'cerrado' then null when q.kind = 'opcion' then q.options ->> q.answer_index else q.accepted ->> 0 end,
        'explanation', case when x.status = 'cerrado' then q.explanation end, 'objective', q.objective) order by r.idx)
      from public.exam_answers r join public.exam_questions q on q.id = r.question_id where r.attempt_id = t.id));
end;
$$;
grant execute on function public.my_exam_result(uuid) to authenticated;
