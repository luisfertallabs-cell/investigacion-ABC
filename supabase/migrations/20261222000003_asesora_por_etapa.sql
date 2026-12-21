-- Asesora de investigación: cada discusión de proyecto recuerda de qué etapa trata y si nació de
-- "Me atoré", de una revisión de borrador o de una pregunta libre (historial por proyecto).
-- Requiere la migración 15. Se puede correr más de una vez.

alter table public.advisor_threads add column if not exists stage text;
alter table public.advisor_threads add column if not exists kind text not null default 'libre';
alter table public.advisor_threads drop constraint if exists advisor_threads_stage_check;
alter table public.advisor_threads add constraint advisor_threads_stage_check check (stage is null or stage in
  ('pregunta', 'literatura', 'diseno', 'protocolo', 'comite', 'recoleccion', 'analisis', 'redaccion', 'envio', 'publicado', 'caso', 'consentimiento'));
alter table public.advisor_threads drop constraint if exists advisor_threads_kind_check;
alter table public.advisor_threads add constraint advisor_threads_kind_check check (kind in ('libre', 'atorado', 'revision', 'literatura'));
create index if not exists advisor_threads_project_stage_idx on public.advisor_threads (project_id, stage);
