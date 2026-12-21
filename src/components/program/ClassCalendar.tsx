import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { fileToBase64, ia } from '../../lib/ia'
import { extractFile } from '../../lib/extract'
import { canTeach, distributeClasses, type ClassPerson } from '../../lib/programs'
import { fmtDate } from '../../lib/format'
import type { ClassVideo, ProgramAvailability, ProgramClass } from '../../lib/types'
import { Field, Modal, useToast } from '../ui'
import { Icon } from '../Icon'
import { Link, useSearchParams } from 'react-router-dom'
import { ClassVideoModal, VideoChip } from './ClassVideo'
import { countdown } from '../../lib/classVideos'

export interface TeachPerson extends ClassPerson { name: string }
type Draft = Omit<ProgramClass, 'id' | 'program_id' | 'created_by' | 'created_at'> & { id?: string; include: boolean }
interface Read { date: string; start_time: string; end_time: string; title: string; doctor: string; place: string }

const hhmm = (t: string | null) => (t ? t.slice(0, 5) : '')
const okTime = (t: string) => (/^\d{2}:\d{2}$/.test(t) ? t : null)
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`

/** Calendario de clases del programa: el admin sube el calendario, SARA reparte y se publica. */
export default function ClassCalendar({ programId, admin, me, people, busy }: { programId: string; admin: boolean; me: string; people: TeachPerson[]; busy: ProgramAvailability[] }) {
  const toast = useToast()
  const [month, setMonth] = useState(monthKey(new Date()))
  const [classes, setClasses] = useState<ProgramClass[]>([])
  const [importing, setImporting] = useState(false)
  const [editing, setEditing] = useState<Partial<ProgramClass> | null>(null)
  const [videos, setVideos] = useState<Map<string, ClassVideo>>(new Map())
  const [exams, setExams] = useState<Map<string, { id: string; done: boolean }>>(new Map())
  const [params, setParams] = useSearchParams()
  const open = params.get('video')
  const setOpen = (id: string | null) => { const p = new URLSearchParams(params); if (id) p.set('video', id); else p.delete('video'); setParams(p, { replace: true }) }

  const load = async () => {
    const [{ data }, { data: vs }] = await Promise.all([
      supabase.from('program_classes').select('*').eq('program_id', programId).order('class_date').order('start_time'),
      supabase.from('class_videos').select('*').eq('program_id', programId),
    ])
    setClasses((data as ProgramClass[]) ?? [])
    setVideos(new Map(((vs as ClassVideo[]) ?? []).map((v) => [v.class_id, v])))
    // Exámenes abiertos que la persona aún no termina (sin la migración del examen, nada).
    if (!admin) {
      const { data: ex } = await supabase.from('exams').select('id, class_id, status, exam_attempts(finished_at, user_id)').eq('program_id', programId).eq('status', 'abierto')
      const rows = (ex ?? []) as { id: string; class_id: string | null; exam_attempts: { finished_at: string | null; user_id: string }[] }[]
      setExams(new Map(rows.filter((x) => x.class_id).map((x) => [x.class_id!, { id: x.id, done: x.exam_attempts.some((a) => a.user_id === me && a.finished_at) }])))
    }
  }
  useEffect(() => { load() }, [programId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const ch = supabase.channel(`class_videos:${programId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'class_videos', filter: `program_id=eq.${programId}` }, () => load())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [programId]) // eslint-disable-line react-hooks/exhaustive-deps
  // Si el aviso trae una clase de otro mes, se abre ese mes.
  useEffect(() => { const c = classes.find((x) => x.id === open); if (c && !c.class_date.startsWith(month)) setMonth(c.class_date.slice(0, 7)) }, [open, classes.length]) // eslint-disable-line react-hooks/exhaustive-deps
  const openClass = classes.find((c) => c.id === open)
  const overdue = admin ? classes.filter((c) => c.presenter_id && (videos.get(c.id)?.status ?? 'pendiente') === 'pendiente' && c.class_date >= new Date().toISOString().slice(0, 10) && countdown(c.class_date).tone === 'late') : []
  const toReview = admin ? classes.filter((c) => videos.get(c.id)?.status === 'revision') : []

  const name = (id: string | null) => people.find((p) => p.id === id)?.name ?? ''
  const list = classes.filter((c) => c.class_date.startsWith(month))
  const pool = people.filter(canTeach)
  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const c of list) if (c.presenter_id) m.set(c.presenter_id, (m.get(c.presenter_id) ?? 0) + 1)
    return m
  }, [list])
  const mine = classes.filter((c) => c.presenter_id === me && c.class_date >= new Date().toISOString().slice(0, 10))

  const redistribute = async () => {
    const pending = list.filter((c) => !c.presenter_id)
    if (!pending.length) { toast('Todas las clases del mes ya tienen quien presente'); return }
    const out = distributeClasses(list, pool, busy)
    const changed = out.filter((c, i) => c.presenter_id && !list[i].presenter_id)
    for (const c of changed) await supabase.from('program_classes').update({ presenter_id: c.presenter_id }).eq('id', c.id)
    toast(changed.length ? `${changed.length} clases repartidas; a cada quien le llegó a su agenda` : 'No hay residentes disponibles para esas fechas')
    load()
  }
  const setPresenter = async (c: ProgramClass, uid: string) => {
    const { error } = await supabase.from('program_classes').update({ presenter_id: uid || null }).eq('id', c.id)
    if (error) toast(error.message); else load()
  }
  const remove = async (c: ProgramClass) => {
    if (!confirm(`¿Eliminar la clase ${c.title}? Se quita de la agenda de quien presenta y podrás restaurarla desde Eliminados.`)) return
    await supabase.from('program_classes').delete().eq('id', c.id)
    load()
  }
  const saveOne = async () => {
    if (!editing?.title?.trim() || !editing.class_date) return
    const row = {
      program_id: programId, class_date: editing.class_date, start_time: okTime(hhmm(editing.start_time ?? null)), end_time: okTime(hhmm(editing.end_time ?? null)),
      title: editing.title.trim(), doctor: (editing.doctor ?? '').trim(), place: (editing.place ?? '').trim(), presenter_id: editing.presenter_id || null,
    }
    const { error } = editing.id ? await supabase.from('program_classes').update(row).eq('id', editing.id) : await supabase.from('program_classes').insert(row)
    if (error) toast(error.message); else { setEditing(null); load() }
  }

  return (
    <div className="stack" style={{ gap: 20 }}>
      {mine.length > 0 && (
        <section className="card">
          <div className="eyebrow" style={{ marginBottom: 8 }}>Te toca presentar</div>
          {mine.slice(0, 4).map((c) => {
            const st = videos.get(c.id)?.status ?? 'pendiente'
            return (
              <div key={c.id} className="list-row flat">
                <span style={{ flex: 1, minWidth: 0 }}><b>{c.title}</b><span className="tiny muted"> {fmtDate(c.class_date, { weekday: 'short', day: 'numeric', month: 'short' })}{c.start_time ? `, ${hhmm(c.start_time)}` : ''}{c.doctor ? `, con ${c.doctor}` : ''}</span></span>
                <VideoChip cls={c} video={videos.get(c.id)} />
                <button className={`btn sm ${st === 'pendiente' || st === 'correcciones' ? 'primary' : 'ghost'}`} onClick={() => setOpen(c.id)}>
                  {st === 'pendiente' ? <><Icon name="upload" />Subir video</> : st === 'correcciones' ? <><Icon name="upload" />Subir corrección</> : 'Ver video'}
                </button>
              </div>
            )
          })}
        </section>
      )}

      {(toReview.length > 0 || overdue.length > 0) && (
        <section className="card">
          <div className="eyebrow" style={{ marginBottom: 8 }}>Videos de clase</div>
          {toReview.map((c) => (
            <div key={c.id} className="list-row flat">
              <span style={{ flex: 1, minWidth: 0 }}><b>{c.title}</b><span className="tiny muted"> {name(c.presenter_id)}, versión {videos.get(c.id)?.version}</span></span>
              <span className="chip brand">En revisión</span>
              <button className="btn primary sm" onClick={() => setOpen(c.id)}>Revisar</button>
            </div>
          ))}
          {overdue.map((c) => (
            <div key={c.id} className="list-row flat">
              <span style={{ flex: 1, minWidth: 0 }}><b>{c.title}</b><span className="tiny muted"> {name(c.presenter_id)}, clase del {fmtDate(c.class_date, { day: 'numeric', month: 'short' })}</span></span>
              <VideoChip cls={c} video={videos.get(c.id)} />
            </div>
          ))}
        </section>
      )}

      <section>
        <div className="section-head">
          <h2>Clases</h2>
          <div className="row wrap">
            <input type="month" className="input sm" style={{ width: 'auto' }} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Mes" />
            {admin && <button className="btn quiet sm" onClick={() => setEditing({ class_date: `${month}-01` })}><Icon name="plus" />Clase</button>}
            {admin && list.some((c) => !c.presenter_id) && <button className="btn ghost sm" onClick={redistribute}>Repartir pendientes</button>}
            {admin && <button className="btn primary sm" onClick={() => setImporting(true)}><Icon name="upload" />Subir calendario</button>}
          </div>
        </div>
        {admin && (
          <p className="tiny muted" style={{ marginBottom: 10 }}>
            Reparto entre {pool.length} residentes: R1 y R2 por igual, R3 y R4 que quieren dar clases; no se asigna a quien está en rotación o vacaciones ese día.
            {pool.length > 0 && ` Este mes: ${pool.map((p) => `${p.name.split(' ')[0]} ${counts.get(p.id) ?? 0}`).join(', ')}.`}
          </p>
        )}
        {!list.length ? <p className="small muted">Sin clases en {new Date(`${month}-15T12:00:00`).toLocaleDateString('es-MX', { month: 'long' })}.</p> : (
          <div className="list">
            {list.map((c) => (
              <div key={c.id} className={`list-row class-row${c.presenter_id === me ? ' sel' : ''}`}>
                <div style={{ minWidth: 0 }}>
                  <div className="strong">{c.title}</div>
                  <div className="tiny muted">{[fmtDate(c.class_date, { weekday: 'short', day: 'numeric', month: 'short' }), c.start_time ? `${hhmm(c.start_time)}${c.end_time ? ` a ${hhmm(c.end_time)}` : ''}` : '', c.doctor ? `con ${c.doctor}` : '', c.place].filter(Boolean).join(', ')}</div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  {c.presenter_id && (admin || c.presenter_id === me || videos.get(c.id)?.status === 'publicado') && (
                    <button className="link-chip" onClick={() => setOpen(c.id)} aria-label="Video de la clase">
                      {videos.get(c.id)?.status === 'publicado' && c.presenter_id !== me && !admin ? <span className="chip ok"><Icon name="play" />Ver clase</span> : <VideoChip cls={c} video={videos.get(c.id)} />}
                    </button>
                  )}
                  {!admin && exams.get(c.id) && !exams.get(c.id)!.done && c.presenter_id !== me && (
                    <Link className="link-chip" to={`/examen/${exams.get(c.id)!.id}`}><span className="chip brand"><Icon name="quiz" />Examen</span></Link>
                  )}
                  {admin ? (
                    <select className="select sm" style={{ width: 'auto' }} value={c.presenter_id ?? ''} onChange={(e) => setPresenter(c, e.target.value)} aria-label="Presenta">
                      <option value="">Sin asignar</option>
                      {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.year ? `, R${p.year}` : ''}</option>)}
                    </select>
                  ) : <span className="small">{c.presenter_id ? name(c.presenter_id) : <span className="muted">Sin asignar</span>}</span>}
                  {admin && <button className="icon-btn sm" aria-label="Editar" onClick={() => setEditing(c)}><Icon name="edit" /></button>}
                  {admin && <button className="icon-btn sm" aria-label="Eliminar" onClick={() => remove(c)}><Icon name="trash" /></button>}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {editing && (
        <Modal title={editing.id ? 'Editar clase' : 'Nueva clase'} onClose={() => setEditing(null)}
          footer={<><button className="btn ghost" onClick={() => setEditing(null)}>Cancelar</button><button className="btn primary" disabled={!editing.title?.trim() || !editing.class_date} onClick={saveOne}>Guardar</button></>}>
          <div className="form-grid">
            <Field label="Tema" full><input className="input" autoFocus value={editing.title ?? ''} onChange={(e) => setEditing({ ...editing, title: e.target.value })} /></Field>
            <Field label="Fecha"><input type="date" className="input" value={editing.class_date ?? ''} onChange={(e) => setEditing({ ...editing, class_date: e.target.value })} /></Field>
            <Field label="Hora"><input type="time" className="input" value={hhmm(editing.start_time ?? null)} onChange={(e) => setEditing({ ...editing, start_time: e.target.value })} /></Field>
            <Field label="Médico"><input className="input" value={editing.doctor ?? ''} onChange={(e) => setEditing({ ...editing, doctor: e.target.value })} placeholder="Dr. Pérez" /></Field>
            <Field label="Lugar"><input className="input" value={editing.place ?? ''} onChange={(e) => setEditing({ ...editing, place: e.target.value })} /></Field>
            <Field label="Presenta" full>
              <select className="select" value={editing.presenter_id ?? ''} onChange={(e) => setEditing({ ...editing, presenter_id: e.target.value || null })}>
                <option value="">Sin asignar</option>
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.year ? `, R${p.year}` : ''}</option>)}
              </select>
            </Field>
          </div>
        </Modal>
      )}

      {openClass && (
        <ClassVideoModal cls={openClass} video={videos.get(openClass.id)} admin={admin} me={me} presenterName={name(openClass.presenter_id)}
          name={name} onClose={() => setOpen(null)} onChange={load} />
      )}

      {importing && <ClassImport programId={programId} month={month} people={people} pool={pool} busy={busy} existing={classes} onClose={() => setImporting(false)} onDone={(m) => { setMonth(m); load() }} />}
    </div>
  )
}

/** Sube el calendario de clases (PDF, Word o texto), lo lee con IA, reparte y publica. */
function ClassImport({ programId, month: initial, people, pool, busy, existing, onClose, onDone }: {
  programId: string; month: string; people: TeachPerson[]; pool: TeachPerson[]; busy: ProgramAvailability[]; existing: ProgramClass[]
  onClose: () => void; onDone: (month: string) => void
}) {
  const toast = useToast()
  const [file, setFile] = useState<File | null>(null)
  const [text, setText] = useState('')
  const [month, setMonth] = useState(initial)
  const [state, setState] = useState('')
  const [rows, setRows] = useState<Draft[] | null>(null)
  const [note, setNote] = useState('')

  const read = async () => {
    setState('Leyendo el calendario')
    let body: Record<string, unknown> = { month }
    if (file) {
      if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
        if (file.size > 16_000_000) { toast('El PDF pesa más de 16 MB'); setState(''); return }
        body = { ...body, pdf: await fileToBase64(file) }
      } else {
        const x = await extractFile(file)
        body = { ...body, text: x.pages.map((p) => p.text).join('\n') }
      }
    } else body = { ...body, text }
    setState('El asistente está identificando fechas, temas y médicos')
    const r = await ia<{ items: Read[]; notes: string }>('classes', body)
    setState('')
    if (r.error !== undefined) { toast(r.error); return }
    setNote(r.data.notes)
    const drafts: Draft[] = r.data.items.filter((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.date) && e.title.trim()).map((e) => ({
      class_date: e.date, start_time: okTime(e.start_time), end_time: okTime(e.end_time), title: e.title.trim().slice(0, 300),
      doctor: e.doctor.trim().slice(0, 200), place: e.place.trim().slice(0, 200), presenter_id: null, include: true,
    }))
    // El reparto toma en cuenta lo que ya tienen asignado en los mismos meses.
    const months = new Set(drafts.map((d) => d.class_date.slice(0, 7)))
    const prior = existing.filter((c) => months.has(c.class_date.slice(0, 7)))
    const all = distributeClasses([...prior.map((c) => ({ ...c, include: false })), ...drafts] as Draft[], pool, busy)
    setRows(all.slice(prior.length))
  }

  const reshuffle = () => setRows((rs) => rs && distributeClasses(rs.map((r) => ({ ...r, presenter_id: null })), pool, busy))
  const set = (i: number, p: Partial<Draft>) => setRows((rs) => rs!.map((r, k) => (k === i ? { ...r, ...p } : r)))

  const save = async () => {
    const list = (rows ?? []).filter((r) => r.include)
    setState('Publicando')
    const { error } = await supabase.from('program_classes').insert(list.map(({ include: _i, id: _id, ...r }) => ({ ...r, program_id: programId })))
    setState('')
    if (error) { toast(error.message); return }
    toast(`${list.length} clases publicadas; a quien presenta le aparecen en su agenda`)
    onDone(list[0]?.class_date.slice(0, 7) ?? month)
    onClose()
  }

  const counts = new Map<string, number>()
  for (const r of rows ?? []) if (r.include && r.presenter_id) counts.set(r.presenter_id, (counts.get(r.presenter_id) ?? 0) + 1)

  return (
    <Modal title="Subir calendario de clases" wide onClose={onClose}
      footer={rows
        ? <><button className="btn ghost" onClick={() => setRows(null)}>Atrás</button><button className="btn ghost" onClick={reshuffle}>Repartir de nuevo</button><button className="btn primary" disabled={!!state || !rows.some((r) => r.include)} onClick={save}>{state || `Publicar ${rows.filter((r) => r.include).length}`}</button></>
        : <><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={!!state || (!file && !text.trim())} onClick={read}>{state || 'Leer'}</button></>}>
      {!rows ? (
        <div className="stack">
          <label className={`dropzone${file ? ' busy' : ''}`}>
            <Icon name="upload" />
            <span>{file ? file.name : 'Sube el calendario de clases con los médicos (PDF, Word o texto)'}</span>
            <input type="file" accept=".pdf,.docx,.txt" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          {!file && <Field label="O pégalo aquí" full><textarea className="textarea" rows={5} value={text} onChange={(e) => setText(e.target.value)} /></Field>}
          <Field label="Mes del calendario"><input type="month" className="input" value={month} onChange={(e) => setMonth(e.target.value)} /></Field>
          <p className="tiny muted">SARA reparte las clases entre {pool.length} residentes (R1 y R2 por igual; R3 y R4 que aceptaron dar clases), sin asignar a quien registró rotación o vacaciones esa fecha. Revisarás todo antes de publicar.</p>
        </div>
      ) : (
        <>
          {note && <p className="note small" style={{ marginBottom: 12 }}>{note}</p>}
          {pool.length > 0 && <p className="small" style={{ marginBottom: 10 }}>Reparto: {pool.map((p) => `${p.name.split(' ')[0]} ${counts.get(p.id) ?? 0}`).join(', ')}.</p>}
          {!pool.length && <p className="small" style={{ marginBottom: 10 }}>No hay R1 ni R2 en el programa, ni R3 o R4 que quieran dar clases; asigna a mano.</p>}
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th /><th>Fecha</th><th>Hora</th><th>Tema</th><th>Médico</th><th>Presenta</th></tr></thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className={r.include ? '' : 'dim'}>
                    <td><input type="checkbox" checked={r.include} onChange={(e) => set(i, { include: e.target.checked })} /></td>
                    <td><input type="date" className="input sm" value={r.class_date} onChange={(e) => set(i, { class_date: e.target.value })} /></td>
                    <td className="small">{hhmm(r.start_time)}</td>
                    <td><input className="input sm" value={r.title} onChange={(e) => set(i, { title: e.target.value })} /></td>
                    <td><input className="input sm" value={r.doctor} onChange={(e) => set(i, { doctor: e.target.value })} /></td>
                    <td>
                      <select className="select sm" value={r.presenter_id ?? ''} onChange={(e) => set(i, { presenter_id: e.target.value || null })}>
                        <option value="">Sin asignar</option>
                        {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                      </select>
                    </td>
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
