import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { ia } from '../../lib/ia'
import { generateCards, REVIEW_PLAN, reviewTopic, saveAIRefs } from '../../lib/study'
import { LEVELS } from '../../lib/srs'
import { fromAI } from '../../lib/refs'
import type { QuizQuestion, StudySource, StudyTopic } from '../../lib/types'
import { Field, Modal, Segmented, useToast } from '../ui'
import { Icon } from '../Icon'

export type GenKind = 'tarjetas' | 'cuestionario' | 'guia'
const KINDS: { value: GenKind; label: string }[] = [
  { value: 'tarjetas', label: 'Tarjetas' },
  { value: 'cuestionario', label: 'Cuestionario' },
  { value: 'guia', label: 'Guía' },
]
const COUNTS = { tarjetas: [10, 20, 30, 40], cuestionario: [5, 10, 15, 20], guia: [] } as const

type Suggestion = { title: string; why: string; ref: Record<string, unknown> }

/**
 * Crear material de estudio en cualquier momento: tarjetas (nivel 1 a 4, con diagramas),
 * cuestionario o guía de un tema del plan o de un tema escrito al momento, con las fuentes
 * que se elijan y las referencias confiables que SARA proponga.
 */
export default function GenerateModal({ topic: fixed, source, initial = 'tarjetas', initialTopic = '', onClose, onDone }: {
  topic?: StudyTopic | null
  initialTopic?: string
  source?: StudySource | null
  initial?: GenKind
  onClose: () => void
  onDone?: () => void
}) {
  const toast = useToast()
  const nav = useNavigate()
  const { profile } = useAuth()
  const [kind, setKind] = useState<GenKind>(initial)
  const [topics, setTopics] = useState<StudyTopic[]>([])
  const [sources, setSources] = useState<StudySource[]>([])
  const [topic, setTopic] = useState<StudyTopic | null>(fixed ?? null)
  const [typed, setTyped] = useState(initialTopic)
  const [picked, setPicked] = useState<Set<string>>(() => new Set(source ? [source.id] : []))
  const [level, setLevel] = useState(0)
  const [n, setN] = useState(initial === 'cuestionario' ? 10 : 20)
  const [diagrams, setDiagrams] = useState(true)
  const [focus, setFocus] = useState('')
  const [from, setFrom] = useState(1)
  const [to, setTo] = useState(Math.min(source?.pages ?? 30, 30))
  const [status, setStatus] = useState('')
  const [suggest, setSuggest] = useState<Suggestion[] | null>(null)
  const [suggesting, setSuggesting] = useState(false)

  useEffect(() => {
    if (!fixed) supabase.from('study_topics').select('*').is('parent_id', null).order('month', { ascending: false, nullsFirst: false }).limit(500)
      .then(({ data }) => setTopics((data as StudyTopic[]) ?? []))
    supabase.from('study_sources').select('*').order('created_at', { ascending: false }).limit(200)
      .then(({ data }) => setSources(((data as StudySource[]) ?? []).filter((x) => x.verify_status !== 'dudosa')))
  }, [fixed])

  const q = typed.trim().toLowerCase()
  const matches = useMemo(() => (q ? topics.filter((t) => t.title.toLowerCase().includes(q)).slice(0, 6) : []), [q, topics])
  const label = topic?.title ?? typed.trim()
  // Fuentes del tema o de su plan primero.
  const ordered = useMemo(() => {
    const rank = (x: StudySource) => (picked.has(x.id) ? 0 : topic && x.topic_id === topic.id ? 1 : topic && x.plan_id === topic.plan_id ? 2 : 3)
    return [...sources].sort((a, b) => rank(a) - rank(b))
  }, [sources, topic, picked])
  const single = picked.size === 1 ? sources.find((x) => picked.has(x.id)) ?? source ?? null : null

  const toggle = (id: string) => setPicked((p) => { const s = new Set(p); if (s.has(id)) s.delete(id); else s.add(id); return s })

  /** Tema elegido, o el escrito: se agrega (o se reutiliza) en el plan personal "Temas de repaso". */
  const ensureTopic = async (): Promise<StudyTopic | null> => {
    if (topic) return topic
    const title = typed.trim()
    if (!title || !profile) return null
    const same = topics.find((t) => t.title.toLowerCase() === title.toLowerCase())
    if (same) return same
    const t = await reviewTopic(profile.id, title)
    setTopic(t)
    return t
  }

  const findSources = async () => {
    if (!label) { toast('Escribe o elige el tema'); return }
    setSuggesting(true)
    const t = await ensureTopic().catch((e: Error) => { toast(e.message); return null })
    const r = await ia<{ refs: { ref: Record<string, unknown>; why: string }[] }>('refs_search', { query: label, topic_id: t?.id })
    setSuggesting(false)
    if (r.error !== undefined) { toast(r.error); return }
    setSuggest(r.data.refs.map((x) => ({ title: fromAI(x.ref).title, why: x.why, ref: x.ref })))
  }

  const run = async () => {
    try {
      setStatus('Preparando')
      const t = await ensureTopic()
      if (suggest?.length && t) await saveAIRefs(suggest.map((x) => x.ref), { topic_id: t.id })
      const ids = [...picked]
      if (kind === 'tarjetas') {
        if (!t && !ids.length) { setStatus(''); toast('Elige un tema o una fuente'); return }
        const r = await generateCards({
          topic: t, source_ids: ids, n, level, diagrams, focus, plan_id: source?.plan_id ?? null,
          from: single?.pages && picked.size === 1 && !t ? from : undefined, to: single?.pages && picked.size === 1 && !t ? to : undefined,
        }, setStatus)
        setStatus('')
        if ('error' in r && r.error) { toast(r.error); return }
        toast(`${r.count} tarjetas listas${r.partial ? `; una parte falló: ${r.partial}` : ''}`)
        onDone?.(); onClose()
        nav(t ? `/estudio/repaso?tema=${t.id}` : '/estudio/repaso')
        return
      }
      if (!t) { setStatus(''); toast('Escribe o elige el tema'); return }
      if (kind === 'cuestionario') {
        setStatus('Escribiendo las preguntas con tus fuentes')
        const r = await ia<{ title: string; questions: QuizQuestion[] }>('quiz', { topic_ids: [t.id], source_ids: ids, kind: 'practica', n_mcq: n, n_open: 0 })
        if (r.error !== undefined) { setStatus(''); toast(r.error); return }
        const { data, error } = await supabase.from('quizzes').insert({ plan_id: t.plan_id, topic_id: t.id, title: `Práctica de ${t.title}`.slice(0, 200), kind: 'practica', questions: r.data.questions }).select('id').single()
        setStatus('')
        if (error || !data) { toast(error?.message ?? 'No se pudo guardar'); return }
        onDone?.(); onClose(); nav(`/estudio/evaluacion/${data.id}`)
        return
      }
      setStatus('Investigando guías y artículos recientes y redactando la guía; puede tardar un par de minutos')
      const r = await ia<{ guide: string; refs: Record<string, unknown>[] }>('guide', { topic_id: t.id, source_ids: ids })
      if (r.error !== undefined) { setStatus(''); toast(r.error); return }
      const { error } = await supabase.from('study_topics').update({ guide: r.data.guide.slice(0, 60000) }).eq('id', t.id)
      if (!error) await saveAIRefs(r.data.refs, { topic_id: t.id })
      setStatus('')
      toast(error ? 'Solo quien edita el plan guarda la guía; ábrela en el tema y genera tu versión' : 'Guía guardada en el tema')
      onDone?.(); onClose(); nav(`/estudio/tema/${t.id}`)
    } catch (e) {
      setStatus('')
      toast((e as Error).message)
    }
  }

  const busy = !!status
  return (
    <Modal title="Generar material de estudio" wide onClose={busy ? () => {} : onClose} footer={
      <><button className="btn ghost" disabled={busy} onClick={onClose}>Cancelar</button>
        <button className="btn primary" disabled={busy || (!label && !picked.size)} onClick={run}>{busy ? 'Trabajando' : 'Crear'}</button></>
    }>
      {busy ? <div className="thinking"><span />{status}</div> : (
        <div className="stack" style={{ gap: 16 }}>
          <Segmented value={kind} options={KINDS} onChange={(v) => { setKind(v); if (v !== 'guia') setN(COUNTS[v][1]) }} />
          {fixed ? <div className="small"><span className="muted">Tema </span><strong>{fixed.title}</strong></div> : (
            <Field label="Tema" hint={topic ? 'Del plan' : typed.trim() ? `Se agregará a ${REVIEW_PLAN}, en este mes` : 'Escribe cualquier tema o elige uno de tus planes'} full>
              <div className="gen-topic">
                <input className="input" value={topic ? topic.title : typed} placeholder="Pancreatitis aguda, manejo inicial" autoFocus
                  onChange={(e) => { setTopic(null); setTyped(e.target.value) }} />
                {topic && <button className="icon-btn sm" aria-label="Quitar tema" onClick={() => { setTopic(null); setTyped('') }}><Icon name="x" /></button>}
              </div>
              {!topic && matches.length > 0 && (
                <div className="pill-row" style={{ marginTop: 8 }}>
                  {matches.map((t) => <button key={t.id} type="button" className="pill" onClick={() => { setTopic(t); setTyped('') }}>{t.title}</button>)}
                </div>
              )}
            </Field>
          )}

          <Field label="Fuentes" hint="Si no eliges, SARA usa las fuentes del tema y su plan, su guía y sus referencias" full group>
            {ordered.length ? (
              <div className="gen-sources">
                {ordered.slice(0, 30).map((x) => (
                  <label key={x.id} className={`gen-source${picked.has(x.id) ? ' on' : ''}`}>
                    <input type="checkbox" checked={picked.has(x.id)} onChange={() => toggle(x.id)} />
                    <span>{x.title}</span>
                    <span className="tiny muted">{x.pages ? `${x.pages} p.` : x.kind}{x.verify_status === 'verificada' ? ', verificada' : ''}</span>
                  </label>
                ))}
              </div>
            ) : <p className="tiny muted">Aún no subes fuentes; puedes subirlas en Fuentes.</p>}
            <div className="row wrap" style={{ marginTop: 8 }}>
              <button type="button" className="btn quiet sm" disabled={suggesting || !label} onClick={findSources}><Icon name="search" />{suggesting ? 'Buscando guías y artículos' : 'Proponer fuentes confiables'}</button>
            </div>
            {suggest && (
              <div className="gen-suggest">
                {suggest.length ? suggest.map((x, i) => (
                  <div key={i} className="gen-suggest-item">
                    <strong className="small">{x.title}</strong>
                    <span className="tiny muted">{x.why}</span>
                    <button type="button" className="icon-btn sm" aria-label="Quitar" onClick={() => setSuggest((l) => (l ?? []).filter((_, k) => k !== i))}><Icon name="x" /></button>
                  </div>
                )) : <p className="tiny muted">No se encontraron referencias verificables.</p>}
                {suggest.length > 0 && <p className="tiny muted">Se guardan en las referencias del tema y SARA las usa al crear.</p>}
              </div>
            )}
          </Field>

          {single?.pages && picked.size === 1 && !label && kind === 'tarjetas' && (
            <div className="form-grid">
              <Field label="Desde la página"><input type="number" className="input" min={1} max={single.pages} value={from} onChange={(e) => setFrom(Number(e.target.value))} /></Field>
              <Field label="Hasta la página"><input type="number" className="input" min={from} max={single.pages} value={to} onChange={(e) => setTo(Number(e.target.value))} /></Field>
            </div>
          )}

          {kind === 'tarjetas' && (
            <Field label="Dificultad" full group>
              <div className="pill-row">
                <button type="button" className={`pill${level === 0 ? ' on' : ''}`} onClick={() => setLevel(0)}>Mezcla</button>
                {LEVELS.map((l) => <button type="button" key={l.value} className={`pill${level === l.value ? ' on' : ''}`} title={l.hint} onClick={() => setLevel(l.value)}>{l.value} {l.label}</button>)}
              </div>
              <small>{level ? LEVELS[level - 1].hint : 'Reparte las tarjetas entre los cuatro niveles'}</small>
            </Field>
          )}
          {kind !== 'guia' && (
            <Field label="Cantidad" full group>
              <div className="pill-row">
                {COUNTS[kind].map((c) => <button type="button" key={c} className={`pill${n === c ? ' on' : ''}`} onClick={() => setN(c)}>{c}</button>)}
              </div>
            </Field>
          )}
          {kind === 'tarjetas' && (
            <>
              <label className="check"><input type="checkbox" checked={diagrams} onChange={(e) => setDiagrams(e.target.checked)} />Agregar diagramas donde ayuden a entender y recordar</label>
              <Field label="Enfoque" hint="Opcional" full><input className="input" value={focus} onChange={(e) => setFocus(e.target.value)} placeholder="Clasificaciones, dosis, criterios quirúrgicos" /></Field>
            </>
          )}
        </div>
      )}
    </Modal>
  )
}
