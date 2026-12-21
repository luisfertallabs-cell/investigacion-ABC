import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { ia } from '../../lib/ia'
import { monthKey } from '../../lib/study'
import { AGENDA_CATEGORIES } from '../../lib/catalog'
import type { AgendaCategory, StudyTopic } from '../../lib/types'
import { Field, Modal, Segmented, useToast } from '../ui'
import { Icon } from '../Icon'
import CaptureTools, { appendText } from './CaptureTools'

type Kind = 'pendiente' | 'tarjetas' | 'idea' | 'tema'
type Hint = Kind | 'auto'
interface Result { kind: Kind; title: string; notes: string; date: string; time: string; category: AgendaCategory; topic_id: string; cards: { front: string; back: string }[] }

const HINTS: { value: Hint; label: string }[] = [
  { value: 'auto', label: 'Automático' },
  { value: 'pendiente', label: 'Pendiente' },
  { value: 'tarjetas', label: 'Tarjetas' },
  { value: 'idea', label: 'Idea' },
  { value: 'tema', label: 'Apunte' },
]
const KIND_LABEL: Record<Kind, string> = { pendiente: 'Pendiente en tu agenda', tarjetas: 'Tarjetas de repaso', idea: 'Idea de investigación', tema: 'Apunte en un tema de estudio' }

/** Crear con voz, foto o texto: la IA lo ordena como pendiente, tarjetas, idea o apunte y se revisa antes de guardar. */
export default function CreateSheet({ onClose }: { onClose: () => void }) {
  const toast = useToast()
  const nav = useNavigate()
  const [text, setText] = useState('')
  const [hint, setHint] = useState<Hint>('auto')
  const [busy, setBusy] = useState('')
  const [res, setRes] = useState<Result | null>(null)
  const [topics, setTopics] = useState<Pick<StudyTopic, 'id' | 'title' | 'plan_id'>[]>([])

  useEffect(() => {
    supabase.from('study_topics').select('id,title,plan_id').is('parent_id', null).eq('month', monthKey()).order('position').limit(60)
      .then(({ data }) => setTopics((data ?? []) as Pick<StudyTopic, 'id' | 'title' | 'plan_id'>[]))
  }, [])

  const order = async () => {
    setBusy('Ordenando')
    const r = await ia<Result>('capture', { text, kind: hint === 'auto' ? '' : hint, topics: topics.map((t) => ({ id: t.id, title: t.title })) })
    setBusy('')
    if (r.error !== undefined) { toast(r.error); return }
    const x = r.data
    setRes({ ...x, kind: hint === 'auto' ? x.kind : hint, topic_id: topics.some((t) => t.id === x.topic_id) ? x.topic_id : '', category: (AGENDA_CATEGORIES.some((c) => c.value === x.category) ? x.category : 'dia') as AgendaCategory })
  }

  const set = (p: Partial<Result>) => setRes((r) => (r ? { ...r, ...p } : r))

  const save = async () => {
    if (!res) return
    setBusy('Guardando')
    let error: string | undefined
    let to = ''
    if (res.kind === 'pendiente') {
      const r = await supabase.from('agenda_items').insert({
        title: (res.title || text).slice(0, 200), category: res.category, notes: res.notes.slice(0, 4000),
        due_date: /^\d{4}-\d{2}-\d{2}$/.test(res.date) ? res.date : null, due_time: /^\d{2}:\d{2}$/.test(res.time) ? res.time : null,
      })
      error = r.error?.message; to = '/agenda'
    } else if (res.kind === 'tarjetas') {
      const topic = topics.find((t) => t.id === res.topic_id)
      const rows = res.cards.filter((c) => c.front.trim() && c.back.trim()).map((c) => ({ front: c.front.slice(0, 1000), back: c.back.slice(0, 3000), topic_id: topic?.id ?? null, plan_id: topic?.plan_id ?? null, source: 'Captura' }))
      if (!rows.length) error = 'Sin tarjetas que guardar'
      else { const r = await supabase.from('flashcards').insert(rows); error = r.error?.message }
      to = '/estudio/repaso'
    } else if (res.kind === 'idea') {
      const r = await supabase.from('ideas').insert({ title: (res.title || text).slice(0, 300), description: (res.notes || text).slice(0, 4000), status: 'nueva' })
      error = r.error?.message; to = '/proyectos?tab=ideas'
    } else {
      if (!res.topic_id) error = 'Elige el tema'
      else {
        const { data: t } = await supabase.from('study_topics').select('guide').eq('id', res.topic_id).maybeSingle()
        const stamp = new Date().toLocaleDateString('es-MX', { day: 'numeric', month: 'long' })
        const guide = appendText(String(t?.guide ?? ''), `## Apuntes, ${stamp}\n\n${res.notes || text}`, '\n\n').slice(0, 60000)
        const r = await supabase.from('study_topics').update({ guide }).eq('id', res.topic_id).select('id')
        error = r.error?.message ?? (!r.data?.length ? 'Solo quien edita el plan puede agregar apuntes a este tema; guárdalo como tarjetas' : undefined)
        to = `/estudio/tema/${res.topic_id}`
      }
    }
    setBusy('')
    if (error) { toast(error); return }
    toast('Guardado')
    onClose()
    nav(to)
  }

  return (
    <Modal title="Crear" onClose={onClose} wide footer={
      res ? (
        <>
          <button className="btn ghost" onClick={() => setRes(null)} style={{ marginRight: 'auto' }}>Volver</button>
          <button className="btn primary" disabled={!!busy} onClick={save}>{busy || 'Guardar'}</button>
        </>
      ) : (
        <>
          <button className="btn ghost" onClick={onClose}>Cancelar</button>
          <button className="btn primary" disabled={!!busy || text.trim().length < 3} onClick={order}><Icon name="arrow" />{busy || 'Continuar'}</button>
        </>
      )
    }>
      {!res ? (
        <div className="stack" style={{ gap: 14 }}>
          <p className="small muted">Dicta, toma una foto o escribe: un pendiente (&quot;mañana a las 7 clase de hernias&quot;), conceptos para tarjetas, una idea de investigación o apuntes de un tema. Nunca incluyas nombres ni expedientes de pacientes.</p>
          <textarea className="textarea" rows={6} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Escribe o usa los botones" />
          <div className="row wrap" style={{ justifyContent: 'space-between', gap: 10 }}>
            <CaptureTools size="md" onText={(t) => setText((p) => appendText(p, t, p.includes('\n') ? '\n' : ' '))} />
            <Segmented value={hint} options={HINTS} onChange={setHint} />
          </div>
        </div>
      ) : (
        <div className="form-grid">
          <Field label="Guardar como" full>
            <select className="select" value={res.kind} onChange={(e) => set({ kind: e.target.value as Kind })}>
              {(Object.keys(KIND_LABEL) as Kind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
            </select>
          </Field>
          {res.kind === 'pendiente' && (
            <>
              <Field label="Pendiente" full><input className="input" value={res.title} onChange={(e) => set({ title: e.target.value })} /></Field>
              <Field label="Fecha"><input type="date" className="input" value={res.date} onChange={(e) => set({ date: e.target.value })} /></Field>
              <Field label="Hora"><input type="time" className="input" value={res.time} onChange={(e) => set({ time: e.target.value })} /></Field>
              <Field label="Categoría">
                <select className="select" value={res.category} onChange={(e) => set({ category: e.target.value as AgendaCategory })}>
                  {AGENDA_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </Field>
              <Field label="Notas" full><textarea className="textarea" rows={3} value={res.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
            </>
          )}
          {res.kind === 'idea' && (
            <>
              <Field label="Título" full><input className="input" value={res.title} onChange={(e) => set({ title: e.target.value })} /></Field>
              <Field label="Descripción" full><textarea className="textarea" rows={5} value={res.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
            </>
          )}
          {(res.kind === 'tarjetas' || res.kind === 'tema') && (
            <Field label="Tema" full hint={res.kind === 'tarjetas' ? 'Opcional' : undefined}>
              <select className="select" value={res.topic_id} onChange={(e) => set({ topic_id: e.target.value })}>
                <option value="">{res.kind === 'tarjetas' ? 'Sin tema' : 'Elige un tema de este mes'}</option>
                {topics.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
              </select>
            </Field>
          )}
          {res.kind === 'tema' && <Field label="Apunte" full><textarea className="textarea" rows={8} value={res.notes || text} onChange={(e) => set({ notes: e.target.value })} /></Field>}
          {res.kind === 'tarjetas' && (
            <div className="full stack" style={{ gap: 10 }}>
              {!res.cards.length && <p className="small muted">Sin tarjetas. Vuelve y pide &quot;Tarjetas&quot;.</p>}
              {res.cards.map((c, i) => (
                <div key={i} className="card flat stack" style={{ gap: 6, padding: 12 }}>
                  <input className="input" value={c.front} onChange={(e) => set({ cards: res.cards.map((x, j) => (j === i ? { ...x, front: e.target.value } : x)) })} aria-label="Pregunta" />
                  <textarea className="textarea" rows={2} value={c.back} onChange={(e) => set({ cards: res.cards.map((x, j) => (j === i ? { ...x, back: e.target.value } : x)) })} aria-label="Respuesta" />
                  <button className="btn quiet sm" style={{ alignSelf: 'flex-end' }} onClick={() => set({ cards: res.cards.filter((_, j) => j !== i) })}>Quitar</button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Modal>
  )
}
