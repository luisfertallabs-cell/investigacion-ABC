import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { ia } from '../../lib/ia'
import { monthKey, monthLabel } from '../../lib/study'
import { fmtDate } from '../../lib/format'
import { loadProgress, nextTopic, percent, setProgress, type TopicStatus } from '../../lib/progress'
import type { Quiz, QuizQuestion, StudyPlan, StudyTopic } from '../../lib/types'
import { Empty, Field, Modal, Progress, Skeleton, useToast } from '../../components/ui'
import { Icon } from '../../components/Icon'
import Rename from '../../components/Rename'
import { SendPlanModal } from '../../components/study/PlanShare'

export default function PlanView() {
  const { id } = useParams()
  const { profile } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const [plan, setPlan] = useState<StudyPlan | null | undefined>(undefined)
  const [topics, setTopics] = useState<StudyTopic[]>([])
  const [quizzes, setQuizzes] = useState<Quiz[]>([])
  const [program, setProgram] = useState<string>('')
  const [editor, setEditor] = useState(false)
  const [adding, setAdding] = useState<string | null>(null)
  const [busyMonth, setBusyMonth] = useState('')
  const [progress, setProg] = useState<Map<string, TopicStatus>>(new Map())
  const [sharing, setSharing] = useState(false)

  const load = async () => {
    const { data: p } = await supabase.from('study_plans').select('*').eq('id', id).maybeSingle()
    setPlan((p as StudyPlan) ?? null)
    if (!p) return
    const [{ data: ts }, { data: qs }, { data: can }] = await Promise.all([
      supabase.from('study_topics').select('*').eq('plan_id', id).order('month', { nullsFirst: false }).order('position'),
      supabase.from('quizzes').select('*').eq('plan_id', id).order('created_at', { ascending: false }),
      supabase.rpc('can_edit_plan', { p: id }),
    ])
    setTopics((ts as StudyTopic[]) ?? [])
    setProg(await loadProgress([String(id)]))
    setQuizzes((qs as Quiz[]) ?? [])
    setEditor(!!can)
    if (p.program_id) {
      const { data: pr } = await supabase.from('programs').select('name').eq('id', p.program_id).maybeSingle()
      setProgram(pr?.name ?? '')
    }
  }
  useEffect(() => { load() }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  const months = useMemo(() => {
    const parents = topics.filter((t) => !t.parent_id)
    const map = new Map<string, StudyTopic[]>()
    for (const t of parents) {
      const k = t.month ?? ''
      map.set(k, [...(map.get(k) ?? []), t])
    }
    return [...map.entries()].sort(([a], [b]) => (a || '9').localeCompare(b || '9'))
  }, [topics])
  const subsOf = (pid: string) => topics.filter((t) => t.parent_id === pid)
  const current = monthKey()
  const stats = percent(topics, progress)
  const next = nextTopic(topics, progress)
  const toggle = async (t: StudyTopic) => {
    const was = progress.get(t.id)
    const now: TopicStatus | null = was === 'dominado' ? null : 'dominado'
    setProg((m) => { const c = new Map(m); if (now) c.set(t.id, now); else c.delete(t.id); return c })
    const err = await setProgress(t.id, now)
    if (err) { toast(err); setProg((m) => { const c = new Map(m); if (was) c.set(t.id, was); else c.delete(t.id); return c }) }
  }

  const monthlyExam = async (month: string, list: StudyTopic[]) => {
    setBusyMonth(month)
    const r = await ia<{ title: string; questions: QuizQuestion[] }>('quiz', { topic_ids: list.map((t) => t.id), kind: 'mensual', n_mcq: 20, n_open: 3 })
    if (r.error !== undefined) { setBusyMonth(''); toast(r.error); return }
    const { data, error } = await supabase.from('quizzes').insert({
      plan_id: id, title: `Examen de ${monthLabel(month).toLowerCase()}`, kind: 'mensual', month: month || null, shared: editor, questions: r.data.questions,
    }).select('id').single()
    setBusyMonth('')
    if (error || !data) toast(error?.message ?? 'No se pudo guardar')
    else nav(`/estudio/evaluacion/${data.id}`)
  }

  const removePlan = async () => {
    if (!confirm('¿Eliminar el plan con sus temas y evaluaciones? Las tarjetas se conservan. Se puede restaurar en Eliminados durante 30 días.')) return
    await supabase.from('study_plans').delete().eq('id', id)
    nav('/estudio')
  }

  if (plan === undefined) return <Skeleton n={4} />
  if (!plan) return <Empty icon="book">Plan no encontrado o sin acceso</Empty>

  return (
    <>
      <Link to="/estudio" className="back"><Icon name="back" />Estudio</Link>
      <div className="page-head">
        <div>
          <div className="eyebrow">{program ? `Programa ${program}` : 'Plan personal'}</div>
          <div className="title-row"><h1>{plan.title}</h1>{editor && <Rename table="study_plans" id={plan.id} value={plan.title} what="nombre del plan" onDone={(title) => setPlan({ ...plan, title })} />}</div>
          <p className="muted small" style={{ marginTop: 6 }}>
            {plan.start_date ? `${fmtDate(plan.start_date)} al ${fmtDate(plan.end_date)}` : 'Sin periodo'}{plan.description ? `, ${plan.description}` : ''}{plan.copied_at ? `, copia recibida el ${fmtDate(plan.copied_at)}` : ''}
          </p>
        </div>
        <div className="row wrap">
          <Link to={`/estudio/fuentes?plan=${plan.id}`} className="btn ghost"><Icon name="book" />Fuentes</Link>
          {editor && <button className="btn ghost" onClick={() => setAdding('')}><Icon name="plus" />Tema</button>}
          {editor && <button className="btn ghost" onClick={() => setSharing(true)}><Icon name="send" />Compartir</button>}
          {plan.user_id === profile?.id && <button className="btn quiet" onClick={removePlan} aria-label="Eliminar plan"><Icon name="trash" /></button>}
        </div>
      </div>

      {stats.total > 0 && (
        <div className="card plan-progress">
          <div>
            <div className="small muted">Tu avance</div>
            <div className="plan-progress-n"><b>{stats.pct}%</b><span className="small muted">{stats.done} de {stats.total} temas dominados</span></div>
            <Progress value={stats.pct} />
          </div>
          {next ? (
            <Link to={`/estudio/tema/${next.id}`} className="btn primary"><Icon name="arrow" />Siguiente: {next.title}</Link>
          ) : <span className="chip ok">Plan completo</span>}
        </div>
      )}

      {!months.length ? <Empty icon="book">Este plan aún no tiene temas{editor ? '; agrégalos con el botón Tema' : ''}</Empty> : (
        <div className="stack" style={{ gap: 28 }}>
          {months.map(([m, list]) => (
            <section key={m} className={`month-block${m === current ? ' now' : ''}`}>
              <div className="section-head">
                <h2>{monthLabel(m || null)}{m === current && <span className="chip brand" style={{ marginLeft: 10 }}>Este mes</span>}</h2>
                <div className="row">
                  {editor && <button className="btn quiet sm" onClick={() => setAdding(m)}><Icon name="plus" />Tema</button>}
                  <button className="btn ghost sm" disabled={!!busyMonth} onClick={() => monthlyExam(m, list)}>
                    <Icon name="quiz" />{busyMonth === m ? 'Preparando examen' : 'Examen del mes'}
                  </button>
                </div>
              </div>
              <div className="list">
                {list.map((t) => (
                  <Link key={t.id} to={`/estudio/tema/${t.id}`} className={`list-row${progress.get(t.id) === 'dominado' ? ' mastered' : ''}`}>
                    <button type="button" className={`task-check${progress.get(t.id) === 'dominado' ? ' on' : ''}`} aria-label={progress.get(t.id) === 'dominado' ? 'Quitar de dominados' : 'Marcar como dominado'} title="Dominado"
                      onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggle(t) }}>{progress.get(t.id) === 'dominado' && <Icon name="check" />}</button>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="strong">{t.title}</div>
                      {subsOf(t.id).length > 0 && <div className="small muted clamp">{subsOf(t.id).map((s) => s.title).join(', ')}</div>}
                    </div>
                    <span className="row tiny muted" style={{ gap: 8 }}>{next?.id === t.id ? <span className="chip brand">Siguiente</span> : t.guide ? 'Guía lista' : ''}<Icon name="chevron" /></span>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      <section className="section">
        <div className="section-head"><h2>Evaluaciones</h2></div>
        {!quizzes.length ? <p className="small muted">Genera el examen de cada mes o una práctica desde cada tema.</p> : (
          <div className="list">
            {quizzes.map((q) => (
              <Link key={q.id} to={`/estudio/evaluacion/${q.id}`} className="list-row">
                <div>
                  <div className="strong title-row">{q.title}{q.user_id === profile?.id && <Rename table="quizzes" id={q.id} value={q.title} what="nombre de la evaluación" className="icon-btn sm" onDone={(title) => setQuizzes((all) => all.map((x) => x.id === q.id ? { ...x, title } : x))} />}</div>
                  <div className="tiny muted">{q.kind === 'mensual' ? 'Mensual' : q.kind === 'final' ? 'Final' : 'Práctica'}, {q.questions.length} preguntas{q.shared ? ', para todo el programa' : ''}</div>
                </div>
                <Icon name="chevron" />
              </Link>
            ))}
          </div>
        )}
      </section>

      {adding !== null && <AddTopic planId={plan.id} month={adding} parents={topics.filter((t) => !t.parent_id)} onClose={() => setAdding(null)} onDone={() => { setAdding(null); load() }} />}
      {sharing && <SendPlanModal plan={plan} onClose={() => setSharing(false)} />}
    </>
  )
}

function AddTopic({ planId, month, parents, onClose, onDone }: { planId: string; month: string; parents: StudyTopic[]; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState('')
  const [summary, setSummary] = useState('')
  const [m, setM] = useState(month ? month.slice(0, 7) : monthKey().slice(0, 7))
  const [parent, setParent] = useState('')
  const [busy, setBusy] = useState(false)
  const save = async () => {
    setBusy(true)
    await supabase.from('study_topics').insert({ plan_id: planId, title: title.trim(), summary: summary.trim(), month: `${m}-01`, parent_id: parent || null, position: 999 })
    onDone()
  }
  return (
    <Modal title="Agregar tema" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={!title.trim() || busy} onClick={save}>Agregar</button></>}>
      <div className="form-grid">
        <Field label="Tema" required full><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Mes"><input type="month" className="input" value={m} onChange={(e) => setM(e.target.value)} /></Field>
        <Field label="Subtema de">
          <select className="select" value={parent} onChange={(e) => setParent(e.target.value)}>
            <option value="">Tema principal</option>
            {parents.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
        </Field>
        <Field label="Qué se espera dominar" full><textarea className="textarea" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} /></Field>
      </div>
    </Modal>
  )
}
