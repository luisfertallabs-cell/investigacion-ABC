import { useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { daysUntil } from '../../lib/format'
import type { Congress, ResearchCall } from '../../lib/types'
import type { MyProgram } from '../../lib/programs'
import { Deadline, Empty, Field, Modal, useToast } from '../ui'
import { Icon } from '../Icon'

export const CALL_KINDS: { value: ResearchCall['kind']; label: string }[] = [
  { value: 'convocatoria', label: 'Convocatoria' },
  { value: 'concurso', label: 'Concurso de trabajos' },
  { value: 'premio', label: 'Premio' },
  { value: 'beca', label: 'Beca' },
  { value: 'curso', label: 'Curso' },
  { value: 'otro', label: 'Otro' },
]
const kindLabel = (k: string) => CALL_KINDS.find((x) => x.value === k)?.label ?? 'Convocatoria'

type Row = { date: string; type: 'cierre' | 'congreso' | 'convocatoria'; title: string; sub: string; url: string | null; call?: ResearchCall; congress?: Congress }

/** Calendario de fechas: cierres de envío, congresos y convocatorias de los próximos 12 meses, por mes. */
export function DatesView({ congresses, calls, canEditCall, onEditCall }: {
  congresses: Congress[]; calls: ResearchCall[]; canEditCall: (c: ResearchCall) => boolean; onEditCall: (c: ResearchCall) => void
}) {
  const rows: Row[] = []
  for (const c of congresses) {
    const name = c.acronym ?? c.name
    if (c.abstract_deadline && (daysUntil(c.abstract_deadline) ?? -1) >= 0) rows.push({ date: c.abstract_deadline, type: 'cierre', title: `Cierre de trabajos, ${name}`, sub: c.acronym ? c.name : c.society ?? '', url: c.url, congress: c })
    if (c.start_date && (daysUntil(c.end_date ?? c.start_date) ?? -1) >= 0) rows.push({ date: c.start_date, type: 'congreso', title: name, sub: [c.city, c.country].filter(Boolean).join(', '), url: c.url, congress: c })
  }
  for (const k of calls) {
    if ((daysUntil(k.deadline) ?? -1) >= 0) rows.push({ date: k.deadline, type: 'convocatoria', title: k.title, sub: [kindLabel(k.kind), k.organizer].filter(Boolean).join(', '), url: k.url, call: k })
  }
  const limit = new Date(); limit.setFullYear(limit.getFullYear() + 1)
  const max = limit.toISOString().slice(0, 10)
  const sorted = rows.filter((r) => r.date <= max).sort((a, b) => a.date.localeCompare(b.date))
  if (!sorted.length) return <Empty icon="calendar">Sin fechas en los próximos 12 meses</Empty>

  const months = new Map<string, Row[]>()
  for (const r of sorted) months.set(r.date.slice(0, 7), [...(months.get(r.date.slice(0, 7)) ?? []), r])
  const monthName = (ym: string) => new Date(`${ym}-15T12:00:00`).toLocaleDateString('es-MX', { month: 'long', year: 'numeric' }).replace(/^./, (c) => c.toUpperCase())

  return (
    <div className="dates stagger">
      {[...months].map(([ym, list]) => (
        <section key={ym} className="dates-month">
          <h2 className="dates-title">{monthName(ym)}</h2>
          <div className="card flush">
            {list.map((r, i) => (
              <div key={i} className={`dates-row ${r.type}`}>
                <div className="dates-day"><b>{Number(r.date.slice(8, 10))}</b><span>{new Date(`${r.date}T12:00:00`).toLocaleDateString('es-MX', { weekday: 'short' })}</span></div>
                <span className="dates-dot" aria-hidden="true" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="strong">{r.title}</div>
                  <div className="tiny muted">{r.type === 'cierre' ? 'Fecha límite de envío' : r.type === 'congreso' ? 'Congreso' : 'Convocatoria'}{r.sub ? `, ${r.sub}` : ''}</div>
                  {r.call?.notes && <div className="small muted" style={{ marginTop: 4 }}>{r.call.notes}</div>}
                </div>
                {r.type !== 'congreso' && <Deadline date={r.date} />}
                {r.url && <a className="icon-btn" href={r.url} target="_blank" rel="noreferrer" aria-label="Sitio oficial"><Icon name="link" /></a>}
                {r.call && canEditCall(r.call) && <button className="icon-btn" onClick={() => onEditCall(r.call!)} aria-label="Editar"><Icon name="edit" /></button>}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

/** Alta y edición de una convocatoria (administradores de programa y coordinación). */
export function CallModal({ call, programs, isCoordinator, onClose, onSaved }: {
  call: Partial<ResearchCall>; programs: MyProgram[]; isCoordinator: boolean; onClose: () => void; onSaved: () => void
}) {
  const toast = useToast()
  const [c, setC] = useState<Partial<ResearchCall>>(call)
  const set = (p: Partial<ResearchCall>) => setC((x) => ({ ...x, ...p }))
  const mine = programs.filter((p) => isCoordinator || (p.my?.role === 'admin' && p.my.status === 'aceptado'))

  async function save(e: FormEvent) {
    e.preventDefault()
    const url = c.url?.trim() || null
    if (url && !url.startsWith('https://')) return toast('El enlace debe empezar con https://')
    const payload = {
      title: c.title?.trim() ?? '', kind: c.kind ?? 'convocatoria', organizer: c.organizer?.trim() || null, deadline: c.deadline,
      event_date: c.event_date || null, url, notes: c.notes?.trim() ?? '', program_id: c.program_id || null,
    }
    const { error } = c.id ? await supabase.from('research_calls').update(payload).eq('id', c.id) : await supabase.from('research_calls').insert(payload)
    if (error) return toast(error.message)
    toast(payload.program_id && !c.id ? 'Convocatoria publicada; se avisó al programa' : 'Convocatoria guardada')
    onSaved()
  }
  async function remove() {
    if (!c.id || !confirm('¿Eliminar la convocatoria? Se puede restaurar en Eliminados durante 30 días.')) return
    await supabase.from('research_calls').delete().eq('id', c.id)
    onSaved()
  }

  return (
    <Modal title={c.id ? 'Editar convocatoria' : 'Nueva convocatoria'} onClose={onClose} footer={<>
      {c.id && <button className="btn danger" onClick={remove} style={{ marginRight: 'auto' }}>Eliminar</button>}
      <button className="btn ghost" onClick={onClose}>Cancelar</button>
      <button className="btn primary" form="call-form" disabled={!c.title?.trim() || (c.title?.trim().length ?? 0) < 3 || !c.deadline}>Guardar</button>
    </>}>
      <form id="call-form" onSubmit={save} className="form-grid">
        <Field label="Título" required full><input className="input" value={c.title ?? ''} onChange={(e) => set({ title: e.target.value })} placeholder="Concurso de trabajos libres" autoFocus /></Field>
        <Field label="Tipo">
          <select className="select" value={c.kind ?? 'convocatoria'} onChange={(e) => set({ kind: e.target.value as ResearchCall['kind'] })}>
            {CALL_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
        </Field>
        <Field label="Organiza"><input className="input" value={c.organizer ?? ''} onChange={(e) => set({ organizer: e.target.value })} placeholder="Sociedad, hospital o revista" /></Field>
        <Field label="Fecha límite" required><input className="input" type="date" value={c.deadline ?? ''} onChange={(e) => set({ deadline: e.target.value })} /></Field>
        <Field label="Fecha del evento"><input className="input" type="date" value={c.event_date ?? ''} onChange={(e) => set({ event_date: e.target.value })} /></Field>
        <Field label="Para">
          <select className="select" value={c.program_id ?? ''} onChange={(e) => set({ program_id: e.target.value || null })}>
            <option value="">Todos los residentes</option>
            {mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <Field label="Enlace"><input className="input" type="url" value={c.url ?? ''} onChange={(e) => set({ url: e.target.value })} placeholder="https://" /></Field>
        <Field label="Notas" full><textarea className="textarea" rows={3} maxLength={1000} value={c.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} placeholder="Requisitos, formato, a quién escribir" /></Field>
      </form>
    </Modal>
  )
}
