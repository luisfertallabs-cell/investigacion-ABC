import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { streamFunction } from '../lib/advisor'
import { useDirectory } from '../lib/directory'
import { NOTE_KINDS, noteLabel } from '../lib/catalog'
import { fmtDate, isoDate, today } from '../lib/format'
import type { ClinicalNote, Group, NoteKind, Patient } from '../lib/types'
import { Empty, Field, Modal, Skeleton, useToast } from '../components/ui'
import { Markdown } from '../components/Markdown'
import { Icon } from '../components/Icon'
import { PatientFields, stayDay, type PatientForm } from './Patients'

interface Img { media_type: string; data: string; url: string }

/** Reduce la foto a 1568 px por lado (lo que el modelo aprovecha) y la pasa a JPEG. */
function loadImage(file: File): Promise<Img> {
  return new Promise((resolve, reject) => {
    const src = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, 1568 / Math.max(img.width, img.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(img.width * scale)
      canvas.height = Math.round(img.height * scale)
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(src)
      const url = canvas.toDataURL('image/jpeg', 0.85)
      resolve({ media_type: 'image/jpeg', data: url.split(',')[1], url })
    }
    img.onerror = () => { URL.revokeObjectURL(src); reject(new Error('Imagen no válida')) }
    img.src = src
  })
}

const identity = (p: Patient) => [p.full_name, p.ish ? `ISH ${p.ish}` : '', p.bed ? `Cama ${p.bed}` : '', p.age != null ? `${p.age} años` : '', p.sex === 'F' ? 'femenino' : p.sex === 'M' ? 'masculino' : ''].filter(Boolean).join(', ')

/** Texto plano para pegar en el sistema del hospital. */
const plain = (md: string) => md.replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#+\s*/gm, '').replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1 ($2)')

function suggestKind(notes: ClinicalNote[]): NoteKind {
  if (!notes.length) return 'urgencias'
  if (!notes.some((n) => n.kind === 'ingreso') && notes.some((n) => n.kind === 'urgencias')) return 'ingreso'
  return 'evolucion'
}

export default function PatientDetail() {
  const { id } = useParams() as { id: string }
  const nav = useNavigate()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const { profile } = useAuth()
  const people = useDirectory()
  const [patient, setPatient] = useState<Patient | null | undefined>(undefined)
  const [notes, setNotes] = useState<ClinicalNote[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [editingNote, setEditingNote] = useState<ClinicalNote | null>(null)
  const [editingPatient, setEditingPatient] = useState<(PatientForm & { group_id: string | null }) | null>(null)
  const [groups, setGroups] = useState<Group[]>([])

  // Composición
  const [kind, setKind] = useState<NoteKind>('evolucion')
  const [noteDate, setNoteDate] = useState(isoDate(today()))
  const [text, setText] = useState('')
  const [images, setImages] = useState<Img[]>([])
  const [draft, setDraft] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const abort = useRef<AbortController | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  async function load() {
    const [{ data: p }, { data: ns }] = await Promise.all([
      supabase.from('patients').select('*').eq('id', id).maybeSingle(),
      supabase.from('clinical_notes').select('*').eq('patient_id', id).order('note_date', { ascending: false }).order('created_at', { ascending: false }),
    ])
    setPatient(p as Patient | null)
    const list = (ns as ClinicalNote[]) ?? []
    setNotes(list)
    return list
  }

  useEffect(() => {
    load().then((list) => { setKind(suggestKind(list)); setOpen(list[0]?.id ?? null) })
    return () => abort.current?.abort()
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  const name = (uid: string | null) => people.find((p) => p.id === uid)?.full_name ?? ''
  const owner = patient?.user_id === profile?.id

  async function addFiles(files: FileList | null) {
    if (!files) return
    const room = 6 - images.length
    const list = [...files].filter((f) => f.type.startsWith('image/')).slice(0, room)
    if (files.length > room) toast('Máximo 6 imágenes por nota')
    try {
      const loaded = await Promise.all(list.map(loadImage))
      setImages((all) => [...all, ...loaded])
    } catch {
      toast('No se pudo leer una imagen')
    }
    if (fileRef.current) fileRef.current.value = ''
  }

  async function generate(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true); setDraft(''); setStatus('Enviando')
    const ctrl = new AbortController()
    abort.current = ctrl
    let failed = false
    await streamFunction('notas', {
      patient_id: id, kind, note_date: noteDate, text,
      images: images.map(({ media_type, data }) => ({ media_type, data })),
    }, (ev) => {
      if (ev.type === 'status') setStatus(ev.text)
      else if (ev.type === 'delta') { setStatus(''); setDraft((d) => d + ev.text) }
      else if (ev.type === 'note') setOpen(ev.id)
      else if (ev.type === 'error') { failed = true; toast(ev.message) }
    }, ctrl.signal)
    if (ctrl.signal.aborted) return
    setBusy(false); setStatus('')
    if (!failed) {
      setText(''); setImages([]); setDraft('')
      const list = await load()
      setKind(suggestKind(list))
      toast('Nota guardada en el expediente')
    }
  }

  async function copy(n: ClinicalNote) {
    const header = `${identity(patient!)}\n${noteLabel(n.kind)}, ${fmtDate(n.note_date)}\n\n`
    try { await navigator.clipboard.writeText(header + plain(n.content)); toast('Nota copiada') } catch { toast('No se pudo copiar') }
  }

  async function saveNote(e: FormEvent) {
    e.preventDefault()
    if (!editingNote) return
    const { error } = await supabase.from('clinical_notes').update({ content: editingNote.content, note_date: editingNote.note_date, kind: editingNote.kind }).eq('id', editingNote.id)
    if (error) return toast(error.message)
    setEditingNote(null); load()
  }

  async function removeNote() {
    if (!editingNote || !confirm('¿Eliminar esta nota del expediente? Se puede restaurar en Eliminados durante 30 días.')) return
    await supabase.from('clinical_notes').delete().eq('id', editingNote.id)
    setEditingNote(null); load()
  }

  async function openPatientEdit() {
    if (!patient) return
    const { full_name, ish, bed, age, sex, admission_date, diagnosis, group_id } = patient
    setEditingPatient({ full_name, ish, bed, age, sex, admission_date, diagnosis, group_id })
    if (owner && profile) {
      const { data: gm } = await supabase.from('group_members').select('group_id').eq('user_id', profile.id)
      const ids = ((gm as { group_id: string }[]) ?? []).map((g) => g.group_id)
      if (ids.length) {
        const { data } = await supabase.from('groups').select('*').in('id', ids).order('name')
        setGroups((data as Group[]) ?? [])
      }
    }
  }

  async function savePatient(e: FormEvent) {
    e.preventDefault()
    if (!editingPatient?.full_name.trim()) return
    const payload: Partial<Patient> = {
      full_name: editingPatient.full_name.trim(), ish: editingPatient.ish?.trim() || null, bed: editingPatient.bed?.trim() || null,
      age: editingPatient.age, sex: editingPatient.sex, admission_date: editingPatient.admission_date, diagnosis: editingPatient.diagnosis.trim(),
    }
    if (owner) payload.group_id = editingPatient.group_id
    const { error } = await supabase.from('patients').update(payload).eq('id', id)
    if (error) return toast(error.message)
    setEditingPatient(null); load()
  }

  async function removePatient() {
    if (!confirm('¿Eliminar al paciente y todo su expediente? Se puede restaurar en Eliminados durante 30 días.')) return
    await supabase.from('patients').delete().eq('id', id)
    nav('/pacientes')
  }

  async function toggleDischarge() {
    if (!patient) return
    const discharging = patient.status === 'activo'
    if (discharging && !confirm('¿Registrar el egreso con fecha de hoy?')) return
    const { error } = await supabase.from('patients').update(discharging
      ? { status: 'egresado', discharge_date: isoDate(today()) }
      : { status: 'activo', discharge_date: null }).eq('id', id)
    if (error) return toast(error.message)
    load()
  }

  if (patient === undefined) return <Skeleton h={100} n={3} />
  if (!patient) return <div className="empty">Paciente no disponible. <Link to="/pacientes">Volver</Link></div>

  const day = stayDay(patient)

  if (params.get('v') === 'expediente') {
    const chrono = [...notes].reverse()
    return (
      <div className="expediente">
        <div className="row no-print" style={{ marginBottom: 20 }}>
          <button className="btn quiet sm" onClick={() => setParams({}, { replace: true })} style={{ marginLeft: -10 }}><Icon name="back" />Volver</button>
          <span className="spacer" />
          <button className="btn primary sm" onClick={() => window.print()}><Icon name="print" />Imprimir o guardar PDF</button>
        </div>
        <header className="exp-head">
          <div className="tiny muted">Centro Médico ABC, Departamento de Cirugía</div>
          <h1>Expediente clínico</h1>
          <div className="strong">{identity(patient)}</div>
          <div className="small muted">
            {[patient.admission_date ? `Ingreso ${fmtDate(patient.admission_date)}` : '', patient.discharge_date ? `egreso ${fmtDate(patient.discharge_date)}` : '', patient.diagnosis].filter(Boolean).join(', ')}
          </div>
        </header>
        {chrono.length === 0 ? <Empty icon="clipboard">Sin notas</Empty> : chrono.map((n) => (
          <article key={n.id} className="exp-note">
            <div className="exp-note-head">
              <span className="strong">{noteLabel(n.kind)}, {fmtDate(n.note_date)}</span>
              <span className="small muted">{patient.full_name}{patient.ish ? `, ISH ${patient.ish}` : ''}</span>
            </div>
            <Markdown text={n.content} />
            {name(n.created_by) && <div className="small muted exp-sign">Elaboró: {name(n.created_by)}</div>}
          </article>
        ))}
      </div>
    )
  }

  const hint = NOTE_KINDS.find((k) => k.value === kind)?.hint
  const canGenerate = !!text.trim() || images.length > 0 || (kind === 'ingreso' && notes.some((n) => n.kind === 'urgencias'))

  return (
    <>
      <div className="page-head">
        <div style={{ minWidth: 0, flex: 1 }}>
          <Link to="/pacientes" className="btn quiet sm" style={{ marginLeft: -10, marginBottom: 8 }}><Icon name="back" />Pacientes</Link>
          <div className="row wrap" style={{ gap: 6, marginBottom: 10 }}>
            {patient.bed && <span className="chip brand">Cama {patient.bed}</span>}
            {day && <span className="chip outline">Día {day} de estancia</span>}
            {patient.status === 'egresado' && <span className="chip">Egresado</span>}
            {patient.group_id && <span className="chip outline">Compartido</span>}
          </div>
          <h1>{patient.full_name}</h1>
          <div className="muted small" style={{ marginTop: 6 }}>
            {[patient.ish ? `ISH ${patient.ish}` : '', patient.age != null ? `${patient.age} años` : '', patient.sex === 'F' ? 'Femenino' : patient.sex === 'M' ? 'Masculino' : '', patient.diagnosis].filter(Boolean).join(', ')}
          </div>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <button className="btn ghost sm" onClick={openPatientEdit}><Icon name="edit" />Datos</button>
          <button className="btn ghost sm" onClick={toggleDischarge}>{patient.status === 'activo' ? 'Egreso' : 'Reingreso'}</button>
          <button className="btn primary sm" onClick={() => setParams({ v: 'expediente' })}><Icon name="clipboard" />Expediente</button>
        </div>
      </div>

      <form className="card composer-note" onSubmit={generate}>
        <div className="segmented" style={{ marginBottom: 12 }}>
          {NOTE_KINDS.map((k) => (
            <button type="button" key={k.value} className={kind === k.value ? 'on' : ''} onClick={() => setKind(k.value)}>{k.label}</button>
          ))}
        </div>
        <textarea
          className="textarea" rows={6} value={text} onChange={(e) => setText(e.target.value)}
          placeholder="Escribe o pega lo de hoy como me lo dictarías: signos, drenajes, laboratorios, exploración, plan"
        />
        {hint && <div className="tiny muted" style={{ marginTop: 6 }}>{hint}</div>}
        {images.length > 0 && (
          <div className="thumbs">
            {images.map((im, i) => (
              <div key={i} className="thumb">
                <img src={im.url} alt="" />
                <button type="button" className="icon-btn" onClick={() => setImages(images.filter((_, j) => j !== i))} aria-label="Quitar imagen"><Icon name="x" size={14} /></button>
              </div>
            ))}
          </div>
        )}
        <div className="row wrap" style={{ marginTop: 12 }}>
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => addFiles(e.target.files)} />
          <button type="button" className="btn ghost sm" onClick={() => fileRef.current?.click()} disabled={images.length >= 6}><Icon name="image" />Imagen</button>
          <input className="input" type="date" value={noteDate} onChange={(e) => setNoteDate(e.target.value)} style={{ width: 'auto' }} aria-label="Fecha de la nota" />
          <span className="spacer" />
          {busy
            ? <button type="button" className="btn ghost sm" onClick={() => { abort.current?.abort(); setBusy(false); setStatus('') }}>Detener</button>
            : <button className="btn primary" disabled={!canGenerate}>Generar nota</button>}
        </div>
        {images.length > 0 && <div className="tiny muted" style={{ marginTop: 8 }}>Si la foto muestra nombre o datos del paciente, recórtala antes de adjuntarla.</div>}
      </form>

      {(busy || draft) && (
        <div className="card note-draft">
          {status && <div className="small muted thinking">{status}</div>}
          {draft && <Markdown text={draft} />}
        </div>
      )}

      <div className="section-head" style={{ marginTop: 28 }}>
        <h2>Notas</h2>
        <span className="muted small">{notes.length}</span>
      </div>
      {notes.length === 0 ? <Empty icon="clipboard">Aún no hay notas. La primera suele ser la de urgencias.</Empty> : (
        <div className="stack stagger">
          {notes.map((n) => {
            const expanded = open === n.id
            return (
              <div key={n.id} className={`card note-card${expanded ? ' open' : ''}`}>
                <div className="row" style={{ cursor: 'pointer' }} onClick={() => setOpen(expanded ? null : n.id)}>
                  <span className={`chip note-${n.kind}`}>{noteLabel(n.kind)}</span>
                  <span className="strong">{fmtDate(n.note_date)}</span>
                  <span className="small muted clamp" style={{ flex: 1 }}>{[n.images ? `${n.images} ${n.images === 1 ? 'imagen' : 'imágenes'}` : '', name(n.created_by)].filter(Boolean).join(', ')}</span>
                  <button className="icon-btn" onClick={(e) => { e.stopPropagation(); copy(n) }} aria-label="Copiar"><Icon name="copy" /></button>
                  {n.created_by === profile?.id && (
                    <button className="icon-btn" onClick={(e) => { e.stopPropagation(); setEditingNote(n) }} aria-label="Editar"><Icon name="edit" /></button>
                  )}
                  <Icon name={expanded ? 'up' : 'down'} size={16} />
                </div>
                {expanded && <div className="note-body"><Markdown text={n.content} /></div>}
              </div>
            )
          })}
        </div>
      )}

      {editingNote && (
        <Modal wide title={`${noteLabel(editingNote.kind)}, ${fmtDate(editingNote.note_date)}`} onClose={() => setEditingNote(null)} footer={<>
          <button className="btn danger" onClick={removeNote} style={{ marginRight: 'auto' }}>Eliminar</button>
          <button className="btn ghost" onClick={() => setEditingNote(null)}>Cancelar</button>
          <button className="btn primary" form="note-form">Guardar</button>
        </>}>
          <form id="note-form" onSubmit={saveNote} className="form-grid">
            <Field label="Tipo">
              <select className="select" value={editingNote.kind} onChange={(e) => setEditingNote({ ...editingNote, kind: e.target.value as NoteKind })}>
                {NOTE_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </select>
            </Field>
            <Field label="Fecha">
              <input className="input" type="date" value={editingNote.note_date} onChange={(e) => setEditingNote({ ...editingNote, note_date: e.target.value })} />
            </Field>
            <Field label="Nota" full>
              <textarea className="textarea mono" rows={18} value={editingNote.content} onChange={(e) => setEditingNote({ ...editingNote, content: e.target.value })} />
            </Field>
          </form>
        </Modal>
      )}

      {editingPatient && (
        <Modal title="Datos del paciente" onClose={() => setEditingPatient(null)} footer={<>
          {owner && <button className="btn danger" onClick={removePatient} style={{ marginRight: 'auto' }}>Eliminar</button>}
          <button className="btn ghost" onClick={() => setEditingPatient(null)}>Cancelar</button>
          <button className="btn primary" form="patient-edit" disabled={!editingPatient.full_name.trim()}>Guardar</button>
        </>}>
          <form id="patient-edit" onSubmit={savePatient} className="form-grid">
            <PatientFields form={editingPatient} set={(p) => setEditingPatient({ ...editingPatient, ...p })} />
            {owner && (
              <Field label="Compartir con" hint="Los integrantes del grupo podrán ver el expediente y agregar notas" full>
                <select className="select" value={editingPatient.group_id ?? ''} onChange={(e) => setEditingPatient({ ...editingPatient, group_id: e.target.value || null })}>
                  <option value="">Nadie, solo yo</option>
                  {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </Field>
            )}
          </form>
        </Modal>
      )}
    </>
  )
}
