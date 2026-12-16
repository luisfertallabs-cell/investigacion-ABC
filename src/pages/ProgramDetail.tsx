import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useDirectory } from '../lib/directory'
import { usePresence } from '../lib/presence'
import { fmtDate, initials } from '../lib/format'
import type { Activity, Program, ProgramMember, SharedDoc, StudyPlan } from '../lib/types'
import { Empty, Skeleton, useToast } from '../components/ui'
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
            {(program.created_by === profile?.id || isCoordinator) && <button className="btn quiet" aria-label="Eliminar programa" onClick={removeProgram}><Icon name="trash" /></button>}
          </div>
        )}
      </div>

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
                      <span className="strong">{p?.full_name ?? 'Residente'}{m.role === 'admin' && <span className="chip brand" style={{ marginLeft: 8 }}>Admin</span>}</span>
                      <span className="tiny muted">{[p?.residency_year ? `R${p.residency_year}` : '', specialtyName(p?.specialty_id), self ? 'Tú' : st.label].filter(Boolean).join(', ')}</span>
                    </span>
                  </button>
                  <div className="row" style={{ gap: 6 }}>
                    {admin && s && <span className="activity-pills">{(Object.entries(s.byKind) as [Activity['kind'], number][]).map(([k, n]) => <span key={k} className="tiny">{KIND_LABEL[k]} {n}</span>)}</span>}
                    {admin && !s && !self && <span className="tiny muted">Sin actividad</span>}
                    {!self && <Link className="icon-btn sm" aria-label="Escribir" to={`/mensajes?con=${m.user_id}`}><Icon name="message" /></Link>}
                    {admin && !self && (
                      <>
                        <button className="btn quiet sm" onClick={() => update(m.user_id, { role: m.role === 'admin' ? 'integrante' : 'admin' })}>{m.role === 'admin' ? 'Quitar admin' : 'Hacer admin'}</button>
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

      {importing && (
        <ScheduleImport
          people={accepted.map((m) => ({ id: m.user_id, full_name: person(m.user_id)?.full_name ?? '' })).filter((p) => p.full_name)}
          onClose={() => setImporting(false)}
        />
      )}
    </>
  )
}
