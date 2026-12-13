import { useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { phaseLabel } from '../../lib/catalog'
import { STUDY_TYPES, buildRoadmap, phasesFromType, studyType, typicalDays, typicalEnd, workdays, type DraftTask, type PlanPhase, type StudyKey } from '../../lib/roadmap'
import { addDays, fmtDate, isoDate, today } from '../../lib/format'
import type { Project } from '../../lib/types'
import { Field, Modal, useToast } from '../ui'

export interface TeamOption { id: string; name: string }

/** Tarjetas de tipo de estudio con lo que hay que saber para elegir. */
export function StudyPicker({ value, onChange }: { value: StudyKey | null; onChange: (k: StudyKey) => void }) {
  return (
    <div className="study-grid" role="radiogroup">
      {STUDY_TYPES.map((s) => {
        const weeks = s.phases.reduce((a, p) => a + p.s, 0)
        return (
          <button type="button" key={s.key} role="radio" aria-checked={value === s.key} className={`study${value === s.key ? ' on' : ''}`} onClick={() => onChange(s.key)}>
            <strong>{s.name}</strong>
            <span className="small muted">{s.when}</span>
            <span className="tiny">{weeks} semanas típicas{s.guideline ? `, guía ${s.guideline.name}` : ''}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Fases con su responsable: una persona, rotar entre el equipo o sin asignar. */
export function PhaseAssign({ phases, onChange, team }: { phases: PlanPhase[]; onChange: (p: PlanPhase[]) => void; team: TeamOption[] }) {
  return (
    <div className="stack" style={{ gap: 10 }}>
      {phases.map((p, i) => (
        <div key={p.name + i} className="phase-row">
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="strong small">{p.name}</div>
            <div className="tiny muted">{phaseLabel(p.phase)}, {p.weeks} {p.weeks === 1 ? 'semana' : 'semanas'} típicas, {p.steps.length} tareas</div>
          </div>
          <select className="select sm" value={p.assignee ?? ''} aria-label={`Responsable de ${p.name}`}
            onChange={(e) => onChange(phases.map((x, j) => (j === i ? { ...x, assignee: (e.target.value || null) as PlanPhase['assignee'] } : x)))}>
            <option value="">Sin asignar</option>
            {team.length > 1 && <option value="rotar">Repartir entre el equipo</option>}
            {team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
      ))}
    </div>
  )
}

/** Vista previa: fases con fechas y los primeros días, día por día. */
export function RoadmapPreview({ drafts, team }: { drafts: DraftTask[]; team: TeamOption[] }) {
  const name = (id: string | null) => (id ? team.find((t) => t.id === id)?.name.split(' ')[0] ?? '' : 'Sin asignar')
  const phases = useMemo(() => {
    const m = new Map<string, DraftTask[]>()
    drafts.forEach((d) => m.set(d.phaseName, [...(m.get(d.phaseName) ?? []), d]))
    return [...m.entries()]
  }, [drafts])
  const days = useMemo(() => {
    const m = new Map<string, DraftTask[]>()
    drafts.forEach((d) => { if (d.start_date === d.due_date) m.set(d.due_date, [...(m.get(d.due_date) ?? []), d]) })
    return [...m.entries()].slice(0, 10)
  }, [drafts])
  if (!drafts.length) return null
  return (
    <div className="grid two" style={{ alignItems: 'start' }}>
      <div className="card flat">
        <div className="tiny muted" style={{ marginBottom: 10 }}>{drafts.length} pendientes en {phases.length} fases</div>
        <ol className="phase-list">
          {phases.map(([n, ts]) => (
            <li key={n}><span className="strong small">{n}</span><span className="tiny muted">{fmtDate(ts[0].start_date, { day: 'numeric', month: 'short' })} al {fmtDate(ts[ts.length - 1].due_date, { day: 'numeric', month: 'short' })}</span></li>
          ))}
        </ol>
      </div>
      <div className="card flat">
        <div className="tiny muted" style={{ marginBottom: 10 }}>Primeros días</div>
        <div className="day-list">
          {days.map(([d, ts]) => (
            <div key={d} className="day">
              <b>{fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short' })}</b>
              {ts.map((t, i) => <span key={i} className="small">{t.title} <em className="muted">{name(t.assignee_id)}</em></span>)}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

/** Lectura de factibilidad: tiempo disponible contra el ritmo típico. */
export function Feasibility({ phases, start, end, weekends }: { phases: PlanPhase[]; start: string; end: string; weekends: boolean }) {
  if (!start || !end || end <= start) return <p className="error">La fecha meta debe ser posterior al inicio.</p>
  const have = workdays(start, end, weekends).length
  const need = typicalDays(phases, weekends)
  const ratio = have / Math.max(1, need)
  const typical = typicalEnd(start, phases, weekends)
  if (ratio >= 0.9) return <p className="small" style={{ color: 'var(--ok)' }}>Tiempo suficiente: {have} días de trabajo; el ritmo típico pide {need}.</p>
  if (ratio >= 0.6) return <p className="small" style={{ color: 'var(--soon)' }}>Ajustado: {have} días de trabajo contra {need} típicos. Se puede, con disciplina diaria. Al ritmo típico terminarías el {fmtDate(typical)}.</p>
  return <p className="small" style={{ color: 'var(--late)' }}>Muy apretado: {have} días contra {need} típicos. Considera otra fecha meta (al ritmo típico, {fmtDate(typical)}) o un diseño más corto.</p>
}

export async function insertRoadmap(projectId: string, drafts: DraftTask[]) {
  const rows = drafts.map((d) => ({
    project_id: projectId, title: d.title, description: d.description, guide: d.guide, phase: d.phase,
    start_date: d.start_date, due_date: d.due_date, assignee_id: d.assignee_id, position: d.position,
  }))
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await supabase.from('project_tasks').insert(rows.slice(i, i + 200))
    if (error) return error
  }
  return null
}

/** Genera la ruta guiada para un proyecto que ya existe. */
export function RoadmapModal({ project, team, hasPending, onClose, onDone }: { project: Project; team: TeamOption[]; hasPending: boolean; onClose: () => void; onDone: (p: Project) => void }) {
  const toast = useToast()
  const initial = (project.study_type as StudyKey) ?? null
  const [key, setKey] = useState<StudyKey | null>(initial)
  const [phases, setPhases] = useState<PlanPhase[]>(initial ? phasesFromType(initial, team.length > 1 ? 'rotar' : team[0]?.id ?? null) : [])
  const [start, setStart] = useState(isoDate(today()))
  const [end, setEnd] = useState(project.target_date ?? '')
  const [weekends, setWeekends] = useState(false)
  const [replace, setReplace] = useState(false)
  const [busy, setBusy] = useState(false)

  function pick(k: StudyKey) {
    setKey(k)
    const ph = phasesFromType(k, team.length > 1 ? 'rotar' : team[0]?.id ?? null)
    setPhases(ph)
    if (!end) setEnd(typicalEnd(start, ph, weekends))
  }

  const drafts = useMemo(() => (key && end > start ? buildRoadmap(phases, { start, end, weekends, team: team.map((t) => t.id) }) : []), [key, phases, start, end, weekends, team])

  async function create() {
    if (!drafts.length) return
    setBusy(true)
    if (replace) {
      const { error } = await supabase.from('project_tasks').delete().eq('project_id', project.id).is('done_at', null)
      if (error) { setBusy(false); return toast(error.message) }
    }
    const error = await insertRoadmap(project.id, drafts.map((d) => ({ ...d, position: d.position + 1000 })))
    if (error) { setBusy(false); return toast(error.message) }
    const s = studyType(key)
    const { data } = await supabase.from('projects').update({ study_type: key, start_date: start, target_date: end, design: project.design || s?.design || null }).eq('id', project.id).select().single()
    setBusy(false)
    toast(`${drafts.length} pendientes agregados`)
    onDone((data as Project) ?? project)
  }

  return (
    <Modal wide title="Ruta guiada" onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancelar</button>
      <button className="btn primary" onClick={create} disabled={busy || !drafts.length}>Crear {drafts.length || ''} pendientes</button>
    </>}>
      <div className="stack" style={{ gap: 20 }}>
        <Field label="Tipo de estudio" full group><StudyPicker value={key} onChange={pick} /></Field>
        {key && <>
          <div className="form-grid">
            <Field label="Inicio"><input className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
            <Field label="Fecha meta de envío" required><input className="input" type="date" value={end} min={isoDate(addDays(today(), 7))} onChange={(e) => setEnd(e.target.value)} /></Field>
            <Field label="Días de trabajo" group full>
              <label className="check"><input type="checkbox" checked={weekends} onChange={(e) => setWeekends(e.target.checked)} /><span>Incluir fines de semana</span></label>
            </Field>
          </div>
          <Feasibility phases={phases} start={start} end={end} weekends={weekends} />
          <Field label="Responsables por fase" full group><PhaseAssign phases={phases} onChange={setPhases} team={team} /></Field>
          <RoadmapPreview drafts={drafts} team={team} />
          {hasPending && (
            <label className="check"><input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} /><span>Reemplazar las tareas pendientes actuales (las hechas se conservan)</span></label>
          )}
        </>}
      </div>
    </Modal>
  )
}

