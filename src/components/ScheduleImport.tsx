import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { fileToBase64, ia } from '../lib/ia'
import { extractFile } from '../lib/extract'
import { Field, Modal, useToast } from './ui'
import { Icon } from './Icon'

interface Entry { person: string; date: string; start_time: string; end_time: string; kind: 'guardia' | 'clase' | 'otro'; title: string; notes: string }
interface Row extends Entry { user_id: string; include: boolean }
export interface SchedulePerson { id: string; full_name: string }

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/\b(dr|dra|r[1-6]|mc|mip)\b\.?/g, ' ').replace(/[^a-zñ ]/g, ' ').split(/\s+/).filter((t) => t.length > 1)

/** Empata un nombre escrito en un rol (apellidos, iniciales) con una persona registrada. */
export function matchPerson(name: string, people: SchedulePerson[]) {
  const a = norm(name)
  if (!a.length) return ''
  let best = '', score = 0
  for (const p of people) {
    const b = norm(p.full_name)
    let s = 0
    for (const t of a) {
      if (b.includes(t)) s += 1
      else if (t.length <= 2 && b.some((x) => x.startsWith(t[0]))) s += 0.3
    }
    const r = s / a.length
    if (r > score) { score = r; best = p.id }
  }
  return score >= 0.5 ? best : ''
}

/** Lee un PDF o texto con guardias o clases, encuentra a cada persona y crea sus pendientes. */
export default function ScheduleImport({ people, onClose, onDone }: { people: SchedulePerson[]; onClose: () => void; onDone?: (n: number) => void }) {
  const toast = useToast()
  const [file, setFile] = useState<File | null>(null)
  const [text, setText] = useState('')
  const [month, setMonth] = useState(new Date().toISOString().slice(0, 7))
  const [hint, setHint] = useState('')
  const [busy, setBusy] = useState('')
  const [rows, setRows] = useState<Row[] | null>(null)
  const [note, setNote] = useState('')

  const read = async () => {
    setBusy('Leyendo el documento')
    let body: Record<string, unknown> = { people: people.map((p) => p.full_name), month, hint }
    if (file) {
      if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
        if (file.size > 16_000_000) { toast('El PDF pesa más de 16 MB'); setBusy(''); return }
        body = { ...body, pdf: await fileToBase64(file) }
      } else {
        const x = await extractFile(file)
        body = { ...body, text: x.pages.map((p) => p.text).join('\n') }
      }
    } else body = { ...body, text }
    setBusy('El asistente está identificando fechas y personas')
    const r = await ia<{ entries: Entry[]; notes: string }>('schedule', body)
    setBusy('')
    if (r.error !== undefined) { toast(r.error); return }
    setNote(r.data.notes)
    setRows(r.data.entries.filter((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.date)).map((e) => {
      const user_id = matchPerson(e.person, people)
      return { ...e, user_id, include: !!user_id }
    }))
  }

  const save = async () => {
    const list = (rows ?? []).filter((r) => r.include && r.user_id)
    setBusy('Guardando')
    const { error } = await supabase.from('agenda_items').insert(list.map((r) => ({
      user_id: r.user_id,
      category: r.kind === 'guardia' ? 'guardia' : r.kind === 'clase' ? 'clase' : 'dia',
      title: (r.title || (r.kind === 'guardia' ? 'Guardia' : 'Clase')).slice(0, 300),
      notes: [r.end_time ? `Hasta ${r.end_time}` : '', r.notes].filter(Boolean).join('. ').slice(0, 2000),
      due_date: r.date,
      due_time: /^\d{2}:\d{2}$/.test(r.start_time) ? r.start_time : null,
    })))
    setBusy('')
    if (error) { toast(error.message); return }
    toast(`${list.length} pendientes asignados; cada persona los verá en su agenda y resumen semanal`)
    onDone?.(list.length)
    onClose()
  }

  const set = (i: number, p: Partial<Row>) => setRows((rs) => rs!.map((r, k) => (k === i ? { ...r, ...p } : r)))
  const unmatched = (rows ?? []).filter((r) => !r.user_id).length

  return (
    <Modal title="Importar guardias o clases" wide onClose={onClose}
      footer={rows
        ? <><button className="btn ghost" onClick={() => setRows(null)}>Atrás</button><button className="btn primary" disabled={!!busy || !rows.some((r) => r.include && r.user_id)} onClick={save}>{busy || `Asignar ${rows.filter((r) => r.include && r.user_id).length}`}</button></>
        : <><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={!!busy || (!file && !text.trim())} onClick={read}>{busy || 'Leer'}</button></>}>
      {!rows ? (
        <div className="stack">
          <label className={`dropzone${file ? ' busy' : ''}`}>
            <Icon name="upload" />
            <span>{file ? file.name : 'Sube el rol de guardias o el calendario de clases (PDF, Word o texto)'}</span>
            <input type="file" accept=".pdf,.docx,.txt" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          {!file && <Field label="O pégalo aquí" full><textarea className="textarea" rows={5} value={text} onChange={(e) => setText(e.target.value)} /></Field>}
          <div className="form-grid">
            <Field label="Mes del documento"><input type="month" className="input" value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
            <Field label="Indicaciones" hint="Opcional"><input className="input" value={hint} onChange={(e) => setHint(e.target.value)} placeholder="Las guardias A son de 20:00 a 08:00" /></Field>
          </div>
          <p className="tiny muted">Se busca a {people.length} personas por nombre o apellidos. Revisarás todo antes de asignarlo.</p>
        </div>
      ) : (
        <>
          {note && <p className="note small" style={{ marginBottom: 12 }}>{note}</p>}
          {unmatched > 0 && <p className="small" style={{ marginBottom: 10 }}>{unmatched} filas sin persona identificada; elige a quién corresponden o déjalas fuera.</p>}
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th /><th>En el documento</th><th>Persona</th><th>Fecha</th><th>Hora</th><th>Tipo</th><th>Título</th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className={r.include ? '' : 'dim'}>
                    <td><input type="checkbox" checked={r.include} onChange={(e) => set(i, { include: e.target.checked })} /></td>
                    <td className="small">{r.person}</td>
                    <td>
                      <select className="select sm" value={r.user_id} onChange={(e) => set(i, { user_id: e.target.value, include: !!e.target.value })}>
                        <option value="">Sin identificar</option>
                        {people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                      </select>
                    </td>
                    <td><input type="date" className="input sm" value={r.date} onChange={(e) => set(i, { date: e.target.value })} /></td>
                    <td className="small">{r.start_time}{r.end_time ? ` a ${r.end_time}` : ''}</td>
                    <td><select className="select sm" value={r.kind} onChange={(e) => set(i, { kind: e.target.value as Row['kind'] })}><option value="guardia">Guardia</option><option value="clase">Clase</option><option value="otro">Otro</option></select></td>
                    <td><input className="input sm" value={r.title} onChange={(e) => set(i, { title: e.target.value })} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Modal>
  )
}
