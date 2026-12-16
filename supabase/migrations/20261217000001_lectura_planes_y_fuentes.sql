-- 9. Corrige la lectura de planes de estudio y fuentes recién creados.
-- Al guardar, la app pide la fila insertada (insert ... returning). Las reglas de
-- lectura anteriores buscaban la fila en la propia tabla con una función, y en ese
-- momento la fila nueva aún no es visible para la función: Postgres respondía
-- "new row violates row-level security policy". Ahora la regla revisa las columnas
-- de la fila directamente. Mismo alcance que antes.
-- Se puede ejecutar más de una vez sin error.

drop policy if exists study_plans_read on public.study_plans;
create policy study_plans_read on public.study_plans for select to authenticated
  using (
    user_id = auth.uid()
    or public.is_coordinator()
    or (program_id is not null and (public.is_program_member(program_id) or public.is_program_admin(program_id)))
  );

drop policy if exists study_sources_read on public.study_sources;
create policy study_sources_read on public.study_sources for select to authenticated
  using (user_id = auth.uid() or (plan_id is not null and public.can_read_plan(plan_id)));

-- Fuentes de PowerPoint y de fotos o imágenes (transcritas).
alter table public.study_sources drop constraint if exists study_sources_kind_check;
alter table public.study_sources add constraint study_sources_kind_check
  check (kind in ('pdf', 'docx', 'pptx', 'imagen', 'texto', 'web'));
