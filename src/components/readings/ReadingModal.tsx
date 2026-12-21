import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../../lib/auth'
import { supabase } from '../../lib/supabase'
import { usePrograms } from '../../lib/programs'
import { ia } from '../../lib/ia'
import { cleanDoi, fromDoi, fromPmids, type RefInput } from '../../lib/refs'
import { uploadReadingPdf } from '../../lib/readings'
import { addDays, isoDate, today } from '../../lib/format'
import type { Reading, ReadingApplication, ReadingQuestion, ReadingStep } from '../../lib/types'
import { Field, Modal, useToast } from '../ui'
import { Icon } from '../Icon'

interface Prepared { design: string; checklist: string; questions: ReadingQuestion[]; appraisal: ReadingStep[]; application: ReadingApplication[] }

const authorsText = (r: RefInput) => (r.authors ?? []).slice(0, 6).map((a) => `${a.family} ${a.given.replace(/[^A-ZÁÉÍÓÚÑ]/g, '')}`.trim()).join(', ') + ((r.authors ?? []).length > 6 ? ', et al' : '')

/** Asignar o editar una lectura: datos, PDF, fecha, nota y preparación con IA antes de publicar. */
export default function ReadingModal({ reading, onClose, onSaved }: { reading: Partial<Reading>; onClose: () => void; onSaved: (id: string) => void }) {
  const { profile, isCoordinator } = useAuth()
  const { items: programs } = usePrograms(profile?.id)
  const toast = useToast()
  const navigate = useNavigate()
  const adminOf = (programs ?? []).filter((p) => isCoordinator || (p.my?.role === 'admin' && p.my.status === 'aceptado'))
  const [d, setD] = useState<Partial<Reading>>(() => ({ due_date: isoDate(addDays(today(), 7)), ...reading }))
  const [lookup, setLookup] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState('')
  const [prep, setPrep] = useState<Prepared | null>(() => (reading.questions?.length || reading.appraisal?.length
    ? { design: reading.design ?? '', checklist: '', questions: reading.questions ?? [], appraisal: reading.appraisal ?? [], application: reading.application ?? [] } : null))
  const programId = d.program_id ?? adminOf[0]?.id

  const find = async () => {
    const v = lookup.trim()
    const doi = cleanDoi(v)
    const pmid = /^\d{4,10}$/.test(v) ? v : v.match(/pubmed\.ncbi\.nlm\.nih\.gov\/(\d+)/)?.[1]
    setBusy('Buscando')
    const r = doi ? await fromDoi(doi).catch(() => null) : pmid ? (await fromPmids([pmid]).catch(() => []))[0] : null
    setBusy('')
    if (!r) { toast('No se encontró. Revisa el DOI o PMID, o llena los datos a mano.'); return }
    setD((x) => ({
      ...x, title: r.title, authors: authorsText(r), journal: r.container ?? '', year: r.year ? Number(r.year) : null,
      doi: r.doi ?? null, pmid: r.pmid ?? null, url: x.url ?? (r.doi ? `https://doi.org/${r.doi}` : r.url ?? null),
    }))
  }

  /** Guarda los datos (y el PDF si hay uno nuevo). Devuelve el id. */
  const persist = async (extra: Partial<Reading> = {}) => {
    if (!programId) throw new Error('Elige el programa')
    const row = {
      program_id: programId, title: (d.title ?? '').trim(), authors: (d.authors ?? '').trim(), journal: (d.journal ?? '').trim(),
      year: d.year || null, doi: d.doi?.trim() || null, pmid: d.pmid?.trim() || null, url: d.url?.trim() || null,
      due_date: d.due_date, note: (d.note ?? '').trim(), ...extra,
    }
    let id = d.id
    if (id) {
      const { program_id: _p, ...upd } = row
      const { error } = await supabase.from('readings').update(upd).eq('id', id)
      if (error) throw new Error(error.message)
    } else {
      const { data, error } = await supabase.from('readings').insert(row).select('id').single()
      if (error) throw new Error(error.message.includes('readings') ? 'Falta aplicar la migración de lectura guiada' : error.message)
      id = (data as { id: string }).id
      setD((x) => ({ ...x, id }))
    }
    if (file) {
      const up = await uploadReadingPdf({ id: id!, program_id: programId }, file, setBusy)
      const { error } = await supabase.from('readings').update({ pdf_path: up.path, pages: up.pages }).eq('id', id!)
      if (error) throw new Error(error.message)
      setD((x) => ({ ...x, pdf_path: up.path, pages: up.pages }))
      setFile(null)
      if (up.scanned) toast('El PDF parece escaneado: la tutora y las preguntas no podrán leer su texto')
    }
    return id!
  }

  const prepare = async () => {
    try {
      setBusy('Guardando')
      const id = await persist()
      setBusy('Preparando preguntas y lectura crítica')
      const r = await ia<Prepared>('reading_prepare', { reading_id: id })
      setBusy('')
      if (!r.data) { toast(r.error ?? 'No se pudo preparar'); return }
      setPrep(r.data)
    } catch (e) { setBusy(''); toast((e as Error).message) }
  }

  const submit = async (publish: boolean) => {
    try {
      setBusy('Guardando')
      const id = await persist({
        ...(prep ? { design: prep.design.slice(0, 80), questions: prep.questions, appraisal: prep.appraisal, application: prep.application } : {}),
        ...(publish ? { status: 'publicada' as const } : {}),
      })
      setBusy('')
      toast(publish ? 'Lectura publicada; el programa recibe el aviso' : 'Guardada')
      onSaved(id)
      if (!reading.id) navigate(`/lecturas/${id}`)
    } catch (e) { setBusy(''); toast((e as Error).message) }
  }

  const remove = async () => {
    if (!d.id || !confirm('¿Eliminar la lectura? Podrás restaurarla desde Eliminados durante 30 días.')) return
    await supabase.from('readings').delete().eq('id', d.id)
    navigate('/lecturas')
  }
  const drop = <K extends 'questions' | 'appraisal' | 'application'>(k: K, i: number) =>
    setPrep((p) => (p ? { ...p, [k]: (p[k] as unknown[]).filter((_, j) => j !== i) } : p))

  const ok = (d.title ?? '').trim().length >= 3 && !!d.due_date && !!programId
  const published = reading.status === 'publicada'
  return (
    <Modal wide title={d.id ? 'Editar lectura' : 'Asignar lectura'} onClose={onClose}
      footer={<>
        {d.id && <button type="button" className="btn danger" onClick={remove}>Eliminar</button>}
        {!published && <button type="button" className="btn ghost" disabled={!ok || !!busy} onClick={() => submit(false)}>Guardar borrador</button>}
        <button type="button" className="btn primary" disabled={!ok || !!busy} onClick={() => submit(true)}>{published ? 'Guardar' : 'Publicar'}</button>
      </>}>
      <form className="form-grid" onSubmit={(e: FormEvent) => e.preventDefault()}>
        {!reading.id && adminOf.length > 1 && (
          <Field label="Programa" full>
            <select value={programId ?? ''} onChange={(e) => setD({ ...d, program_id: e.target.value })}>
              {adminOf.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="DOI, PMID o enlace de PubMed" hint="Llena los datos del artículo" full>
          <div className="row" style={{ gap: 8 }}>
            <input value={lookup} onChange={(e) => setLookup(e.target.value)} placeholder="10.1001/jama.2015.6154 o 26080338" />
            <button type="button" className="btn ghost" disabled={!lookup.trim() || !!busy} onClick={find}>Buscar</button>
          </div>
        </Field>
        <Field label="Título" required full><input value={d.title ?? ''} maxLength={400} onChange={(e) => setD({ ...d, title: e.target.value })} /></Field>
        <Field label="Autores" full><input value={d.authors ?? ''} onChange={(e) => setD({ ...d, authors: e.target.value })} /></Field>
        <Field label="Revista"><input value={d.journal ?? ''} onChange={(e) => setD({ ...d, journal: e.target.value })} /></Field>
        <Field label="Año"><input type="number" min={1900} max={2100} value={d.year ?? ''} onChange={(e) => setD({ ...d, year: e.target.value ? Number(e.target.value) : null })} /></Field>
        <Field label="PDF del artículo" hint={d.pdf_path ? 'Ya tiene PDF; sube otro para reemplazarlo' : 'Recomendado: se lee en la plataforma y la tutora cita la página'} full>
          <input type="file" accept="application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </Field>
        <Field label="Para el"><input type="date" value={d.due_date ?? ''} onChange={(e) => setD({ ...d, due_date: e.target.value })} /></Field>
        <Field label="Enlace" hint="Opcional"><input value={d.url ?? ''} onChange={(e) => setD({ ...d, url: e.target.value })} placeholder="https://" /></Field>
        <Field label="Nota para el grupo" hint="Opcional: por qué esta lectura, en qué fijarse" full>
          <textarea rows={2} maxLength={1000} value={d.note ?? ''} onChange={(e) => setD({ ...d, note: e.target.value })} />
        </Field>
      </form>

      <div className="prep">
        <div className="row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <div className="strong">Preguntas, lectura crítica y aplicación</div>
            <div className="tiny muted">La IA las prepara con el texto del PDF; revísalas y quita lo que no sirva antes de publicar.</div>
          </div>
          <button type="button" className="btn ghost" disabled={!ok || !!busy || (!file && !d.pdf_path)} onClick={prepare}><Icon name="book" />{prep ? 'Preparar de nuevo' : 'Preparar'}</button>
        </div>
        {busy && <p className="small muted" style={{ marginTop: 10 }}>{busy}</p>}
        {prep && (
          <div className="stack" style={{ gap: 14, marginTop: 14 }}>
            <div className="small"><b>Diseño:</b> {prep.design}{prep.checklist ? `. Guía: ${prep.checklist}` : ''}</div>
            <div>
              <div className="tiny muted">Comprensión ({prep.questions.length})</div>
              {prep.questions.map((q, i) => (
                <div key={i} className="prep-item">
                  <div className="small" style={{ flex: 1 }}>{i + 1}. {q.stem} <span className="muted">Respuesta: {q.options[q.answer_index]}{q.page ? `, p. ${q.page}` : ''}</span></div>
                  <button type="button" className="icon-btn" aria-label="Quitar" onClick={() => drop('questions', i)}><Icon name="x" /></button>
                </div>
              ))}
            </div>
            <div>
              <div className="tiny muted">Lectura crítica ({prep.appraisal.length})</div>
              {prep.appraisal.map((a, i) => (
                <div key={i} className="prep-item">
                  <div className="small" style={{ flex: 1 }}>{i + 1}. <b>{a.title}.</b> {a.prompt}</div>
                  <button type="button" className="icon-btn" aria-label="Quitar" onClick={() => drop('appraisal', i)}><Icon name="x" /></button>
                </div>
              ))}
            </div>
            <div>
              <div className="tiny muted">Aplicación clínica ({prep.application.length})</div>
              {prep.application.map((a, i) => (
                <div key={i} className="prep-item">
                  <div className="small" style={{ flex: 1 }}>{i + 1}. {a.prompt}</div>
                  <button type="button" className="icon-btn" aria-label="Quitar" onClick={() => drop('application', i)}><Icon name="x" /></button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
