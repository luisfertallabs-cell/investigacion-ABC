import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { allCongresses } from '../../lib/data'
import { CONGRESS_STATES, EDITORIAL_STATES } from '../../lib/followup'
import { daysUntil, fmtDate } from '../../lib/format'
import type { Congress, Submission, SubmissionStatus } from '../../lib/types'
import { Deadline, Empty, Field, Modal, Segmented, Skeleton, useToast } from '../ui'
import { Icon } from '../Icon'

const STATUS_CHIP: Record<string, string> = {
  'Por enviar': 'outline', Enviado: 'brand', 'En revisión editorial': 'brand', 'En revisión por pares': 'brand',
  'Cambios mayores': 'soon', 'Cambios menores': 'soon', Aceptado: 'ok', Rechazado: 'late', Publicado: 'ok', Presentado: 'ok',
}

export default function SubmissionsTab({ projectId, manage }: { projectId: string; manage: boolean }) {
  const toast = useToast()
  const { profile } = useAuth()
  const [list, setList] = useState<Submission[] | null>(null)
  const [congresses, setCongresses] = useState<Congress[]>([])
  const [editing, setEditing] = useState<Partial<Submission> | null>(null)

  async function load() {
    const { data } = await supabase.from('submissions').select('*').eq('project_id', projectId).order('created_at', { ascending: false })
    setList((data as Submission[]) ?? [])
  }
  useEffect(() => { load(); allCongresses().then(setCongresses) }, [projectId]) // eslint-disable-line react-hooks/exhaustive-deps

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!editing) return
    const payload = {
      project_id: projectId,
      kind: editing.kind ?? 'revista',
      venue: editing.venue?.trim() ?? '',
      congress_id: editing.kind === 'congreso' ? editing.congress_id || null : null,
      status: editing.status ?? 'Por enviar',
      submitted_on: editing.submitted_on || null,
      status_date: editing.status_date || null,
      response_due: editing.response_due || null,
      external_id: editing.external_id?.trim() || null,
      alternatives: editing.alternatives?.trim() || null,
      format: editing.format || null,
      event_date: editing.event_date || null,
      url: editing.url?.trim() || null,
      notes: editing.notes ?? '',
    }
    const { error } = editing.id
      ? await supabase.from('submissions').update(payload).eq('id', editing.id)
      : await supabase.from('submissions').insert(payload)
    if (error) return toast(error.message.includes('url') ? 'El enlace debe empezar con https://' : error.message)
    setEditing(null); toast('Envío guardado'); load()
  }

  async function remove() {
    if (!editing?.id || !confirm('¿Eliminar este envío? Se puede restaurar en Eliminados durante 30 días.')) return
    await supabase.from('submissions').delete().eq('id', editing.id)
    setEditing(null); load()
  }

  function pickCongress(id: string) {
    const c = congresses.find((x) => x.id === id)
    setEditing({ ...editing, congress_id: id, venue: c ? c.acronym ?? c.name : editing?.venue, event_date: c?.start_date ?? editing?.event_date })
  }

  if (!list) return <Skeleton h={80} n={2} />
  const states = (editing?.kind ?? 'revista') === 'revista' ? EDITORIAL_STATES : CONGRESS_STATES
  const canDelete = (s: Partial<Submission>) => manage || s.created_by === profile?.id

  return (
    <>
      <div className="row" style={{ marginBottom: 18 }}>
        <p className="muted small" style={{ flex: 1 }}>Manuscritos en revista y resúmenes en congresos. El seguimiento avisa cuando toca revisar el portal o responder a revisores.</p>
        <button className="btn ghost sm" onClick={() => setEditing({ kind: 'revista', status: 'Por enviar', notes: '' })}><Icon name="plus" />Envío</button>
      </div>
      {list.length === 0 ? <Empty icon="send">Sin envíos registrados</Empty> : (
        <div className="stack stagger">
          {list.map((s) => (
            <button key={s.id} className="card link submission" onClick={() => setEditing(s)}>
              <div className="row wrap" style={{ gap: 6 }}>
                <span className="chip outline">{s.kind === 'revista' ? 'Revista' : 'Congreso'}</span>
                <span className={`chip ${STATUS_CHIP[s.status] ?? 'outline'}`}>{s.status}</span>
                {s.response_due && (s.status === 'Cambios mayores' || s.status === 'Cambios menores') && <Deadline date={s.response_due} />}
              </div>
              <div className="strong" style={{ marginTop: 8 }}>{s.venue}</div>
              <div className="small muted">
                {[s.submitted_on && `Enviado ${fmtDate(s.submitted_on)}`, s.status_date && `estado desde ${fmtDate(s.status_date)}`, s.external_id && `ID ${s.external_id}`, s.event_date && s.kind === 'congreso' && `se presenta ${fmtDate(s.event_date)}`].filter(Boolean).join(', ')}
              </div>
              {s.history.length > 1 && (
                <div className="history">
                  {s.history.map((h, i) => <span key={i}>{h.status} <em>{fmtDate(h.date, { day: 'numeric', month: 'short' })}</em></span>)}
                </div>
              )}
            </button>
          ))}
        </div>
      )}

      {editing && (
        <Modal title={editing.id ? 'Editar envío' : 'Nuevo envío'} onClose={() => setEditing(null)} footer={<>
          {editing.id && canDelete(editing) && <button className="btn danger" onClick={remove} style={{ marginRight: 'auto' }}>Eliminar</button>}
          <button className="btn ghost" onClick={() => setEditing(null)}>Cancelar</button>
          <button className="btn primary" form="sub-form" disabled={!editing.venue?.trim()}>Guardar</button>
        </>}>
          <form id="sub-form" onSubmit={save} className="form-grid">
            <Field label="Tipo" full group>
              <Segmented value={editing.kind ?? 'revista'} options={[{ value: 'revista', label: 'Revista' }, { value: 'congreso', label: 'Congreso' }]}
                onChange={(kind) => setEditing({ ...editing, kind, status: 'Por enviar' })} />
            </Field>
            {editing.kind === 'congreso' ? (
              <Field label="Congreso" required>
                <select className="select" value={editing.congress_id ?? ''} onChange={(e) => pickCongress(e.target.value)}>
                  <option value="">Otro</option>
                  {congresses.filter((c) => (daysUntil(c.end_date ?? c.start_date) ?? 0) >= -60 || c.id === editing.congress_id).map((c) => <option key={c.id} value={c.id}>{c.acronym ?? c.name}</option>)}
                </select>
              </Field>
            ) : null}
            <Field label={editing.kind === 'congreso' ? 'Nombre del evento' : 'Revista'} required>
              <input className="input" value={editing.venue ?? ''} onChange={(e) => setEditing({ ...editing, venue: e.target.value })} />
            </Field>
            <Field label="Estado">
              <select className="select" value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value as SubmissionStatus, status_date: '' })}>
                {states.map((s) => <option key={s}>{s}</option>)}
              </select>
            </Field>
            <Field label="Fecha de envío">
              <input className="input" type="date" value={editing.submitted_on ?? ''} onChange={(e) => setEditing({ ...editing, submitted_on: e.target.value })} />
            </Field>
            <Field label={editing.kind === 'congreso' ? 'Número de resumen' : 'Número de manuscrito'}>
              <input className="input" value={editing.external_id ?? ''} onChange={(e) => setEditing({ ...editing, external_id: e.target.value })} />
            </Field>
            {(editing.status === 'Cambios mayores' || editing.status === 'Cambios menores') && (
              <Field label="Fecha límite para responder">
                <input className="input" type="date" value={editing.response_due ?? ''} onChange={(e) => setEditing({ ...editing, response_due: e.target.value })} />
              </Field>
            )}
            {editing.kind === 'congreso' && <>
              <Field label="Formato">
                <select className="select" value={editing.format ?? ''} onChange={(e) => setEditing({ ...editing, format: (e.target.value || null) as Submission['format'] })}>
                  <option value="">Por definir</option><option>Cartel</option><option>Oral</option><option>Video</option>
                </select>
              </Field>
              <Field label="Fecha de presentación">
                <input className="input" type="date" value={editing.event_date ?? ''} onChange={(e) => setEditing({ ...editing, event_date: e.target.value })} />
              </Field>
            </>}
            {editing.kind !== 'congreso' && (
              <Field label="Siguiente opción si la rechazan" full>
                <input className="input" value={editing.alternatives ?? ''} onChange={(e) => setEditing({ ...editing, alternatives: e.target.value })} placeholder="Revista alternativa" />
              </Field>
            )}
            <Field label="Enlace al portal" full>
              <input className="input" type="url" value={editing.url ?? ''} onChange={(e) => setEditing({ ...editing, url: e.target.value })} placeholder="https://" />
            </Field>
            <Field label="Notas" full>
              <textarea className="textarea" rows={3} value={editing.notes ?? ''} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} />
            </Field>
          </form>
          {editing.url && <a href={editing.url} target="_blank" rel="noreferrer" className="small" style={{ display: 'inline-block', marginTop: 12 }}>Abrir portal</a>}
        </Modal>
      )}
    </>
  )
}
