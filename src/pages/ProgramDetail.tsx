import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useDirectory } from '../lib/directory'
import { usePresence } from '../lib/presence'
import { fmtDate, initials } from '../lib/format'
import type { Activity, Program, ProgramMember, SharedDoc, StudyPlan } from '../lib/types'
import { Empty, Modal, Skeleton, useToast } from '../components/ui'
import { Icon } from '../components/Icon'
import ScheduleImport from '../components/ScheduleImport'

const KIND_LABEL: Record<Activity['kind'], string> = {
  tarea: 'Tareas', registro: 'Registros', envio: 'Envíos', estudio: 'Tarjetas', evaluacion: 'Evaluaciones', mensaje: 'Mensajes',
}

/** Detalle de un programa: integrantes, conexión, actividad, solicitudes y guardias. */
export default function ProgramDetail() {
  const { id } = useParams()
  const { profile, isCoordinator, specialtyName } = useAuth()
  const people = useDirectory()
  const { statusOf, online } = usePresence()
  const toast = useToast()
  const nav = useNavigate()
  const [program, setProgram] = useState<Program | null | undefined>(undefined)
  const [members, setMembers] = useState<ProgramMember[]>([])
  const [activity, setActivity] = useState<Activity[]>([])
  const [plans, setPlans] = useState<StudyPlan[]>([])
  const [docs, setDocs] = useState<SharedDoc[]>([])
  const [importing, setImporting] = useState(false)
  const [sel, setSel] = useState<string | null>(null)
  const [detail, setDetail] = useState<string | null>(null)

  const me = members.find((m) => m.user_id === profile?.id)
  const admin = isCoordinator || (me?.role === 'admin' && me.status === 'aceptado')

  const load = async () => {
    const { data: p } = await supabase.from('programs').select('*').eq('id', id).maybeSingle()
    setProgram((p as Program) ?? null)
    if (!p) return
    const { data: ms } = await supabase.from('program_members').select('*').eq('program_id', id)
    const list = (ms as ProgramMember[]) ?? []
    setMembers(list)
    const since = new Date(); since.setDate(since.getDate() - 30)
    const ids = list.filter((m) => m.status === 'aceptado').map((m) => m.user_id)
    const [{ data: act }, { data: sp }, { data: sd }] = await Promise.all([
      ids.length ? supabase.from('activity').select('*').in('user_id', ids).gte('created_at', since.toISOString()).order('created_at', { ascending: false }).limit(500) : Promise.resolve({ data: [] }),
      supabase.from('study_plans').select('*').eq('program_id', id),
      supabase.from('shared_docs').select('*').eq('program_id', id).order('created_at', { ascending: false }),
    ])
    setActivity((act as Activity[]) ?? [])
    setPlans((sp as StudyPlan[]) ?? [])
    setDocs((sd as SharedDoc[]) ?? [])
  }
  useEffect(() => { load() }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  const person = (uid: string) => people.find((p) => p.id === uid)
  const accepted = members.filter((m) => m.status === 'aceptado')
  const requests = members.filter((m) => m.status === 'solicitado')
  const coordinators = accepted.filter((m) => m.role === 'admin')

  const stats = useMemo(() => {
    const m = new Map<string, { total: number; last: string | null; byKind: Partial<Record<Activity['kind'], number>> }>()
    for (const a of activity) {
      const s = m.get(a.user_id) ?? { total: 0, last: null, byKind: {} }
      s.total += a.n
      s.byKind[a.kind] = (s.byKind[a.kind] ?? 0) + a.n
      if (!s.last || a.created_at > s.last) s.last = a.created_at
      m.set(a.user_id, s)
    }
    return m
  }, [activity])

  const update = async (uid: string, patch: Partial<ProgramMember>) => {
    const { error } = await supabase.from('program_members').update(patch).eq('program_id', id).eq('user_id', uid)
    if (error) toast(error.message); else load()
  }
  const remove = async (uid: string) => {
    if (!confirm(`¿Quitar a ${person(uid)?.full_name ?? 'esta persona'} del programa?`)) return
    await supabase.from('program_members').delete().eq('program_id', id).eq('user_id', uid)
    load()
  }
  const designateMe = async () => {
    if (!profile || !confirm('Te vas a designar coordinador del programa. Todos los integrantes recibirán un aviso con tu nombre y podrás ver su actividad, aceptar solicitudes y administrar el programa. ¿Continuar?')) return
    const { error } = await supabase.from('program_members').update({ role: 'admin' }).eq('program_id', id).eq('user_id', profile.id)
    if (error) toast(error.message); else { toast('Ahora coordinas el programa; se avisó a los integrantes'); load() }
  }
  const stepDown = async () => {
    if (!profile) return
    const others = accepted.filter((m) => m.role === 'admin' && m.user_id !== profile.id).length
    if (!others && !isCoordinator) { toast('Nombra a otro coordinador antes de dejar de serlo'); return }
    if (!confirm('¿Dejar de coordinar el programa?')) return
    await update(profile.id, { role: 'integrante' })
  }
  const toggleSelf = async () => {
    if (!program) return
    const { error } = await supabase.from('programs').update({ self_coordinator: !(program.self_coordinator ?? true) }).eq('id', program.id)
    if (error) toast(error.message); else load()
  }
  const toggleOpen = async () => {
    if (!program) return
    await supabase.from('programs').update({ open: !program.open }).eq('id', program.id)
    load()
  }
  const removeProgram = async () => {
    if (!program || !confirm(`¿Eliminar el programa ${program.name}? Los integrantes conservan su cuenta y su trabajo.`)) return
    await supabase.from('programs').delete().eq('id', program.id)
    nav('/comunidad')
  }

  if (program === undefined) return <Skeleton n={4} />
  if (!program) return <Empty icon="users">Programa no encontrado</Empty>

  const feed = activity.filter((a) => !sel || a.user_id === sel).slice(0, 40)
  const onlineCount = accepted.filter((m) => online.has(m.user_id)).length

  return (
    <>
      <Link to="/comunidad" className="back"><Icon name="back" />Comunidad</Link>
      <div className="page-head">
        <div>
          <div className="eyebrow">Programa</div>
          <h1>{program.name}</h1>
          <p className="small muted" style={{ marginTop: 6 }}>
            {accepted.length} integrantes, {onlineCount} en línea{program.start_date ? `, ${fmtDate(program.start_date, { month: 'short', year: 'numeric' })} al ${fmtDate(program.end_date, { month: 'short', year: 'numeric' })}` : ''}
          </p>
        </div>
        {admin && (
          <div className="row wrap">
            <button className="btn primary" onClick={() => setImporting(true)}><Icon name="upload" />Importar guardias o clases</button>
            <select className="select" style={{ width: 'auto' }} value={program.open ? '1' : '0'} onChange={toggleOpen} aria-label="Alta"><option value="1">Alta libre</option><option value="0">Alta con aprobación</option></select>
            <select className="select" style={{ width: 'auto' }} value={program.self_coordinator ?? true ? '1' : '0'} onChange={toggleSelf} aria-label="Quién puede coordinar"><option value="1">Cualquiera puede designarse coordinador</option><option value="0">Solo coordinación nombra coordinadores</option></select>
            {me?.role === 'admin' && <button className="btn quiet" onClick={stepDown}>Dejar de coordinar</button>}
            {(program.created_by === profile?.id || isCoordinator) && <button className="btn quiet" aria-label="Eliminar programa" onClick={removeProgram}><Icon name="trash" /></button>}
          </div>
        )}
        {!admin && me?.status === 'aceptado' && (program.self_coordinator ?? true) && (
          <button className="btn primary" onClick={designateMe}><Icon name="user" />Designarme coordinador</button>
        )}
      </div>

      {coordinators.length > 0 && (
        <p className="small coord-line">
          {coordinators.map((m, i) => (
            <span key={m.user_id}>{i > 0 ? '; ' : ''}<b>{person(m.user_id)?.full_name ?? 'Residente'}</b> coordina{m.designated_at ? (m.designated_by === m.user_id ? `, se designó el ${fmtDate(m.designated_at.slice(0, 10))}` : `, nombrado por ${person(m.designated_by ?? '')?.full_name.split(' ')[0] ?? 'coordinación'} el ${fmtDate(m.designated_at.slice(0, 10))}`) : program.created_by === m.user_id ? ', creó el programa' : ''}</span>
          ))}
        </p>
      )}

      {admin && requests.length > 0 && (
        <section className="card" style={{ marginBottom: 20 }}>
          <div className="eyebrow" style={{ marginBottom: 8 }}>Solicitudes</div>
          {requests.map((r) => (
            <div key={r.user_id} className="list-row flat">
              <span>{person(r.user_id)?.full_name ?? 'Residente'}</span>
              <div className="row"><button className="btn primary sm" onClick={() => update(r.user_id, { status: 'aceptado' })}>Aceptar</button><button className="btn quiet sm" onClick={() => remove(r.user_id)}>Rechazar</button></div>
            </div>
          ))}
        </section>
      )}

      <div className="split">
        <section>
          <div className="section-head"><h2>Integrantes</h2><span className="tiny muted">Actividad de los últimos 30 días</span></div>
          <div className="list">
            {accepted.sort((a, b) => Number(online.has(b.user_id)) - Number(online.has(a.user_id)) || (stats.get(b.user_id)?.total ?? 0) - (stats.get(a.user_id)?.total ?? 0)).map((m) => {
              const p = person(m.user_id)
              const st = statusOf(m.user_id)
              const s = stats.get(m.user_id)
              const self = m.user_id === profile?.id
              return (
                <div key={m.user_id} className={`list-row${sel === m.user_id ? ' sel' : ''}`}>
                  <button className="row member" style={{ gap: 12, minWidth: 0 }} onClick={() => setSel(sel === m.user_id ? null : m.user_id)}>
                    <span className={`avatar presence${st.online ? ' on' : ''}`}>{initials(p?.full_name ?? '')}</span>
                    <span style={{ minWidth: 0, textAlign: 'left' }}>
                      <span className="strong">{p?.full_name ?? 'Residente'}{m.role === 'admin' && <span className="chip brand" style={{ marginLeft: 8 }}>Coordinador</span>}</span>
                      <span className="tiny muted">{[p?.residency_year ? `R${p.residency_year}` : '', specialtyName(p?.specialty_id), self ? 'Tú' : st.label].filter(Boolean).join(', ')}</span>
                    </span>
                  </button>
                  <div className="row" style={{ gap: 6 }}>
                    {admin && s && <span className="activity-pills">{(Object.entries(s.byKind) as [Activity['kind'], number][]).map(([k, n]) => <span key={k} className="tiny">{KIND_LABEL[k]} {n}</span>)}</span>}
                    {admin && !s && !self && <span className="tiny muted">Sin actividad</span>}
                    {admin && <button className="btn quiet sm" onClick={() => setDetail(m.user_id)}>Ver actividad</button>}
                    {!self && <Link className="icon-btn sm" aria-label="Escribir" to={`/mensajes?con=${m.user_id}`}><Icon name="message" /></Link>}
                    {admin && !self && (
                      <>
                        <button className="btn quiet sm" onClick={() => update(m.user_id, { role: m.role === 'admin' ? 'integrante' : 'admin' })}>{m.role === 'admin' ? 'Quitar coordinador' : 'Nombrar coordinador'}</button>
                        <button className="icon-btn sm" aria-label="Quitar" onClick={() => remove(m.user_id)}><Icon name="x" /></button>
                      </>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </section>

        <aside className="stack" style={{ gap: 20 }}>
          {admin && (
            <section>
              <div className="section-head"><h2>Movimientos{sel ? ` de ${person(sel)?.full_name.split(' ')[0] ?? ''}` : ''}</h2>{sel && <button className="btn quiet sm" onClick={() => setSel(null)}>Todos</button>}</div>
              {!feed.length ? <p className="small muted">Sin movimientos recientes.</p> : (
                <ul className="feed">
                  {feed.map((a) => (
                    <li key={a.id}>
                      <span className="tiny muted">{new Date(a.created_at).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}</span>
                      <span className="small"><b>{person(a.user_id)?.full_name.split(' ')[0]}</b> {a.detail}{a.n > 1 ? ` (${a.n})` : ''}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          <section>
            <div className="section-head"><h2>Plan de estudio</h2></div>
            {plans.length ? plans.map((p) => <Link key={p.id} to={`/estudio/plan/${p.id}`} className="list-row">{p.title}<Icon name="chevron" /></Link>)
              : <p className="small muted">{admin ? <>Sin plan compartido. Crea uno en <Link to="/estudio">Estudio</Link> y compártelo con el programa.</> : 'Sin plan compartido.'}</p>}
          </section>
          <section>
            <div className="section-head"><h2>Documentos</h2><Link className="btn quiet sm" to="/documentos">Todos</Link></div>
            {docs.length ? docs.slice(0, 6).map((d) => <a key={d.id} href={d.url} target="_blank" rel="noreferrer" className="list-row">{d.title}<Icon name="link" /></a>)
              : <p className="small muted">Sin documentos del programa.</p>}
          </section>
        </aside>
      </div>

      {detail && <StudentActivity uid={detail} name={person(detail)?.full_name ?? 'Residente'} onClose={() => setDetail(null)} />}

      {importing && (
        <ScheduleImport
          people={accepted.map((m) => ({ id: m.user_id, full_name: person(m.user_id)?.full_name ?? '' })).filter((p) => p.full_name)}
          onClose={() => setImporting(false)}
        />
      )}
    </>
  )
}

interface Attempt { score: number | null; created_at: string; quizzes: { title: string } | null }
const GRADE = ['Otra vez', 'Difícil', 'Bien', 'Fácil']

/** Actividad de un integrante en 90 días: movimientos, evaluaciones y repaso de tarjetas. */
function StudentActivity({ uid, name, onClose }: { uid: string; name: string; onClose: () => void }) {
  const [data, setData] = useState<{ act: Activity[]; quizzes: Attempt[]; reviews: { grade: number; reviewed_at: string }[] } | null>(null)
  useEffect(() => {
    const since = new Date(); since.setDate(since.getDate() - 90)
    Promise.all([
      supabase.from('activity').select('*').eq('user_id', uid).gte('created_at', since.toISOString()).order('created_at', { ascending: false }).limit(300),
      supabase.from('quiz_attempts').select('score, created_at, quizzes(title)').eq('user_id', uid).gte('created_at', since.toISOString()).order('created_at', { ascending: false }).limit(50),
      supabase.from('study_reviews').select('grade, reviewed_at').eq('user_id', uid).gte('reviewed_at', since.toISOString()).limit(5000),
    ]).then(([a, q, r]) => setData({ act: (a.data as Activity[]) ?? [], quizzes: (q.data as unknown as Attempt[]) ?? [], reviews: (r.data as { grade: number; reviewed_at: string }[]) ?? [] }))
  }, [uid])

  const byKind = new Map<string, number>()
  for (const a of data?.act ?? []) byKind.set(a.kind, (byKind.get(a.kind) ?? 0) + a.n)
  const days = new Set((data?.act ?? []).map((a) => a.created_at.slice(0, 10)))
  const scores = (data?.quizzes ?? []).map((q) => Number(q.score)).filter((n) => !Number.isNaN(n))
  const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null
  const grades = [0, 1, 2, 3].map((g) => (data?.reviews ?? []).filter((r) => r.grade === g).length)
  const retained = data?.reviews.length ? Math.round(((grades[2] + grades[3]) / data.reviews.length) * 100) : null

  return (
    <Modal title={`Actividad de ${name}`} wide onClose={onClose}>
      {!data ? <Skeleton n={3} /> : (
        <div className="stack" style={{ gap: 18 }}>
          <div className="activity-stats">
            <div className="stat"><b>{days.size}</b><span>días activos en 90</span></div>
            <div className="stat"><b>{data.reviews.length}</b><span>tarjetas repasadas{retained !== null ? `, ${retained}% bien` : ''}</span></div>
            <div className="stat"><b>{data.quizzes.length}</b><span>evaluaciones{avg !== null ? `, promedio ${avg}` : ''}</span></div>
            <div className="stat"><b>{(byKind.get('tarea') ?? 0) + (byKind.get('registro') ?? 0)}</b><span>tareas y registros</span></div>
          </div>
          {data.reviews.length > 0 && <p className="small muted">Calificaciones de repaso: {GRADE.map((g, i) => `${g} ${grades[i]}`).join(', ')}.</p>}
          {data.quizzes.length > 0 && (
            <section>
              <div className="eyebrow">Evaluaciones</div>
              {data.quizzes.map((q, i) => (
                <div key={i} className="list-row flat"><span>{q.quizzes?.title ?? 'Evaluación'}</span><span className="small">{q.score ?? 'Sin calificar'} <span className="tiny muted">{fmtDate(q.created_at.slice(0, 10))}</span></span></div>
              ))}
            </section>
          )}
          <section>
            <div className="eyebrow">Movimientos</div>
            {!data.act.length ? <p className="small muted">Sin movimientos en 90 días.</p> : (
              <ul className="feed">
                {data.act.slice(0, 60).map((a) => (
                  <li key={a.id}>
                    <span className="tiny muted">{new Date(a.created_at).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}</span>
                    <span className="small">{KIND_LABEL[a.kind]}: {a.detail}{a.n > 1 ? ` (${a.n})` : ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Modal>
  )
}
