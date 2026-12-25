import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { ia } from '../../lib/ia'
import { streamFunction } from '../../lib/advisor'
import { generateCards, reviewTopic } from '../../lib/study'
import type { QuizQuestion, StudyTopic } from '../../lib/types'
import { Markdown } from '../Markdown'
import { useToast } from '../ui'
import { Icon } from '../Icon'
import CaptureTools from '../capture/CaptureTools'
import GenerateModal from './Generate'

const IDEAS = ['Colecistectomía laparoscópica', 'Hernia inguinal', 'Pancreatitis aguda', 'Apendicitis aguda', 'Trauma hepático']

/**
 * Escribe un tema y SARA lo entrega al momento: repaso rápido en viñetas (sale en segundos,
 * en flujo), tarjetas, cuestionario o plan de estudio del tema. Usa las fuentes del residente
 * que traten el tema y, si no hay, guías vigentes. Todo queda en el plan "Temas de repaso".
 */
export default function TopicBox({ compact }: { compact?: boolean }) {
  const { profile } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const [text, setText] = useState('')
  const [focus, setFocus] = useState('')
  const [withFocus, setWithFocus] = useState(false)
  const [brief, setBrief] = useState('')
  const [briefFor, setBriefFor] = useState('')
  const [streaming, setStreaming] = useState(false)
  const [status, setStatus] = useState('')
  const [more, setMore] = useState(false)
  const stop = useRef<AbortController | null>(null)
  const title = text.trim()

  const topicFor = async (t: string): Promise<StudyTopic> => reviewTopic(profile!.id, t)

  const quick = async () => {
    if (!title) { toast('Escribe el tema'); return }
    stop.current?.abort()
    const ctl = new AbortController()
    stop.current = ctl
    setBrief(''); setBriefFor(title); setStreaming(true)
    let out = ''
    await streamFunction('ia', { action: 'brief', topic: title, focus: withFocus ? focus : '' }, (e) => {
      if (e.type === 'delta') { out += e.text; setBrief(out) }
      if (e.type === 'error') toast(e.message)
    }, ctl.signal)
    setStreaming(false)
  }

  const cards = async (fromBrief = false) => {
    const t = fromBrief ? briefFor : title
    if (!t) { toast('Escribe el tema'); return }
    try {
      setStatus('Creando tarjetas')
      const topic = await topicFor(t)
      const r = await generateCards({ topic, n: 12, level: 0, diagrams: true, focus: withFocus ? focus : '', text: fromBrief ? brief : undefined }, setStatus)
      setStatus('')
      if ('error' in r && r.error) { toast(r.error); return }
      nav(`/estudio/repaso?tema=${topic.id}`)
    } catch (e) { setStatus(''); toast((e as Error).message) }
  }

  const quiz = async (fromBrief = false) => {
    const t = fromBrief ? briefFor : title
    if (!t) { toast('Escribe el tema'); return }
    try {
      setStatus('Escribiendo 10 preguntas tipo examen')
      const topic = await topicFor(t)
      const r = await ia<{ title: string; questions: QuizQuestion[] }>('quiz', { topic_ids: [topic.id], kind: 'practica', n_mcq: 10, n_open: 0 })
      if (r.error !== undefined) { setStatus(''); toast(r.error); return }
      const { data, error } = await supabase.from('quizzes').insert({ plan_id: topic.plan_id, topic_id: topic.id, title: `Práctica de ${topic.title}`.slice(0, 200), kind: 'practica', questions: r.data.questions }).select('id').single()
      setStatus('')
      if (error || !data) { toast(error?.message ?? 'No se pudo guardar'); return }
      nav(`/estudio/evaluacion/${data.id}`)
    } catch (e) { setStatus(''); toast((e as Error).message) }
  }

  const plan = async () => {
    if (!title) { toast('Escribe el tema'); return }
    try {
      setStatus('Armando el plan de estudio del tema')
      const topic = await topicFor(title)
      const r = await ia<{ summary: string; subtopics: { title: string; summary: string; day: number }[] }>('topic_plan', { topic_id: topic.id, days: 7, focus: withFocus ? focus : '' })
      if (r.error !== undefined) { setStatus(''); toast(r.error); return }
      const { data: old } = await supabase.from('study_topics').select('title').eq('parent_id', topic.id)
      const have = new Set(((old ?? []) as { title: string }[]).map((x) => x.title.toLowerCase()))
      const rows = r.data.subtopics.filter((x) => x.title.trim() && !have.has(x.title.toLowerCase())).map((x, k) => ({
        plan_id: topic.plan_id, parent_id: topic.id, month: topic.month, position: have.size + k,
        title: x.title.slice(0, 300), summary: `${x.day ? `Día ${x.day}. ` : ''}${x.summary}`.slice(0, 2000),
      }))
      if (rows.length) await supabase.from('study_topics').insert(rows)
      if (r.data.summary && !topic.summary) await supabase.from('study_topics').update({ summary: r.data.summary.slice(0, 2000) }).eq('id', topic.id)
      setStatus('')
      nav(`/estudio/tema/${topic.id}`)
    } catch (e) { setStatus(''); toast((e as Error).message) }
  }

  const save = async () => {
    try {
      const topic = await topicFor(briefFor)
      const guide = topic.guide ? `${topic.guide}\n\n## Repaso rápido\n\n${brief}` : brief
      const { error } = await supabase.from('study_topics').update({ guide: guide.slice(0, 60000) }).eq('id', topic.id)
      if (error) { toast(error.message); return }
      toast('Guardado en la guía del tema')
      nav(`/estudio/tema/${topic.id}`)
    } catch (e) { toast((e as Error).message) }
  }

  const busy = !!status
  return (
    <section className={`card topic-box${compact ? ' compact' : ''}`}>
      <div className="eyebrow">Estudiar un tema</div>
      <form className="topic-input" onSubmit={(e) => { e.preventDefault(); quick() }}>
        <Icon name="search" />
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Escribe un tema" aria-label="Tema" disabled={busy} />
        <CaptureTools onText={(t) => setText((x) => (x ? `${x} ${t}` : t))} photo={false} />
      </form>
      {!title && !brief && (
        <div className="pill-row">
          {IDEAS.map((x) => <button key={x} type="button" className="pill" onClick={() => setText(x)}>{x}</button>)}
        </div>
      )}
      {withFocus && <input className="input" value={focus} onChange={(e) => setFocus(e.target.value)} placeholder="Enfoque opcional: técnica, complicaciones, para el examen" />}
      {busy ? <div className="thinking"><span />{status}</div> : (
        <div className="topic-actions">
          <button className="btn primary" disabled={streaming} onClick={quick}><Icon name="bulb" />Repaso rápido</button>
          <button className="btn ghost" onClick={() => cards()}><Icon name="cards" />Tarjetas</button>
          <button className="btn ghost" onClick={() => quiz()}><Icon name="quiz" />Cuestionario</button>
          <button className="btn ghost" onClick={plan}><Icon name="book" />Plan de estudio</button>
          <button className="btn quiet sm" onClick={() => setWithFocus((v) => !v)}>{withFocus ? 'Sin enfoque' : 'Agregar enfoque'}</button>
          <button className="btn quiet sm" onClick={() => setMore(true)}>Elegir fuentes y dificultad</button>
        </div>
      )}
      {(brief || streaming) && (
        <div className="topic-brief rise">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <h3>{briefFor}</h3>
            <button className="icon-btn sm" aria-label="Cerrar" onClick={() => { stop.current?.abort(); setBrief(''); setStreaming(false) }}><Icon name="x" /></button>
          </div>
          {brief ? <article className="paper"><Markdown text={brief} /></article> : <div className="thinking"><span />Preparando lo esencial</div>}
          {!streaming && brief && !busy && (
            <div className="topic-actions">
              <button className="btn primary sm" onClick={() => cards(true)}><Icon name="cards" />Tarjetas de esto</button>
              <button className="btn ghost sm" onClick={() => quiz(true)}><Icon name="quiz" />Cuestionario</button>
              <button className="btn ghost sm" onClick={save}><Icon name="pin" />Guardar en el tema</button>
              <button className="btn ghost sm" onClick={() => { navigator.clipboard.writeText(brief); toast('Copiado') }}><Icon name="copy" />Copiar</button>
            </div>
          )}
        </div>
      )}
      {more && <GenerateModal initialTopic={title} onClose={() => setMore(false)} />}
    </section>
  )
}
