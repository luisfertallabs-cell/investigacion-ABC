import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { examPoints, grade, secs } from '../lib/exams'
import type { Exam, ExamLive, ExamMyResult } from '../lib/types'
import { Empty, Skeleton, useToast } from '../components/ui'
import { Icon } from '../components/Icon'

const LETTERS = 'ABCDEF'

/**
 * Examen de una clase: una pregunta a la vez, sin regresar, con cronómetro. El servidor mide el
 * tiempo de cada respuesta (desde que entrega la pregunta) y califica; los cambios de pestaña o
 * de aplicación se registran solo para los administradores.
 */
export default function ExamView() {
  const { id = '' } = useParams()
  const toast = useToast()
  const [exam, setExam] = useState<Exam | null | undefined>(undefined)
  const [mine, setMine] = useState<ExamMyResult | null | undefined>(undefined)
  const [attempt, setAttempt] = useState<string | null>(null)
  const [live, setLive] = useState<ExamLive | null>(null)
  const [choice, setChoice] = useState<number | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [now, setNow] = useState(Date.now())
  const shownAt = useRef(0)

  const loadResult = useCallback(async () => {
    const { data } = await supabase.rpc('my_exam_result', { e: id })
    setMine((data as ExamMyResult) ?? null)
  }, [id])
  useEffect(() => {
    supabase.from('exams').select('*').eq('id', id).maybeSingle().then(({ data }) => setExam((data as Exam) ?? null))
    loadResult()
  }, [id, loadResult])

  const next = useCallback(async (a: string) => {
    const { data, error } = await supabase.rpc('exam_next', { a })
    if (error) { toast(error.message); return }
    const l = data as ExamLive
    if (l.done) { setLive(null); setAttempt(null); loadResult(); return }
    shownAt.current = Date.now() - l.elapsed_ms
    setChoice(null); setText(''); setLive(l)
  }, [toast, loadResult])

  const start = async () => {
    setBusy(true)
    const { data, error } = await supabase.rpc('start_exam', { e: id })
    setBusy(false)
    if (error) { toast(error.message); return }
    setAttempt(data as string)
    next(data as string)
  }

  // Cronómetro visible.
  useEffect(() => {
    if (!live) return
    const t = window.setInterval(() => setNow(Date.now()), 200)
    return () => window.clearInterval(t)
  }, [live])

  // Cambios de pestaña y pérdida de foco: solo se registran.
  useEffect(() => {
    if (!attempt) return
    const log = (k: string) => { supabase.rpc('exam_focus', { a: attempt, k }).then(() => undefined) }
    const vis = () => log(document.hidden ? 'oculta' : 'visible')
    const blur = () => { if (!document.hidden) log('sin_foco') }
    const focus = () => log('foco')
    document.addEventListener('visibilitychange', vis)
    window.addEventListener('blur', blur)
    window.addEventListener('focus', focus)
    return () => {
      document.removeEventListener('visibilitychange', vis)
      window.removeEventListener('blur', blur)
      window.removeEventListener('focus', focus)
    }
  }, [attempt])

  // Al salir a la mitad, pedir confirmación del navegador.
  useEffect(() => {
    if (!live) return
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [live])

  const answer = async () => {
    if (!attempt || !live || busy) return
    const value = live.kind === 'opcion' ? (choice == null ? null : String(choice)) : text.trim()
    if (value == null || value === '') return
    setBusy(true)
    const { error } = await supabase.rpc('exam_answer', { a: attempt, i: live.idx, ans: value })
    setBusy(false)
    if (error) { toast(error.message); return }
    next(attempt)
  }

  // Teclas: 1 a 6 o A a F eligen, Enter responde.
  useEffect(() => {
    if (!live) return
    const h = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) { if (e.key === 'Enter') answer(); return }
      if (live.kind === 'opcion') {
        const k = /^[1-6]$/.test(e.key) ? Number(e.key) - 1 : LETTERS.indexOf(e.key.toUpperCase())
        if (k >= 0 && k < live.options.length) setChoice(k)
      }
      if (e.key === 'Enter') answer()
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }) // eslint-disable-line react-hooks/exhaustive-deps

  if (exam === undefined || mine === undefined) return <Skeleton n={4} />
  if (!exam) return <Empty icon="quiz">Este examen no existe o no tienes acceso.</Empty>

  const back = <Link className="back" to={exam.class_id ? `/comunidad/${exam.program_id}?tab=clases&video=${exam.class_id}` : `/comunidad/${exam.program_id}?tab=examenes`}><Icon name="back" />{exam.class_id ? 'Volver a la clase' : 'Exámenes del programa'}</Link>

  // Pregunta en curso.
  if (live) {
    const ms = Math.max(0, now - shownAt.current)
    const s = ms / 1000
    const bonus = examPoints(true, ms, live.fast_s, live.slow_s) - 0.85
    const tone = s <= live.fast_s ? '' : s < live.slow_s ? 'soon' : 'late'
    return (
      <div className="exam-page">
        <div className="exam-top">
          <span className="eyebrow">Pregunta {live.idx + 1} de {live.total}</span>
          <span className={`exam-clock ${tone}`} aria-live="off"><Icon name="timer" />{Math.floor(s)} s</span>
        </div>
        <div className="exam-dots" aria-hidden>{Array.from({ length: live.total }, (_, i) => <i key={i} className={i < live.idx ? 'done' : i === live.idx ? 'on' : ''} />)}</div>
        <div className="exam-bonus" title="Bono por rapidez"><i className={tone} style={{ width: `${(bonus / 0.15) * 100}%` }} /></div>
        <div className="exam-bonus-label tiny muted">{s <= live.fast_s ? `Bono completo durante ${Math.ceil(live.fast_s - s)} s más` : s < live.slow_s ? 'El bono por rapidez va bajando' : 'Sin bono por rapidez'}</div>
        <div className="exam-card" key={live.idx} onCopy={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()}>
          <p className="exam-stem">{live.stem}</p>
          {live.kind === 'opcion' ? (
            <div className="options">
              {live.options.map((o, k) => (
                <button key={k} className={`option${choice === k ? ' on' : ''}`} onClick={() => setChoice(k)} disabled={busy}>
                  <span className="letter">{LETTERS[k]}</span><span>{o}</span>
                </button>
              ))}
            </div>
          ) : (
            <input className="input" autoFocus value={text} maxLength={200} onChange={(e) => setText(e.target.value)} placeholder="Respuesta corta, una a tres palabras" autoComplete="off" spellCheck={false} />
          )}
          <div className="row" style={{ justifyContent: 'space-between', marginTop: 16, gap: 10 }}>
            <span className="tiny muted">No se puede regresar a la anterior.</span>
            <button className="btn primary" disabled={busy || (live.kind === 'opcion' ? choice == null : !text.trim())} onClick={answer}>
              {live.idx + 1 === live.total ? 'Responder y terminar' : 'Responder'}
            </button>
          </div>
        </div>
      </div>
    )
  }

  // Resultado.
  if (mine?.finished) {
    return (
      <div className="exam-page">
        {back}
        <div className="page-head"><div><div className="eyebrow">{exam.kind === 'mensual' ? 'Examen del mes' : 'Examen de la clase'}</div><h1>{exam.title}</h1></div></div>
        <div className="score-band">
          <span className="score">{grade(mine.score)}</span>
          <div>
            <div className="strong">{mine.correct} de {mine.n} correctas</div>
            <div className="small" style={{ opacity: 0.8 }}>Tiempo total {secs(mine.total_ms)}{mine.mode === 'competencia' ? ', modo competencia' : ''}</div>
          </div>
        </div>
        {!mine.closed && <p className="small muted" style={{ marginBottom: 14 }}>Las respuestas correctas y sus explicaciones aparecen cuando se cierre el examen.</p>}
        <ol className="quiz">
          {(mine.items ?? []).map((it) => (
            <li key={it.idx} className={it.correct ? 'ok' : 'bad'}>
              <div className="tiny muted">{it.objective}</div>
              <p className="stem">{it.stem}</p>
              <p className="small"><span className="muted">Tu respuesta: </span>{it.answer || 'sin respuesta'}{', '}{it.correct ? 'correcta' : 'incorrecta'}, {secs(it.ms)}, {grade(Math.round(it.points * 100) / 100)} puntos</p>
              {mine.closed && it.right && !it.correct && <p className="small"><span className="muted">Correcta: </span>{it.right}</p>}
              {mine.closed && it.explanation && <div className="feedback"><p className="small">{it.explanation}</p></div>}
            </li>
          ))}
        </ol>
      </div>
    )
  }

  // Antes de empezar (o para continuar).
  const started = !!mine && mine.finished === false && mine.total != null
  return (
    <div className="exam-page">
      {back}
      <div className="page-head"><div><div className="eyebrow">{exam.kind === 'mensual' ? 'Examen del mes' : 'Examen de la clase'}</div><h1>{exam.title}</h1></div></div>
      {exam.status !== 'abierto' ? <Empty icon="quiz">{exam.status === 'cerrado' ? 'El examen ya se cerró.' : 'El examen aún no está abierto.'}</Empty> : (
        <div className="exam-card exam-intro">
          <p>{started ? `Vas en la pregunta ${(mine!.current ?? 0) + 1} de ${mine!.total}. El tiempo de la pregunta en curso siguió corriendo.` : `Son ${exam.n_questions} preguntas prácticas sobre ${exam.kind === 'mensual' ? 'las clases del mes' : 'la clase'}, distintas para cada residente.`}</p>
          <ol className="exam-rules">
            <li>Una pregunta a la vez; al responder no se puede regresar.</li>
            <li>{exam.mode === 'bono'
              ? `Cada respuesta correcta vale 0.85 más un bono por rapidez de hasta 0.15: completo si respondes en ${exam.fast_s} s o menos, y baja hasta 0 a los ${exam.slow_s} s.`
              : 'Cada respuesta correcta cuenta, y con todo correcto la calificación va de 8.5 a 10 según tu tiempo dentro del grupo.'}</li>
            <li>El cronómetro corre desde que aparece la pregunta, aunque cierres la ventana.</li>
            <li>Los cambios de pestaña o de aplicación quedan registrados para los administradores.</li>
          </ol>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn primary" disabled={busy} onClick={start}><Icon name="quiz" />{started ? 'Continuar' : 'Empezar'}</button>
          </div>
        </div>
      )}
    </div>
  )
}
