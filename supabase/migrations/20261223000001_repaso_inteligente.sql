-- Repaso inteligente: tarjetas con nivel de dificultad (1 a 4) y diagrama, estado del
-- algoritmo FSRS (estabilidad y dificultad de memoria), tarjetas nuevas por día y copia
-- de las fuentes en la carpeta SARA del Google Drive del usuario.
-- Requiere la 8, la 9 y la 12. Se puede ejecutar más de una vez.

do $$
begin
  if to_regclass('public.flashcards') is null then
    raise exception 'Falta la migración 20261216000001_estudio_comunidad_referencias.sql';
  end if;
end $$;

-- Tarjetas ------------------------------------------------------------------------

alter table public.flashcards add column if not exists level smallint not null default 2;
alter table public.flashcards add column if not exists diagram text not null default '';
alter table public.flashcards add column if not exists source_id uuid references public.study_sources(id) on delete set null;
alter table public.flashcards add column if not exists stability real;
alter table public.flashcards add column if not exists memory_difficulty real;
alter table public.flashcards add column if not exists last_review timestamptz;

alter table public.flashcards drop constraint if exists flashcards_level_check;
alter table public.flashcards add constraint flashcards_level_check check (level between 1 and 4);
alter table public.flashcards drop constraint if exists flashcards_diagram_check;
alter table public.flashcards add constraint flashcards_diagram_check check (char_length(diagram) <= 4000);
alter table public.flashcards drop constraint if exists flashcards_fsrs_check;
alter table public.flashcards add constraint flashcards_fsrs_check check (
  (stability is null or stability between 0.01 and 36500) and
  (memory_difficulty is null or memory_difficulty between 1 and 10)
);

create index if not exists flashcards_topic_idx on public.flashcards (user_id, topic_id);
create index if not exists flashcards_new_idx on public.flashcards (user_id, created_at) where stability is null and not suspended;

-- Tarjetas que ya se repasaban con SM 2: su intervalo pasa a estabilidad y su facilidad a dificultad.
update public.flashcards
   set stability = greatest(interval_days, 1),
       memory_difficulty = least(10, greatest(1, round((11 - (ease - 1.3) * 5)::numeric, 2)::real)),
       last_review = coalesce(last_review, (due - interval_days)::timestamptz)
 where stability is null and (reps > 0 or lapses > 0);

-- Bitácora: guarda la estabilidad resultante para medir la retención.
alter table public.study_reviews add column if not exists level smallint;
alter table public.study_reviews add column if not exists stability real;
alter table public.study_reviews add column if not exists elapsed_days real;

-- Preferencias de repaso y carpeta de Drive ----------------------------------------

alter table public.profiles add column if not exists new_cards_per_day integer not null default 20;
alter table public.profiles drop constraint if exists profiles_new_cards_check;
alter table public.profiles add constraint profiles_new_cards_check check (new_cards_per_day between 0 and 200);
alter table public.profiles add column if not exists drive_folder_id text;
alter table public.profiles drop constraint if exists profiles_drive_folder_check;
alter table public.profiles add constraint profiles_drive_folder_check check (drive_folder_id is null or drive_folder_id ~ '^[A-Za-z0-9_-]{10,200}$');

-- Fuentes: copia del archivo original en Drive (el texto sigue en study_chunks).
alter table public.study_sources add column if not exists drive_file_id text;
alter table public.study_sources add column if not exists drive_url text;
alter table public.study_sources drop constraint if exists study_sources_drive_check;
alter table public.study_sources add constraint study_sources_drive_check check (
  (drive_file_id is null or drive_file_id ~ '^[A-Za-z0-9_-]{10,200}$') and
  (drive_url is null or drive_url ~ '^https://')
);

-- Resumen de tarjetas por tema y nivel para los accesos directos de repaso.
create or replace function public.card_summary()
returns table (topic_id uuid, plan_id uuid, level smallint, due integer, fresh integer, total integer)
language sql stable security invoker set search_path = public
as $$
  select f.topic_id, f.plan_id, f.level,
         count(*) filter (where f.stability is not null and f.due <= current_date)::integer,
         count(*) filter (where f.stability is null)::integer,
         count(*)::integer
    from public.flashcards f
   where f.user_id = auth.uid() and not f.suspended
   group by f.topic_id, f.plan_id, f.level;
$$;
grant execute on function public.card_summary() to authenticated;
