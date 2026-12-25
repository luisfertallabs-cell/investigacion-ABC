import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { GRADES, LEVELS, isNew, levelLabel, nextLabel, retrievability, schedule, sessionOrder } from '../../lib/srs'
import { useAuth } from '../../lib/auth'
import { Diagram } from '../../components/study/Diagram'
import GenerateModal from '../../components/study/Generate'
import { isoDate, today } from '../../lib/format'
import { ia } from '../../lib/ia'
import { generateCards, monthKey } from '../../lib/study'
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

/** Repaso por plan, tema y nivel, con tres modalidades: tarjetas, respuesta escrita o cuestionario. */
export default function Review() {
  const { profile, refreshProfile } = useAuth()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const topicId = params.get('tema')
  const plan = params.get('plan') ?? ''
  const level = Number(params.get('nivel')) || 0
  const mode = (params.get('modo') as Mode) || 'tarjetas'
  const [plans, setPlans] = useState<StudyPlan[]>([])
  const [topic, setTopic] = useState<StudyTopic | null>(null)
  const [due, setDue] = useState<Flashcard[] | null>(null)
  const [fresh, setFresh] = useState<Flashcard[]>([])
  const [later, setLater] = useState<Flashcard[]>([])
  const [learned, setLearned] = useState(0)
  const newLeft = due && fresh.length ? Math.max(0, (profile?.new_cards_per_day ?? 20) - learned) : 0
  const [gen, setGen] = useState(false)

  const loadDue = async () => {
    if (!profile) return
    const t = isoDate(today())
    let q = supabase.from('flashcards').select('*').eq('suspended', false).not('stability', 'is', null).lte('due', t).order('due').limit(1000)
    let qn = supabase.from('flashcards').select('*').eq('suspended', false).is('stability', null).order('level').order('created_at').limit(1000)
    let ql = supabase.from('flashcards').select('*').eq('suspended', false).not('stability', 'is', null).gt('due', t).order('due').limit(1000)
    if (topicId) { q = q.eq('topic_id', topicId); qn = qn.eq('topic_id', topicId); ql = ql.eq('topic_id', topicId) }
    const [{ data, error }, { data: nw }, { data: lt }, { count: learned }] = await Promise.all([
      q, qn, ql,
      supabase.from('study_reviews').select('id', { count: 'exact', head: true }).eq('user_id', profile.id).is('elapsed_days', null).gte('reviewed_at', `${t}T00:00:00`),
    ])
    if (error) {
      // Sin la migración 26 todavía: el repaso funciona como antes.
      let qo = supabase.from('flashcards').select('*').eq('suspended', false).order('due').limit(2000)
      if (topicId) qo = qo.eq('topic_id', topicId)
      const { data: old } = await qo
      const all = ((old ?? []) as Flashcard[]).map((c) => ({ ...c, level: c.level ?? 2 }))
      setDue(all.filter((c) => c.due <= t))
      setLater(all.filter((c) => c.due > t))
      setFresh([])
      return
    }
    setDue((data as Flashcard[]) ?? [])
    setFresh((nw as Flashcard[]) ?? [])
    setLater((lt as Flashcard[]) ?? [])
    setLearned(learned ?? 0)
  }
  useEffect(() => {
    supabase.from('study_plans').select('*').order('created_at').then(({ data }) => setPlans((data as StudyPlan[]) ?? []))
  }, [])
  useEffect(() => {
    if (topicId) supabase.from('study_topics').select('*').eq('id', topicId).maybeSingle().then(({ data }) => setTopic(data as StudyTopic | null))
    else setTopic(null)
  }, [topicId])
  useEffect(() => { loadDue() }, [topicId, profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params)
    if (v) next.set(k, v); else next.delete(k)
    setParams(next, { replace: true })
  }
  const byPlan = (c: Flashcard, p = plan) => (p === NO_PLAN ? !c.plan_id : !p || c.plan_id === p)
  // Primero lo que toca hoy y las nuevas dentro del límite diario; si con los filtros elegidos
  // no queda nada, se estudia por adelantado todo lo demás de inmediato (nunca hay que esperar).
  const byLevel = (c: Flashcard) => !level || c.level === level
  const today_ = useMemo(() => {
    if (!due) return null
    return [...due.filter((c) => byPlan(c)), ...fresh.filter((c) => byPlan(c)).slice(0, newLeft)]
  }, [due, fresh, newLeft, plan]) // eslint-disable-line react-hooks/exhaustive-deps
  const rest = useMemo(() => {
    if (!due) return []
    const extra = fresh.filter((c) => byPlan(c)).slice(newLeft)
    return [...later.filter((c) => byPlan(c)).sort((a, b) => retrievability(a) - retrievability(b)), ...extra]
  }, [due, fresh, later, newLeft, plan]) // eslint-disable-line react-hooks/exhaustive-deps
  const todayCards = (today_ ?? []).filter(byLevel)
  const ahead = !!today_ && !todayCards.length
  const cards = ahead ? rest.filter(byLevel) : todayCards
  const pool = today_ === null ? null : ahead ? rest : today_
  const countFor = (p: string) => {
    const d = (due ?? []).filter((c) => byPlan(c, p)).length + Math.min(newLeft, fresh.filter((c) => byPlan(c, p)).length)
    return d || later.filter((c) => byPlan(c, p)).length + fresh.filter((c) => byPlan(c, p)).length
  }
  const levelCount = (l: number) => (pool ?? []).filter((c) => !l || c.level === l).length
  const hasLoose = [...(due ?? []), ...fresh, ...later].some((c) => !c.plan_id)

  return (
    <>
      <Link to={topicId ? `/estudio/tema/${topicId}` : '/estudio'} className="back"><Icon name="back" />{topicId ? 'Tema' : 'Estudio'}</Link>
      <div className="page-head">
        <div><div className="eyebrow">Repaso</div><h1>{topic ? topic.title : 'Repasar'}</h1></div>
        <div className="row wrap">
          <label className="row small muted" style={{ gap: 8 }} title="Tarjetas nuevas que entran cada día además del repaso">
            Nuevas al día
            <select className="select" style={{ width: 84 }} value={profile?.new_cards_per_day ?? 20} onChange={async (e) => {
              const { error } = await supabase.from('profiles').update({ new_cards_per_day: Number(e.target.value) }).eq('id', profile!.id)
              if (error) toast(error.message); else await refreshProfile()
            }}>
              {[0, 10, 20, 30, 50, 100].map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </label>
          <button className="btn ghost" onClick={() => setGen(true)}><Icon name="plus" />Generar</button>
        </div>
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
        {mode !== 'cuestionario' && (
          <div className="pill-row" role="tablist" aria-label="Nivel">
            <button className={`pill${!level ? ' on' : ''}`} onClick={() => set('nivel', '')}>Todos los niveles</button>
            {LEVELS.map((l) => (
              <button key={l.value} className={`pill${level === l.value ? ' on' : ''}`} title={l.hint} onClick={() => set('nivel', String(l.value))}>{l.value} {l.label}<span className="n">{levelCount(l.value) || ''}</span></button>
            ))}
          </div>
        )}
        <Segmented value={mode} options={MODES} onChange={(v) => set('modo', v === 'tarjetas' ? '' : v)} />
      </div>
      <div className="rise" key={mode + plan + level}>
        {mode === 'cuestionario'
          ? <QuizMode planId={plan && plan !== NO_PLAN ? plan : ''} topicId={topicId} plans={plans} />
          : !pool ? <Skeleton n={1} h={320} />
          : <CardsMode key={(ahead ? 'a' : 'h') + cards.length} cards={cards} startAhead={ahead} topic={topic} write={mode === 'escribir'} topicId={topicId} level={level} plan={plan} onDone={loadDue} onGenerate={() => setGen(true)} />}
      </div>
      {gen && <GenerateModal topic={topic} onClose={() => setGen(false)} onDone={loadDue} />}
    </>
  )
}

function CardsMode({ cards, startAhead, topic, write, topicId, level, plan, onDone, onGenerate }: {
  cards: Flashcard[]; startAhead: boolean; topic: StudyTopic | null; write: boolean; topicId: string | null; level: number; plan: string; onDone: () => void; onGenerate: () => void
}) {
  const toast = useToast()
  const { profile } = useAuth()
  const [queue, setQueue] = useState<Flashcard[]>(() => startAhead ? cards : sessionOrder(cards))
  const [shown, setShown] = useState(false)
  const [answer, setAnswer] = useState('')
  const [done, setDone] = useState(0)
  const [ahead, setAhead] = useState(startAhead)
  const [making, setMaking] = useState('')

  /** Al terminar: seguir con todo lo demás del filtro, aunque no toque todavía. */
  const studyMore = async () => {
    let q = supabase.from('flashcards').select('*').eq('suspended', false)
    if (topicId) q = q.eq('topic_id', topicId)
    if (level) q = q.eq('level', level)
    if (plan === NO_PLAN) q = q.is('plan_id', null)
    else if (plan) q = q.eq('plan_id', plan)
    const { data } = await q.limit(1000)
    const list = ((data as Flashcard[]) ?? []).sort((a, b) => retrievability(a) - retrievability(b))
    if (!list.length) return false
    setAhead(true)
    setQueue(list)
    return true
  }

  /** Sin tarjetas en este filtro: las crea en el momento y empieza. */
  const makeNow = async () => {
    if (!profile) return
    setMaking('Creando tarjetas')
    const r = await generateCards({ topic, n: 12, level, diagrams: true, plan_id: plan && plan !== NO_PLAN ? plan : null }, setMaking)
    setMaking('')
    if ('error' in r && r.error) { toast(r.error); return }
    if (!(await studyMore())) onDone()
  }

  const card = queue[0]
  const grade = async (g: number) => {
    if (!card) return
    const elapsed = card.last_review ? (Date.now() - new Date(card.last_review).getTime()) / 86400000 : null
    const next = schedule(card, g)
    setShown(false); setAnswer('')
    // Una tarjeta fallada vuelve al final de la sesión.
    setQueue(g === 0 ? [...queue.slice(1), { ...card, ...next }] : queue.slice(1))
    if (g > 0) setDone((d) => d + 1)
    const [{ error }] = await Promise.all([
      supabase.from('flashcards').update(next).eq('id', card.id),
      supabase.from('study_reviews').insert({ card_id: card.id, grade: g, level: card.level, stability: next.stability, elapsed_days: elapsed === null ? null : Number(elapsed.toFixed(3)) }),
    ])
    if (error) {
      // Sin la migración 26: guarda solo las columnas de antes.
      const { stability: _s, memory_difficulty: _d, last_review: _l, ...old } = next
      await supabase.from('flashcards').update(old).eq('id', card.id)
    }
    if (queue.length === 1 && g > 0 && !ahead) onDone()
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

  if (making) return <div className="thinking"><span />{making}</div>
  if (!card) return done ? (
    <Empty icon="check">
      Repasaste {done}.
      <div className="row wrap" style={{ marginTop: 14, justifyContent: 'center' }}>
        <button className="btn primary" onClick={() => studyMore()}><Icon name="refresh" />Seguir estudiando</button>
        <button className="btn ghost" onClick={topic ? makeNow : onGenerate}><Icon name="plus" />Más tarjetas</button>
      </div>
    </Empty>
  ) : (
    <Empty icon="cards">
      {topic ? `Aún no tienes tarjetas de ${topic.title}.` : 'Aún no tienes tarjetas aquí.'}
      <div className="row wrap" style={{ marginTop: 14, justifyContent: 'center' }}>
        <button className="btn primary" onClick={topic ? makeNow : onGenerate}><Icon name="plus" />Crear tarjetas y empezar</button>
      </div>
    </Empty>
  )
  const fresh = isNew(card)
  return (
    <div className="review">
      <p className="small muted">{done} repasadas, {queue.length} pendientes{ahead ? ', por adelantado' : ''}</p>
      <div className="review-card" key={card.id + (shown ? 'b' : 'f')}>
        <div className="review-meta tiny">
          <span className={`level-tag l${card.level}`}>{card.level} {levelLabel(card.level)}</span>
          {fresh ? <span className="muted">Nueva</span> : <span className="muted">Recuerdo estimado {Math.round(retrievability(card) * 100)} %</span>}
        </div>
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
            {card.diagram && <Diagram code={card.diagram} title={`Diagrama de ${card.front}`} />}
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
function QuizMode({ planId, topicId, plans }: { planId: string; topicId: string | null; plans: StudyPlan[] }) {
  const toast = useToast()
  const [pool, setPool] = useState<Item[] | null>(null)
  const [round, setRound] = useState(0)
  const [i, setI] = useState(0)
  const [picked, setPicked] = useState<number | null>(null)
  const [right, setRight] = useState(0)
  const [busy, setBusy] = useState(false)

  const load = () => {
    let q = supabase.from('quizzes').select('id,title,plan_id,questions').order('created_at', { ascending: false }).limit(60)
    if (topicId) q = q.eq('topic_id', topicId)
    else if (planId) q = q.eq('plan_id', planId)
    q.then(({ data }) => {
      const items = ((data ?? []) as Pick<Quiz, 'id' | 'title' | 'questions'>[]).flatMap((z) =>
        z.questions.filter((x) => x.type === 'mcq' && x.options?.length > 1).map((x) => ({ ...x, quiz: z.title })))
      setPool(items)
    })
  }
  useEffect(load, [planId, topicId])
  const items = useMemo(() => shuffle(pool ?? []).slice(0, 10), [pool, round])

  // Sin preguntas: arma una práctica con IA del siguiente tema del plan (o los del mes).
  const create = async () => {
    let chosen: StudyTopic[] = []
    let target = planId || plans[0]?.id
    setBusy(true)
    if (topicId) {
      const { data } = await supabase.from('study_topics').select('*').eq('id', topicId).maybeSingle()
      if (data) { chosen = [data as StudyTopic]; target = (data as StudyTopic).plan_id }
    } else if (target) {
      const { data } = await supabase.from('study_topics').select('*').eq('plan_id', target).is('parent_id', null)
      const topics = (data as StudyTopic[]) ?? []
      const month = topics.filter((t) => t.month === monthKey())
      const nx = nextTopic(topics, await loadProgress([target]))
      chosen = (month.length ? month : nx ? [nx] : topics).slice(0, 4)
    }
    if (!target) { setBusy(false); toast('Crea primero un plan de estudio o usa Generar con un tema'); return }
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
            {q.diagram && <Diagram code={q.diagram} />}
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
