import { useEffect, useState } from 'react'
import { Diagram } from '../../components/study/Diagram'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { ia } from '../../lib/ia'
import { fmtDate } from '../../lib/format'
import type { Quiz, QuizAttempt } from '../../lib/types'
import { Empty, Skeleton, useToast } from '../../components/ui'
import { Icon } from '../../components/Icon'

const LETTERS = 'ABCDEFGH'

/** Contestar una evaluación, calificar (opción múltiple local, abiertas con IA) y ver intentos. */
export default function QuizView() {
  const { id } = useParams()
  const { profile } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const [quiz, setQuiz] = useState<Quiz | null | undefined>(undefined)
  const [attempts, setAttempts] = useState<QuizAttempt[]>([])
  const [answers, setAnswers] = useState<(number | string | null)[]>([])
  const [result, setResult] = useState<QuizAttempt | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    supabase.from('quizzes').select('*').eq('id', id).maybeSingle().then(({ data }) => {
      setQuiz((data as Quiz) ?? null)
      if (data) setAnswers((data as Quiz).questions.map(() => null))
    })
    supabase.from('quiz_attempts').select('*').eq('quiz_id', id).eq('user_id', profile?.id ?? '').order('created_at', { ascending: false }).then(({ data }) => setAttempts((data as QuizAttempt[]) ?? []))
  }, [id, profile?.id])

  if (quiz === undefined) return <Skeleton n={4} />
  if (!quiz) return <Empty icon="quiz">Evaluación no encontrada o sin acceso</Empty>
  const qs = quiz.questions

  const submit = async () => {
    const blank = answers.filter((a) => a === null || a === '').length
    if (blank && !confirm(`Quedan ${blank} preguntas sin responder. ¿Calificar de todos modos?`)) return
    setBusy(true)
    const feedback = qs.map((q, i) => q.type === 'mcq'
      ? { score: answers[i] === q.answer_index ? 1 : 0, feedback: q.explanation, citation: q.citation ?? '' }
      : { score: 0, feedback: '', citation: q.citation ?? '' })
    const open = qs.map((q, i) => ({ q, i })).filter((x) => x.q.type === 'open')
    let overall = ''
    if (open.length) {
      const r = await ia<{ items: { score: number; feedback: string; citation: string }[]; overall: string }>('grade', {
        items: open.map(({ q, i }) => ({ stem: q.stem, model_answer: q.model_answer, rubric: q.rubric, citation: q.citation ?? '', answer: String(answers[i] ?? '') })),
      })
      if (r.error !== undefined) toast(`Las abiertas no se calificaron: ${r.error}`)
      else {
        open.forEach(({ i, q }, k) => { feedback[i] = { score: Math.max(0, Math.min(1, r.data.items[k]?.score ?? 0)), feedback: r.data.items[k]?.feedback ?? '', citation: r.data.items[k]?.citation || q.citation || '' } })
        overall = r.data.overall
      }
    }
    const score = Math.round((feedback.reduce((a, f) => a + f.score, 0) / qs.length) * 100)
    const { data, error } = await supabase.from('quiz_attempts').insert({ quiz_id: quiz.id, answers, feedback, score }).select('*').single()
    setBusy(false)
    if (error) { toast(error.message); return }
    const att = { ...(data as QuizAttempt), overall } as QuizAttempt & { overall: string }
    setResult(att)
    setAttempts((a) => [att, ...a])
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const review = result
  const back = quiz.topic_id ? `/estudio/tema/${quiz.topic_id}` : `/estudio/plan/${quiz.plan_id}`

  return (
    <>
      <Link to={back} className="back"><Icon name="back" />{quiz.topic_id ? 'Tema' : 'Plan'}</Link>
      <div className="page-head">
        <div>
          <div className="eyebrow">{quiz.kind === 'mensual' ? 'Examen mensual' : quiz.kind === 'final' ? 'Examen final' : 'Práctica'}</div>
          <h1>{quiz.title}</h1>
          <p className="small muted" style={{ marginTop: 6 }}>{qs.length} preguntas{attempts.length ? `, mejor resultado ${Math.max(...attempts.map((a) => a.score ?? 0))}` : ''}</p>
        </div>
        <div className="row">
          {review && <button className="btn ghost" onClick={() => { setResult(null); setAnswers(qs.map(() => null)) }}><Icon name="refresh" />Nuevo intento</button>}
          {quiz.user_id === profile?.id && (
            <button className="btn quiet" aria-label="Eliminar evaluación" title="Eliminar evaluación" onClick={async () => {
              if (!confirm('¿Eliminar la evaluación con sus intentos? Se puede restaurar en Eliminados durante 30 días.')) return
              await supabase.from('quizzes').delete().eq('id', quiz.id)
              nav(back)
            }}><Icon name="trash" /></button>
          )}
        </div>
      </div>

      {review && (
        <div className="score-band">
          <div className="score">{review.score}</div>
          <div>
            <div className="strong">{(review.score ?? 0) >= 80 ? 'Dominado' : (review.score ?? 0) >= 60 ? 'Aprobado, con puntos por reforzar' : 'Por reforzar'}</div>
            {(review as QuizAttempt & { overall?: string }).overall && <p className="small" style={{ marginTop: 4 }}>{(review as QuizAttempt & { overall?: string }).overall}</p>}
          </div>
        </div>
      )}

      <ol className="quiz">
        {qs.map((q, i) => {
          const fb = review?.feedback[i]
          return (
            <li key={i} className={fb ? (fb.score >= 0.8 ? 'ok' : fb.score >= 0.4 ? 'mid' : 'bad') : ''}>
              {q.topic && <div className="tiny muted">{q.topic}</div>}
              <p className="stem">{q.stem}</p>
              {q.type === 'mcq' ? (
                <div className="options">
                  {q.options.map((o, k) => {
                    const chosen = answers[i] === k
                    const cls = review ? (k === q.answer_index ? ' right' : chosen ? ' wrong' : '') : chosen ? ' on' : ''
                    return (
                      <button key={k} className={`option${cls}`} disabled={!!review} onClick={() => setAnswers((a) => a.map((x, j) => (j === i ? k : x)))}>
                        <span className="letter">{LETTERS[k]}</span><span>{o}</span>
                      </button>
                    )
                  })}
                </div>
              ) : (
                <textarea className="textarea" rows={5} disabled={!!review} placeholder="Tu respuesta" value={String(answers[i] ?? '')} onChange={(e) => setAnswers((a) => a.map((x, j) => (j === i ? e.target.value : x)))} />
              )}
              {fb && (
                <div className="feedback">
                  {q.type === 'open' && <div className="tiny strong">{Math.round(fb.score * 100)} de 100</div>}
                  {fb.feedback && <p className="small">{fb.feedback}</p>}
                  {q.diagram && <Diagram code={q.diagram} />}
                  {(fb.citation || q.citation) && <p className="tiny cite"><span className="strong">Fuente:</span> {fb.citation || q.citation}</p>}
                  {q.type === 'open' && q.model_answer && <details className="small"><summary>Respuesta modelo</summary><p>{q.model_answer}</p></details>}
                </div>
              )}
            </li>
          )
        })}
      </ol>

      {!review && (
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 20 }}>
          <span className="small muted">{answers.filter((a) => a !== null && a !== '').length} de {qs.length} respondidas</span>
          <button className="btn primary" disabled={busy} onClick={submit}>{busy ? 'Calificando' : 'Calificar'}</button>
        </div>
      )}

      {attempts.length > 0 && (
        <section style={{ marginTop: 32 }}>
          <div className="section-head"><h2>Intentos</h2></div>
          <div className="list">
            {attempts.map((a) => <div key={a.id} className="list-row"><span>{fmtDate(a.created_at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span><span className="strong">{a.score}</span></div>)}
          </div>
        </section>
      )}
    </>
  )
}
