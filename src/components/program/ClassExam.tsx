import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { buildBank, DIFFICULTY, ensureClassExam, EXAM_STATUS, grade, secs } from '../../lib/exams'
import { fmtDate } from '../../lib/format'
import type { Exam, ExamMyResult, ExamQuestion, ExamResultRow, ProgramClass } from '../../lib/types'
import { Field, Segmented, useToast } from '../ui'
import { Icon } from '../Icon'

const TONE: Record<Exam['status'], string> = { borrador: 'outline', abierto: 'brand', cerrado: '' }

/** Examen de la clase dentro de su ventana: los admins lo preparan y ven resultados; el resto lo responde. */
export function ClassExamSection({ cls, admin, me }: { cls: ProgramClass; admin: boolean; me: string }) {
  const [exam, setExam] = useState<Exam | null | undefined>(undefined)
  const load = async () => {
    const { data } = await supabase.from('exams').select('*').eq('class_id', cls.id).maybeSingle()
    setExam((data as Exam) ?? null)
  }
  useEffect(() => { load() }, [cls.id]) // eslint-disable-line react-hooks/exhaustive-deps
  if (exam === undefined) return null
  if (admin) return <ExamAdmin exam={exam} create={() => ensureClassExam(cls)} onChange={load} />
  if (!exam || exam.status === 'borrador' || cls.presenter_id === me) return null
  return <ExamEntry exam={exam} />
}

/** Para quien lo responde: entrar al examen o ver su resultado. */
function ExamEntry({ exam }: { exam: Exam }) {
  const [mine, setMine] = useState<ExamMyResult | null | undefined>(undefined)
  useEffect(() => { supabase.rpc('my_exam_result', { e: exam.id }).then(({ data }) => setMine((data as ExamMyResult) ?? null)) }, [exam.id])
  if (mine === undefined) return null
  return (
    <section className="section exam-entry" style={{ marginTop: 18 }}>
      <div className="row" style={{ justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div>
          <h3 style={{ marginBottom: 4 }}>Examen de la clase</h3>
          <p className="small muted">
            {mine?.finished ? `Calificación ${grade(mine.score)} de 10, ${mine.correct} de ${mine.n} correctas.`
              : exam.status === 'cerrado' ? 'El examen ya se cerró.'
              : `${exam.n_questions} preguntas, una a la vez y sin regresar. Hazlo al terminar de ver la clase.`}
          </p>
        </div>
        {mine?.finished ? <Link className="btn ghost sm" to={`/examen/${exam.id}`}>Ver resultado</Link>
          : exam.status === 'abierto' && <Link className="btn primary" to={`/examen/${exam.id}`}><Icon name="quiz" />{mine ? 'Continuar examen' : 'Hacer examen'}</Link>}
      </div>
    </section>
  )
}

/** Para los admins: preparar el banco, ajustar la calificación, abrir o cerrar y ver resultados. */
export function ExamAdmin({ exam, create, onChange, monthly }: { exam: Exam | null; create: () => Promise<Exam>; onChange: () => void; monthly?: boolean }) {
  const toast = useToast()
  const [step, setStep] = useState('')
  const [bank, setBank] = useState<ExamQuestion[]>([])
  const [rows, setRows] = useState<ExamResultRow[]>([])
  const [showBank, setShowBank] = useState(false)
  const [cfg, setCfg] = useState({ n: 10, fast: 20, slow: 60, mode: 'bono' as Exam['mode'] })
  const [open, setOpen] = useState<string | null>(null)

  const loadAll = async () => {
    if (!exam) return
    const [{ data: q }, { data: r }] = await Promise.all([
      supabase.from('exam_questions').select('*').eq('exam_id', exam.id).order('objective_idx').order('difficulty').order('created_at'),
      supabase.rpc('exam_results', { e: exam.id }),
    ])
    setBank((q as ExamQuestion[]) ?? [])
    setRows((r as ExamResultRow[]) ?? [])
  }
  useEffect(() => {
    loadAll()
    if (exam) setCfg({ n: exam.n_questions, fast: exam.fast_s, slow: exam.slow_s, mode: exam.mode })
  }, [exam?.id, exam?.status, exam?.mode]) // eslint-disable-line react-hooks/exhaustive-deps

  const prepare = async () => {
    try {
      setStep('Preparando')
      const e = exam ?? await create()
      const n = await buildBank(e.id, { per: bank.length ? 3 : monthly ? 5 : 7, onStep: setStep })
      toast(`${n} preguntas nuevas en el banco`)
      setShowBank(true)
      onChange(); loadAll()
    } catch (err) {
      toast((err as Error).message)
    } finally { setStep('') }
  }
  const update = async (patch: Partial<Exam>, ok: string) => {
    if (!exam) return
    const { error } = await supabase.from('exams').update(patch).eq('id', exam.id)
    if (error) { toast(error.message); return }
    toast(ok); onChange()
  }
  // Examen mensual: las preguntas activas de los exámenes de las clases del mes, una clase por objetivo.
  const fromClasses = async () => {
    try {
      setStep('Tomando preguntas')
      const e = exam ?? await create()
      const { data, error } = await supabase.rpc('monthly_bank_from_classes', { e: e.id })
      if (error) throw new Error(error.message)
      toast(data ? `${data} preguntas de los exámenes de las clases` : 'No hay preguntas nuevas en los exámenes de las clases del mes')
      if (data) setShowBank(true)
      onChange(); loadAll()
    } catch (err) {
      toast((err as Error).message)
    } finally { setStep('') }
  }
  const toggle = async (q: ExamQuestion) => {
    const { error } = await supabase.from('exam_questions').update({ active: !q.active }).eq('id', q.id)
    if (error) toast(error.message); else setBank((b) => b.map((x) => (x.id === q.id ? { ...x, active: !q.active } : x)))
  }

  const active = bank.filter((q) => q.active)
  const groups = useMemo(() => {
    const m = new Map<number, { objective: string; qs: ExamQuestion[] }>()
    for (const q of bank) {
      if (!m.has(q.objective_idx)) m.set(q.objective_idx, { objective: q.objective, qs: [] })
      m.get(q.objective_idx)!.qs.push(q)
    }
    return [...m.entries()].sort((a, b) => a[0] - b[0])
  }, [bank])
  // Aciertos y tiempo por objetivo, para ver qué se entendió menos.
  const byObjective = useMemo(() => {
    const m = new Map<number, { objective: string; n: number; ok: number; ms: number }>()
    for (const r of rows) for (const a of r.answers) {
      if (a.correct == null) continue
      const x = m.get(a.objective_idx) ?? { objective: a.objective, n: 0, ok: 0, ms: 0 }
      x.n++; if (a.correct) x.ok++; x.ms += a.ms ?? 0
      m.set(a.objective_idx, x)
    }
    return [...m.values()].sort((a, b) => a.ok / a.n - b.ok / b.n)
  }, [rows])
  const done = rows.filter((r) => r.finished_at)
  const avg = done.length ? done.reduce((a, r) => a + Number(r.score), 0) / done.length : null
  const dirty = exam && (cfg.n !== exam.n_questions || cfg.fast !== exam.fast_s || cfg.slow !== exam.slow_s || cfg.mode !== exam.mode)
  const cfgOk = cfg.n >= 3 && cfg.n <= 30 && cfg.fast >= 3 && cfg.slow > cfg.fast && cfg.slow <= 1200

  return (
    <section className="section exam-admin" style={{ marginTop: monthly ? 0 : 18 }}>
      <div className="row" style={{ justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 8 }}>
        <h3>{monthly ? 'Examen del mes' : 'Examen de la clase'}</h3>
        {exam && <span className={`chip ${TONE[exam.status]}`}>{EXAM_STATUS[exam.status]}</span>}
      </div>

      {!exam || !bank.length ? (
        <>
          <p className="small muted" style={{ marginBottom: 10 }}>
            {monthly
              ? 'Integra los temas de todas las clases del mes. Toma las preguntas de los exámenes de cada clase (una clase por objetivo, para que entren todas) o pide a SARA un banco nuevo.'
              : 'SARA escribe un banco de 30 a 40 preguntas prácticas agrupadas por objetivo, con la transcripción y la revisión de la clase si existen.'}
            {' '}Cada residente recibe preguntas distintas del banco; tú lo revisas antes de abrirlo.
          </p>
          <div className="row wrap" style={{ gap: 8 }}>
            {monthly && <button className="btn primary" disabled={!!step} onClick={fromClasses}>{step === 'Tomando preguntas' ? step : 'Tomar preguntas de las clases'}</button>}
            <button className={`btn ${monthly ? 'ghost' : 'primary'}`} disabled={!!step} onClick={prepare}><Icon name="quiz" />{step && step !== 'Tomando preguntas' ? step : monthly ? 'Generar con SARA' : 'Preparar banco de preguntas'}</button>
          </div>
        </>
      ) : (
        <>
          <div className="exam-stats">
            <div><b>{active.length}</b><span>preguntas activas</span></div>
            <div><b>{groups.length}</b><span>objetivos</span></div>
            <div><b>{done.length}</b><span>terminaron</span></div>
            <div><b>{avg == null ? '' : grade(avg)}</b><span>promedio</span></div>
          </div>

          <div className="row wrap" style={{ gap: 8, margin: '12px 0' }}>
            {exam.status === 'borrador' && <button className="btn primary" onClick={() => update({ status: 'abierto' }, 'Examen abierto: el programa ya tiene aviso')}>Abrir examen</button>}
            {exam.status === 'abierto' && <button className="btn ghost" onClick={() => update({ status: 'cerrado' }, 'Examen cerrado; ya pueden ver las respuestas')}>Cerrar examen</button>}
            {exam.status === 'cerrado' && <button className="btn ghost" onClick={() => update({ status: 'abierto' }, 'Examen abierto de nuevo')}>Abrir de nuevo</button>}
            <button className="btn quiet" onClick={() => setShowBank((v) => !v)}>{showBank ? 'Ocultar banco' : 'Revisar banco'}</button>
            {monthly && exam.status === 'borrador' && <button className="btn quiet" disabled={!!step} onClick={fromClasses}>Tomar de las clases</button>}
            <button className="btn quiet" disabled={!!step} onClick={prepare}>{step || 'Agregar preguntas'}</button>
          </div>

          <details className="exam-cfg">
            <summary>Calificación: {exam.mode === 'bono' ? `bono por rapidez, completo hasta ${exam.fast_s} s y nulo a los ${exam.slow_s} s` : 'modo competencia'}</summary>
            <div className="form-grid" style={{ marginTop: 10 }}>
              <Field label="Preguntas por residente"><input className="input" type="number" min={3} max={30} value={cfg.n} disabled={rows.length > 0} onChange={(e) => setCfg({ ...cfg, n: Number(e.target.value) })} /></Field>
              <Field label="Modo" group>
                <Segmented value={cfg.mode} onChange={(v) => setCfg({ ...cfg, mode: v })} options={[{ value: 'bono', label: 'Bono por tiempo' }, { value: 'competencia', label: 'Competencia' }]} />
              </Field>
              <Field label="Bono completo hasta (s)"><input className="input" type="number" min={3} max={600} value={cfg.fast} onChange={(e) => setCfg({ ...cfg, fast: Number(e.target.value) })} /></Field>
              <Field label="Sin bono desde (s)"><input className="input" type="number" min={5} max={1200} value={cfg.slow} onChange={(e) => setCfg({ ...cfg, slow: Number(e.target.value) })} /></Field>
            </div>
            <p className="tiny muted" style={{ marginTop: 8 }}>
              {cfg.mode === 'bono'
                ? `Incorrecta 0. Correcta 0.85 más un bono de hasta 0.15: completo a ${cfg.fast} s o menos y baja hasta 0 a los ${cfg.slow} s. Todas correctas pero lentas da 8.5.`
                : 'Con todo correcto la calificación va de 8.5 a 10 según el lugar por tiempo total dentro del grupo; el más rápido saca 10. Con errores se ajusta en proporción.'}
            </p>
            {dirty && (
              <div className="row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
                <button className="btn primary sm" disabled={!cfgOk} onClick={() => update({ n_questions: cfg.n, fast_s: cfg.fast, slow_s: cfg.slow, mode: cfg.mode }, 'Calificación actualizada')}>Guardar</button>
              </div>
            )}
          </details>

          {showBank && (
            <div className="exam-bank">
              {groups.map(([i, g]) => (
                <div key={i} className="exam-obj">
                  <div className="eyebrow">Objetivo {i + 1}, {g.qs.filter((q) => q.active).length} activas</div>
                  <p className="small strong" style={{ margin: '2px 0 8px' }}>{g.objective}</p>
                  <ol className="exam-qs">
                    {g.qs.map((q) => (
                      <li key={q.id} className={q.active ? '' : 'off'}>
                        <div className="row" style={{ justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
                          <p className="small">{q.stem}</p>
                          <label className="tiny muted row" style={{ gap: 4, flex: 'none' }}>
                            <input type="checkbox" checked={q.active} onChange={() => toggle(q)} />Usar
                          </label>
                        </div>
                        {q.kind === 'opcion'
                          ? <ul className="exam-opts">{q.options.map((o, k) => <li key={k} className={k === q.answer_index ? 'right' : ''}>{o}</li>)}</ul>
                          : <p className="tiny"><span className="muted">Respuesta corta, se acepta: </span>{q.accepted.join(', ')}</p>}
                        <p className="tiny muted">{DIFFICULTY[q.difficulty]}. {q.explanation}</p>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
          )}

          {rows.length > 0 && (
            <>
              <h4 style={{ margin: '16px 0 8px' }}>Resultados</h4>
              <div className="table-wrap">
                <table className="table exam-table">
                  <thead><tr><th>Residente</th><th>Calificación</th><th>Correctas</th><th>Tiempo</th><th>Salidas de la ventana</th></tr></thead>
                  <tbody>
                    {rows.map((r) => (
                      <Fragment key={r.user_id}>
                        <tr className="clickable" onClick={() => setOpen(open === r.user_id ? null : r.user_id)}>
                          <td>{r.full_name ?? 'Residente'}{!r.finished_at && <span className="tiny muted">, va en la {r.answers.filter((a) => a.correct != null).length + 1}</span>}</td>
                          <td className="strong">{r.finished_at ? grade(r.score) : ''}</td>
                          <td>{r.correct} de {r.n}</td>
                          <td>{secs(r.total_ms)}</td>
                          <td>{r.focus_events ? <span className="chip soon">{r.focus_events}</span> : <span className="muted">0</span>}</td>
                        </tr>
                        {open === r.user_id && (
                          <tr className="exam-detail"><td colSpan={5}>
                            <div className="exam-times">
                              {r.answers.map((a) => (
                                <span key={a.idx} className={a.correct == null ? '' : a.correct ? 'ok' : 'bad'} title={a.objective}>
                                  {a.idx + 1}. {a.correct == null ? 'sin responder' : `${a.correct ? 'correcta' : 'incorrecta'}, ${secs(a.ms)}`}
                                </span>
                              ))}
                            </div>
                            <p className="tiny muted" style={{ marginTop: 6 }}>Empezó {fmtDate(r.started_at, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}. Las salidas de la ventana cuentan cambios de pestaña o de aplicación durante el examen.</p>
                          </td></tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
              {byObjective.length > 0 && (
                <>
                  <h4 style={{ margin: '16px 0 8px' }}>Por objetivo</h4>
                  <ul className="exam-objs">
                    {byObjective.map((o) => (
                      <li key={o.objective}>
                        <span className="small">{o.objective}</span>
                        <span className={`chip ${o.ok / o.n < 0.6 ? 'late' : o.ok / o.n < 0.8 ? 'soon' : 'ok'}`}>{Math.round((o.ok / o.n) * 100)}% correctas</span>
                        <span className="tiny muted">{secs(o.ms / o.n)} en promedio</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  )
}
