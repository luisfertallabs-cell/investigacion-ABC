import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { ensureMonthlyExam, EXAM_STATUS, grade, monthLabel, secs, type Dashboard, type MyExam } from '../../lib/exams'
import { fmtDate } from '../../lib/format'
import type { Exam } from '../../lib/types'
import { Empty, Skeleton } from '../ui'
import { Icon } from '../Icon'
import { ExamAdmin } from './ClassExam'

const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
const shift = (m: string, n: number) => { const d = new Date(`${m}-15T12:00:00`); d.setMonth(d.getMonth() + n); return ym(d) }
const tone = (s: number | null | undefined) => (s == null ? '' : s >= 8.5 ? 'ok' : s >= 7 ? '' : s >= 6 ? 'soon' : 'late')

/** Exámenes del programa: los admins preparan el mensual y ven el panel; el resto ve sus exámenes. */
export default function ExamsTab({ programId, admin }: { programId: string; admin: boolean }) {
  const [month, setMonth] = useState(ym(new Date()))
  return (
    <div className="exams-tab">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 14, gap: 10 }}>
        <h2 style={{ fontFamily: 'var(--serif)', fontWeight: 500 }}>{monthLabel(month).replace(/^./, (c) => c.toUpperCase())}</h2>
        <div className="row" style={{ gap: 6 }}>
          <button className="icon-btn" aria-label="Mes anterior" onClick={() => setMonth(shift(month, -1))}><Icon name="back" /></button>
          <button className="btn quiet sm" onClick={() => setMonth(ym(new Date()))}>Hoy</button>
          <button className="icon-btn" aria-label="Mes siguiente" onClick={() => setMonth(shift(month, 1))}><Icon name="arrow" /></button>
        </div>
      </div>
      {admin ? <AdminPanel programId={programId} month={month} /> : <MyExams programId={programId} month={month} />}
    </div>
  )
}

function MyExams({ programId, month }: { programId: string; month: string }) {
  const [rows, setRows] = useState<MyExam[] | null>(null)
  useEffect(() => { supabase.rpc('my_exams', { prog: programId }).then(({ data }) => setRows((data as MyExam[]) ?? [])) }, [programId])
  if (!rows) return <Skeleton n={2} />
  const list = rows.filter((r) => r.date.startsWith(month) && !r.presenter)
  if (!list.length) return <Empty icon="quiz">Sin exámenes este mes. Aparecen aquí cuando se abre el de una clase o el del mes.</Empty>
  const done = list.filter((r) => r.finished && r.score != null)
  return (
    <>
      {done.length > 0 && (
        <p className="small muted" style={{ marginBottom: 12 }}>Tu promedio del mes: <b>{grade(done.reduce((a, r) => a + Number(r.score), 0) / done.length)}</b> en {done.length === 1 ? '1 examen' : `${done.length} exámenes`}.</p>
      )}
      <div className="list">
        {list.map((r) => (
          <div key={r.id} className="list-row">
            <div style={{ minWidth: 0 }}>
              <div className="strong">{r.title}</div>
              <div className="tiny muted">{r.kind === 'mensual' ? 'Examen del mes' : `Clase del ${fmtDate(r.date, { day: 'numeric', month: 'short' })}`}, {r.n_questions} preguntas</div>
            </div>
            <div className="row" style={{ gap: 8 }}>
              {r.finished ? <span className={`chip ${tone(r.score)}`}>{grade(r.score)} de 10</span>
                : r.status === 'abierto' ? <Link className="btn primary sm" to={`/examen/${r.id}`}>{r.started ? 'Continuar' : 'Hacer examen'}</Link>
                : <span className="chip outline">No lo hiciste</span>}
              {r.finished && <Link className="btn quiet sm" to={`/examen/${r.id}`}>Ver</Link>}
            </div>
          </div>
        ))}
      </div>
    </>
  )
}

function AdminPanel({ programId, month }: { programId: string; month: string }) {
  const [monthly, setMonthly] = useState<Exam | null | undefined>(undefined)
  const [dash, setDash] = useState<Dashboard | null>(null)
  const [err, setErr] = useState('')
  const load = async () => {
    const [{ data: m }, { data: d, error }] = await Promise.all([
      supabase.from('exams').select('*').eq('program_id', programId).eq('kind', 'mensual').eq('month', `${month}-01`).maybeSingle(),
      supabase.rpc('exam_dashboard', { prog: programId, m: `${month}-01` }),
    ])
    setMonthly((m as Exam) ?? null)
    setErr(error ? (/exam_dashboard/.test(error.message) ? 'Falta aplicar la migración del examen mensual en Supabase.' : error.message) : '')
    setDash((d as Dashboard) ?? null)
  }
  useEffect(() => { setDash(null); setMonthly(undefined); load() }, [programId, month]) // eslint-disable-line react-hooks/exhaustive-deps

  if (monthly === undefined) return <Skeleton n={3} />
  const exams = dash?.exams ?? []
  const people = (dash?.people ?? []).filter((p) => Object.keys(p.scores).length || exams.length)
  const graded = exams.filter((e) => e.avg_score != null)
  const avg = graded.length ? graded.reduce((a, e) => a + Number(e.avg_score), 0) / graded.length : null
  const ms = exams.filter((e) => e.avg_ms != null)

  return (
    <>
      <section className="card" style={{ marginBottom: 20 }}>
        <ExamAdmin key={month} exam={monthly} monthly create={() => ensureMonthlyExam(programId, month)} onChange={load} />
      </section>

      {err && <p className="note small" style={{ marginBottom: 16 }}>{err}</p>}

      <section className="section">
        <h3 style={{ marginBottom: 10 }}>Resultados del mes</h3>
        {!exams.length ? <Empty icon="quiz">Sin exámenes abiertos este mes. El de cada clase se prepara desde su ventana en Clases.</Empty> : (
          <>
            <div className="exam-stats" style={{ marginBottom: 14 }}>
              <div><b>{exams.length}</b><span>{exams.length === 1 ? 'examen' : 'exámenes'}</span></div>
              <div><b>{avg == null ? '' : grade(avg)}</b><span>promedio del grupo</span></div>
              <div><b>{ms.length ? secs(ms.reduce((a, e) => a + Number(e.avg_ms), 0) / ms.length) : ''}</b><span>por respuesta</span></div>
              <div><b>{exams.reduce((a, e) => a + e.finished, 0)}</b><span>exámenes terminados</span></div>
            </div>

            <div className="table-wrap" style={{ marginBottom: 18 }}>
              <table className="table">
                <thead><tr><th>Examen</th><th>Terminaron</th><th>Promedio</th><th>Correctas</th><th>Tiempo por respuesta</th></tr></thead>
                <tbody>
                  {exams.map((e) => (
                    <tr key={e.id}>
                      <td>
                        <div className="strong">{e.title}</div>
                        <div className="tiny muted">{e.kind === 'mensual' ? 'Examen del mes' : `Clase del ${fmtDate(e.date, { day: 'numeric', month: 'short' })}`}, {EXAM_STATUS[e.status].toLowerCase()}{e.mode === 'competencia' ? ', competencia' : ''}</div>
                      </td>
                      <td>{e.finished} de {people.filter((p) => p.user_id !== e.presenter_id).length}</td>
                      <td className="strong">{grade(e.avg_score)}</td>
                      <td>{e.pct_ok == null ? '' : `${e.pct_ok}%`}</td>
                      <td>{secs(e.avg_ms)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h4 style={{ marginBottom: 8 }}>Por residente</h4>
            <div className="table-wrap" style={{ marginBottom: 18 }}>
              <table className="table exam-grid">
                <thead>
                  <tr>
                    <th>Residente</th>
                    {exams.map((e) => <th key={e.id} title={e.title}>{e.kind === 'mensual' ? 'Mes' : fmtDate(e.date, { day: 'numeric', month: 'short' })}</th>)}
                    <th>Promedio</th><th title="Cambios de pestaña o de aplicación durante los exámenes">Salidas</th>
                  </tr>
                </thead>
                <tbody>
                  {people.map((p) => (
                    <tr key={p.user_id}>
                      <td>{p.name ?? 'Residente'}{p.year ? <span className="tiny muted">, R{p.year}</span> : null}</td>
                      {exams.map((e) => {
                        const s = p.scores[e.id]
                        return (
                          <td key={e.id}>
                            {e.presenter_id === p.user_id ? <span className="tiny muted">presentó</span>
                              : !s ? <span className="tiny muted">sin hacer</span>
                              : !s.finished ? <span className="tiny muted">a medias</span>
                              : <span className={`chip ${tone(s.score)}`}>{grade(s.score)}</span>}
                          </td>
                        )
                      })}
                      <td className="strong">{grade(p.avg)}</td>
                      <td>{p.focus ? <span className="chip soon">{p.focus}</span> : <span className="muted">0</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h4 style={{ marginBottom: 8 }}>Temas con más errores</h4>
            {!dash?.weak.length ? <p className="small muted">Aún no hay suficientes respuestas (se necesitan 3 por tema).</p> : (
              <ul className="exam-objs">
                {dash.weak.map((w, i) => (
                  <li key={i}>
                    <span className="small">{w.objective}<span className="tiny muted">{w.class_title && w.class_title !== w.objective ? `, ${w.class_title}` : `, ${w.exam}`}</span></span>
                    <span className={`chip ${w.pct_ok < 60 ? 'late' : w.pct_ok < 80 ? 'soon' : 'ok'}`}>{w.errors} de {w.n} con error</span>
                    <span className="tiny muted">{secs(w.avg_ms)} en promedio</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
    </>
  )
}
