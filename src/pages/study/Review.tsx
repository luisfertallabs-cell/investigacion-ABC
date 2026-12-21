import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { GRADES, nextLabel, schedule } from '../../lib/srs'
import { isoDate, today } from '../../lib/format'
import { ia } from '../../lib/ia'
import { monthKey } from '../../lib/study'
import { loadProgress, nextTopic } from '../../lib/progress'
import type { Flashcard, Quiz, QuizQuestion, StudyPlan, StudyTopic } from '../../lib/types'
import { Empty, Segmented, Skeleton, useToast } from '../../components/ui'
import { Icon } from '../../components/Icon'

type Mode = 'tarjetas' | 'escribir' | 'cuestionario'
const MODES: { value: Mode; label: string }[] = [
  { value: 'tarjetas', label: 'Tarjetas' },
  { value: 'escribir', label: 'Escribir respuesta' },
  { value: 'cuestionario', label: 'Cuestionario' },
]
const NO_PLAN = 'sin'

/** Repaso por plan de estudio y por modalidad: tarjetas, respuesta escrita o cuestionario. */
export default function Review() {
  const [params, setParams] = useSearchParams()
  const topicId = params.get('tema')
  const plan = params.get('plan') ?? ''
  const mode = (params.get('modo') as Mode) || 'tarjetas'
  const [plans, setPlans] = useState<StudyPlan[]>([])
  const [due, setDue] = useState<Flashcard[] | null>(null)

  const loadDue = () => {
    const t = isoDate(today())
    let q = supabase.from('flashcards').select('*').eq('suspended', false).lte('due', t).order('due').limit(1000)
    if (topicId) q = q.eq('topic_id', topicId)
    q.then(({ data }) => setDue((data as Flashcard[]) ?? []))
  }
  useEffect(() => {
    supabase.from('study_plans').select('*').order('created_at').then(({ data }) => setPlans((data as StudyPlan[]) ?? []))
  }, [])
  useEffect(loadDue, [topicId])

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v); else next.delete(k)
    setParams(next, { replace: true })
  }
  const countFor = (p: string) => (due ?? []).filter((c) => (p === NO_PLAN ? !c.plan_id : !p || c.plan_id === p)).length
  const hasLoose = (due ?? []).some((c) => !c.plan_id)

  return (
    <>
      <Link to={topicId ? `/estudio/tema/${topicId}` : '/estudio'} className="back"><Icon name="back" />{topicId ? 'Tema' : 'Estudio'}</Link>
      <div className="page-head">
        <div><div className="eyebrow">Repaso</div><h1>Repasar</h1></div>
      </div>
      <div className="review-filters">
        {!topicId && (
          <div className="pill-row" role="tablist" aria-label="Plan">
            <button className={`pill${!plan ? ' on' : ''}`} onClick={() => set('plan', '')}>Todos<span className="n">{countFor('') || ''}</span></button>
            {plans.map((p) => (
              <button key={p.id} className={`pill${plan === p.id ? ' on' : ''}`} onClick={() => set('plan', p.id)}>{p.title}<span className="n">{countFor(p.id) || ''}</span></button>
            ))}
            {hasLoose && <button className={`pill${plan === NO_PLAN ? ' on' : ''}`} onClick={() => set('plan', NO_PLAN)}>Sin plan<span className="n">{countFor(NO_PLAN) || ''}</span></button>}
          </div>
        )}
        <Segmented value={mode} options={MODES} onChange={(v) => set('modo', v === 'tarjetas' ? '' : v)} />
      </div>
      <div className="rise" key={mode + plan}>
        {mode === 'cuestionario'
          ? <QuizMode planId={plan && plan !== NO_PLAN ? plan : ''} plans={plans} />
          : !due ? <Skeleton n={1} h={320} />
          : <CardsMode cards={due.filter((c) => (plan === NO_PLAN ? !c.plan_id : !plan || c.plan_id === plan))} write={mode === 'escribir'} onDone={loadDue} />}
      </div>
    </>
  )
}

function CardsMode({ cards, write, onDone }: { cards: Flashcard[]; write: boolean; onDone: () => void }) {
  const [queue, setQueue] = useState<Flashcard[]>(() => shuffle(cards))
  const [shown, setShown] = useState(false)
  const [answer, setAnswer] = useState('')
  const [done, setDone] = useState(0)
  const [upcoming, setUpcoming] = useState<{ due: string; n: number }[]>([])

  useEffect(() => {
    supabase.from('flashcards').select('due').eq('suspended', false).gt('due', isoDate(today())).order('due').limit(1000).then(({ data }) => {
      const m = new Map<string, number>()
      for (const r of (data ?? []) as { due: string }[]) m.set(r.due, (m.get(r.due) ?? 0) + 1)
      setUpcoming([...m.entries()].slice(0, 7).map(([due, n]) => ({ due, n })))
    })
  }, [])

  const card = queue[0]
  const grade = async (g: number) => {
    if (!card) return
    const next = schedule(card, g)
    setShown(false); setAnswer('')
    // Una tarjeta fallada vuelve al final de la sesión.
    setQueue(g === 0 ? [...queue.slice(1), { ...card, ...next }] : queue.slice(1))
    if (g > 0) setDone((d) => d + 1)
    await Promise.all([
      supabase.from('flashcards').update(next).eq('id', card.id),
      supabase.from('study_reviews').insert({ card_id: card.id, grade: g }),
    ])
    if (queue.length === 1 && g > 0) onDone()
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea')) return
      if (e.key === ' ' && !shown) { e.preventDefault(); setShown(true) }
      if (shown && ['1', '2', '3', '4'].includes(e.key)) grade(Number(e.key) - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  if (!card) return (
    <Empty icon="check">
      {done ? 'Terminaste el repaso de este plan por hoy.' : 'No hay tarjetas pendientes hoy en este plan.'}
      {upcoming.length > 0 && <div className="small" style={{ marginTop: 10 }}>Siguientes: {upcoming.map((u) => `${new Date(u.due + 'T12:00').toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric' })} (${u.n})`).join(', ')}</div>}
      <div className="small" style={{ marginTop: 10 }}>Prueba la modalidad Cuestionario o crea tarjetas desde un tema.</div>
    </Empty>
  )
  return (
    <div className="review">
      <p className="small muted">{done} repasadas, {queue.length} pendientes</p>
      <div className="review-card" key={card.id + (shown ? 'b' : 'f')}>
        <div className="review-front">{card.front}</div>
        {write && !shown && (
          <textarea className="textarea recall-answer" rows={3} autoFocus placeholder="Escribe tu respuesta antes de verla" value={answer} onChange={(e) => setAnswer(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) setShown(true) }} />
        )}
        {shown && (
          <>
            <hr />
            {write && answer.trim() && <><div className="tiny muted">Tu respuesta</div><div className="recall-mine small">{answer}</div><div className="tiny muted" style={{ marginTop: 12 }}>Respuesta</div></>}
            <div className="review-back">{card.back}</div>
            {card.source && <div className="tiny muted" style={{ marginTop: 12 }}>{card.source}</div>}
          </>
        )}
      </div>
      {!shown ? (
        <button className="btn primary lg" onClick={() => setShown(true)}>{write ? 'Comparar' : 'Mostrar respuesta'}</button>
      ) : (
        <div className="grade-row">
          {GRADES.map((g) => (
            <button key={g.value} className={`btn ${g.value === 0 ? 'ghost danger' : g.value === 2 ? 'primary' : 'ghost'}`} onClick={() => grade(g.value)}>
              {g.label}<span className="tiny">{nextLabel(card, g.value)}</span>
            </button>
          ))}
        </div>
      )}
      <p className="tiny muted">{write ? 'Ctrl más Enter compara; 1 a 4 califican.' : 'Espacio muestra la respuesta; 1 a 4 califican.'}</p>
    </div>
  )
}

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F']
type Item = QuizQuestion & { quiz: string }

/** Cuestionario rápido: 10 preguntas de opción múltiple tomadas de las evaluaciones del plan. */
function QuizMode({ planId, plans }: { planId: string; plans: StudyPlan[] }) {
  const toast = useToast()
  const [pool, setPool] = useState<Item[] | null>(null)
  const [round, setRound] = useState(0)
  const [i, setI] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [right, setRight] = useState(0)
  const [busy, setBusy] = useState(false)

  const load = () => {
    let q = supabase.from('quizzes').select('id,title,plan_id,questions').order('created_at', { ascending: false }).limit(60)
    if (planId) q = q.eq('plan_id', planId)
    q.then(({ data }) => {
      const items = ((data ?? []) as Pick<Quiz, 'id' | 'title' | 'questions'>[]).flatMap((z) =>
        z.questions.filter((x) => x.type === 'mcq' && x.options?.length > 1).map((x) => ({ ...x, quiz: z.title })))
      setPool(items)
    })
  }
  useEffect(load, [planId])
  const items = useMemo(() => shuffle(pool ?? []).slice(0, 10), [pool, round])

  // Sin preguntas: arma una práctica con IA del siguiente tema del plan (o los del mes).
  const create = async () => {
    const target = planId || plans[0]?.id
    if (!target) { toast('Crea primero un plan de estudio'); return }
    setBusy(true)
    const { data } = await supabase.from('study_topics').select('*').eq('plan_id', target).is('parent_id', null)
    const topics = (data as StudyTopic[]) ?? []
    const month = topics.filter((t) => t.month === monthKey())
    const nx = nextTopic(topics, await loadProgress([target]))
    const chosen = (month.length ? month : nx ? [nx] : topics).slice(0, 4)
    if (!chosen.length) { setBusy(false); toast('El plan no tiene temas'); return }
    const r = await ia<{ title: string; questions: QuizQuestion[] }>('quiz', { topic_ids: chosen.map((t) => t.id), kind: 'practica', n_mcq: 10, n_open: 0 })
    if (r.error !== undefined) { setBusy(false); toast(r.error); return }
    const { error } = await supabase.from('quizzes').insert({
      plan_id: target, topic_id: chosen.length === 1 ? chosen[0].id : null, title: `Práctica de ${chosen.map((t) => t.title).join(', ')}`.slice(0, 200), kind: 'practica', questions: r.data.questions,
    })
    setBusy(false)
    if (error) toast(error.message)
    else { setRound((x) => x + 1); setI(0); setRight(0); setPicked(null); load() }
  }

  if (!pool) return <Skeleton n={1} h={260} />
  if (busy) return <div className="thinking"><span />Preparando 10 preguntas con tus fuentes y guías recientes</div>
  if (!items.length) return (
    <Empty icon="quiz">
      Aún no hay preguntas de este plan.
      <div style={{ marginTop: 12 }}><button className="btn primary" onClick={create}><Icon name="quiz" />Crear cuestionario</button></div>
    </Empty>
  )
  if (i >= items.length) return (
    <Empty icon="check">
      {right} de {items.length} correctas.
      <div className="row" style={{ marginTop: 12, justifyContent: 'center' }}>
        <button className="btn ghost" onClick={() => { setRound((x) => x + 1); setI(0); setRight(0); setPicked(null) }}>Otra ronda</button>
        <button className="btn primary" onClick={create}>Preguntas nuevas</button>
      </div>
    </Empty>
  )
  const q = items[i]
  return (
    <div className="review">
      <p className="small muted">Pregunta {i + 1} de {items.length}, {right} correctas</p>
      <div className="review-card" key={round + '-' + i}>
        <div className="tiny muted">{q.topic || q.quiz}</div>
        <p className="review-front" style={{ fontSize: 19 }}>{q.stem}</p>
        <div className="options">
          {q.options.map((o, k) => {
            const cls = picked === null ? '' : k === q.answer_index ? ' right' : picked === k ? ' wrong' : ''
            return (
              <button key={k} className={`option${cls}`} disabled={picked !== null} onClick={() => { setPicked(k); if (k === q.answer_index) setRight((r) => r + 1) }}>
                <span className="letter">{LETTERS[k]}</span><span>{o}</span>
              </button>
            )
          })}
        </div>
        {picked !== null && (
          <div className="feedback" style={{ marginTop: 12 }}>
            {q.explanation && <p className="small">{q.explanation}</p>}
            {q.citation && <p className="tiny muted">{q.citation}</p>}
          </div>
        )}
      </div>
      {picked !== null && <button className="btn primary lg" onClick={() => { setI(i + 1); setPicked(null) }}>{i + 1 < items.length ? 'Siguiente' : 'Ver resultado'}</button>}
    </div>
  )
}

function shuffle<T>(a: T[]) {
  const b = [...a]
  for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]] }
  return b
}
