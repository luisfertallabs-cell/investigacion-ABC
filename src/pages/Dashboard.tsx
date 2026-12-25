import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { allCongresses, congressVisible, isMine, matchesUser, myMemberships, projectsByIds, setMemberStatus, tasksFor } from '../lib/data'
import { addDays, daysUntil, firstName, fmtDate, fmtRange, greeting, isoDate, today } from '../lib/format'
import type { AgendaItem, CalendarEvent, Congress, Member, Project, StudyTopic, Task } from '../lib/types'
import { monthKey } from '../lib/study'
import { DateBox, Deadline, Empty, Skeleton, useToast } from '../components/ui'
import { Icon } from '../components/Icon'
import MotivationPanel from '../components/study/Motivation'
import QuickStudy from '../components/study/QuickStudy'
import TopicBox from '../components/study/TopicBox'
import { studyItems, type StudyItem } from '../lib/studySchedule'
import { computeFollowUp, type FollowItem } from '../lib/followup'
import { loadFollowData } from '../lib/followupData'

export default function Dashboard() {
  const { profile, isCoordinator, specialties, specialtyName } = useAuth()
  const toast = useToast()
  const [loading, setLoading] = useState(true)
  const [members, setMembers] = useState<Member[]>([])
  const [projects, setProjects] = useState<Project[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [congresses, setCongresses] = useState<Congress[]>([])
  const [openProjects, setOpenProjects] = useState<Project[]>([])
  const [requests, setRequests] = useState(0)
  const [follow, setFollow] = useState<FollowItem[]>([])
  const [agenda, setAgenda] = useState<AgendaItem[]>([])
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [topics, setTopics] = useState<StudyTopic[]>([])
  const [due, setDue] = useState(0)
  const [study, setStudy] = useState<StudyItem[]>([])

  async function load() {
    if (!profile) return
    const ms = await myMemberships(profile.id)
    setMembers(ms)
    const accepted = ms.filter((m) => m.status === 'aceptado').map((m) => m.project_id)
    const linked = ms.filter((m) => m.status !== 'rechazado').map((m) => m.project_id)
    const [ps, ts, cs, open] = await Promise.all([
      isCoordinator
        ? supabase.from('projects').select('*').neq('status', 'cerrado').order('created_at', { ascending: false }).then((r) => (r.data as Project[]) ?? [])
        : projectsByIds(linked),
      tasksFor(isCoordinator ? 'all' : accepted),
      allCongresses(),
      supabase.from('projects').select('*').eq('status', 'abierto').then((r) => (r.data as Project[]) ?? []),
    ])
    const monday = weekStart()
    const sunday = isoDate(addDays(monday, 6))
    const [ag, ev, tp, cards] = await Promise.all([
      supabase.from('agenda_items').select('*').eq('user_id', profile.id).is('done_at', null).lte('due_date', sunday).order('due_time', { nullsFirst: true }),
      supabase.from('calendar_events').select('*').gte('event_date', isoDate(monday)).lte('event_date', sunday).order('start_time'),
      supabase.from('study_topics').select('*').is('parent_id', null).eq('month', monthKey()).order('position').limit(12),
      supabase.from('flashcards').select('*', { count: 'exact', head: true }).eq('suspended', false).lte('due', isoDate(today())),
    ])
    setAgenda((ag.data as AgendaItem[]) ?? [])
    setEvents((ev.data as CalendarEvent[]) ?? [])
    setTopics((tp.data as StudyTopic[]) ?? [])
    setDue(cards.count ?? 0)
    studyItems(isoDate(monday), sunday).then(setStudy)
    setProjects(ps)
    setTasks(ts)
    setCongresses(cs)
    setOpenProjects(open.filter((p) => !linked.includes(p.id)))
    if (isCoordinator) {
      const { count } = await supabase.from('project_members').select('*', { count: 'exact', head: true }).eq('status', 'solicitado')
      setRequests(count ?? 0)
    }
    setLoading(false)
    const own = ((await supabase.from('projects').select('*').eq('created_by', profile.id)).data as Project[]) ?? []
    const active = [...own, ...ps.filter((p) => accepted.includes(p.id) && !own.some((o) => o.id === p.id))].filter((p) => p.status !== 'cerrado')
    const d = await loadFollowData(active, profile)
    setFollow(computeFollowUp({ me: profile.id, projects: active, tasks: d.tasks, submissions: d.submissions, people: d.people, nudges: d.nudges }).filter((i) => !i.sent))
  }

  useEffect(() => { load() }, [profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!profile) return null
  const title = (id: string) => projects.find((p) => p.id === id)?.title
  const invites = members.filter((m) => m.status === 'invitado')
  const myTasks = tasks.filter((t) => !t.done_at && (isCoordinator ? t.assignee_id === profile.id || !t.assignee_id : isMine(t, profile.id)))
  const monday = weekStart()
  const days = Array.from({ length: 7 }, (_, i) => isoDate(addDays(monday, i)))
  const todayIso = isoDate(today())
  const late = myTasks.filter((t) => t.due_date < todayIso)
  const lateAgenda = agenda.filter((a) => a.due_date && a.due_date < todayIso)
  const weekCount = myTasks.filter((t) => t.due_date >= days[0] && t.due_date <= days[6]).length + agenda.filter((a) => a.due_date && a.due_date >= days[0]).length + study.filter((x) => !x.done).length
  const daily = profile.follow_frequency === 'diario'

  const forMe = (id: number | null) => matchesUser(id, profile.specialty_id, profile.subspecialty_id, specialties)
  const openCalls = congresses
    .filter((c) => congressVisible(c, profile.congress_subspecialties, specialties))
    .filter((c) => (daysUntil(c.abstract_deadline) ?? -1) >= 0 || (daysUntil(c.start_date) ?? -1) >= 0)
    .sort((a, b) => (a.abstract_deadline ?? a.start_date ?? '').localeCompare(b.abstract_deadline ?? b.start_date ?? ''))
  const recCongresses = [...openCalls.filter((c) => forMe(c.specialty_id)), ...openCalls.filter((c) => !forMe(c.specialty_id))].slice(0, 3)
  const recProjects = openProjects.filter((p) => forMe(p.specialty_id) || !p.specialty_id).slice(0, 3)
  const deadlines = congresses.filter((c) => c.abstract_deadline && c.abstract_deadline >= days[0] && c.abstract_deadline <= days[6] && congressVisible(c, profile.congress_subspecialties, specialties))

  // Seguimiento agrupado por persona: una línea por persona en lugar de un aviso por tarea.
  const byPerson = new Map<string, { name: string; n: number; projects: Set<string> }>()
  for (const i of follow) {
    const k = i.person?.key ?? 'yo'
    const e = byPerson.get(k) ?? { name: i.person ? i.person.name : 'Tú', n: 0, projects: new Set<string>() }
    e.n += Math.max(1, i.tasks.length); e.projects.add(i.project.title)
    byPerson.set(k, e)
  }

  async function respond(m: Member, status: 'aceptado' | 'rechazado') {
    const { error } = await setMemberStatus(m.project_id, m.user_id, status)
    if (error) return toast('No se pudo guardar')
    toast(status === 'aceptado' ? 'Bienvenido al proyecto' : 'Invitación rechazada')
    load()
  }

  const nextCall = openCalls.find((c) => (daysUntil(c.abstract_deadline) ?? -1) >= 0)

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Semana del {fmtDate(days[0], { day: 'numeric', month: 'short' })} al {fmtDate(days[6], { day: 'numeric', month: 'short' })}</div>
          <h1>{greeting()}, {firstName(profile.full_name)}</h1>
        </div>
        <div className="row wrap">
          <Link to="/estudio/repaso" className="btn ghost"><Icon name="cards" />Repasar{due ? ` ${due}` : ''}</Link>
          <Link to="/proyectos/nuevo" className="btn primary"><Icon name="plus" />Nuevo proyecto</Link>
        </div>
      </div>

      {loading ? <Skeleton h={96} n={3} /> : (
        <>
          <div className="grid four stagger">
            <Link to="/agenda" className="card link stat"><b>{weekCount}</b><span>Pendientes esta semana</span></Link>
            <Link to="/tareas" className="card link stat"><b>{late.length + lateAgenda.length}</b><span>Atrasados</span></Link>
            <Link to="/estudio/repaso" className="card link stat"><b>{due}</b><span>Tarjetas por repasar</span></Link>
            {nextCall ? (
              <Link to="/congresos" className="card link stat"><b>{daysUntil(nextCall.abstract_deadline)}</b><span>Días para enviar a {nextCall.acronym ?? nextCall.name}</span></Link>
            ) : (
              <Link to="/proyectos" className="card link stat"><b>{isCoordinator ? projects.length : members.filter((m) => m.status === 'aceptado').length}</b><span>Proyectos{requests > 0 ? `, ${requests} solicitudes` : ''}</span></Link>
            )}
          </div>

          <div style={{ marginTop: 22 }}><TopicBox compact /></div>
          <div><QuickStudy compact /></div>
          <div><MotivationPanel /></div>

          {invites.length > 0 && (
            <section className="section">
              <div className="section-head"><h2>Invitaciones</h2></div>
              <div className="stack stagger">
                {invites.map((m) => (
                  <div key={m.project_id} className="card row wrap">
                    <span className="avatar"><Icon name="mail" /></span>
                    <Link to={`/proyectos/${m.project_id}`} style={{ flex: 1, minWidth: 200, color: 'inherit' }}>
                      <div className="strong">{title(m.project_id)}</div>
                      <div className="muted small">Te invitaron a colaborar</div>
                    </Link>
                    <button className="btn ghost sm" onClick={() => respond(m, 'rechazado')}>Rechazar</button>
                    <button className="btn primary sm" onClick={() => respond(m, 'aceptado')}>Aceptar</button>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="section">
            <div className="section-head"><h2>Tu semana</h2><Link to="/agenda?v=calendario">Calendario</Link></div>
            <div className="week">
              {days.map((d) => {
                const wd = new Date(d + 'T12:00')
                const ag = agenda.filter((a) => a.due_date === d)
                const ts = myTasks.filter((t) => t.due_date === d)
                const ev = events.filter((e) => e.event_date === d)
                const dl = deadlines.filter((c) => c.abstract_deadline === d)
                const st = study.filter((x) => x.date === d)
                return (
                  <div key={d} className={`week-day${d === todayIso ? ' today' : ''}`}>
                    <span className="wd">{wd.toLocaleDateString('es-MX', { weekday: 'short' }).replace('.', '')}</span>
                    <span className="wn">{wd.getDate()}</span>
                    {ev.map((e) => <Link key={e.id} to="/agenda?v=calendario" className="week-item" style={{ ['--c' as string]: '#3e5a73' }}>{e.start_time ? `${e.start_time.slice(0, 5)} ` : ''}{e.title}</Link>)}
                    {ag.map((a) => <Link key={a.id} to="/agenda" className={`week-item cat-${a.category}`} title={a.notes}>{a.due_time ? `${a.due_time.slice(0, 5)} ` : ''}{a.title}</Link>)}
                    {ts.map((t) => <Link key={t.id} to={`/proyectos/${t.project_id}`} className="week-item" style={{ ['--c' as string]: t.color ?? '#1b4f7e' }} title={title(t.project_id)}>{t.title}</Link>)}
                    {st.map((x) => <Link key={x.key} to={`/estudio/tema/${x.topicId}`} className={`week-item cat-estudio${x.done ? ' done' : ''}`} title={x.plan}>{x.title}</Link>)}
                    {dl.map((c) => <Link key={c.id} to="/congresos" className="week-item" style={{ ['--c' as string]: '#9a7440' }}>Cierre {c.acronym ?? c.name}</Link>)}
                  </div>
                )
              })}
            </div>
            {(late.length > 0 || lateAgenda.length > 0) && (
              <p className="small" style={{ marginTop: 10 }}>
                <span className="chip late" style={{ marginRight: 8 }}>Atrasado</span>
                {[...late.slice(0, 3).map((t) => t.title), ...lateAgenda.slice(0, 2).map((a) => a.title)].join(', ')}
                {late.length + lateAgenda.length > 5 ? ` y ${late.length + lateAgenda.length - 5} más` : ''}. <Link to="/tareas">Revisar</Link>
              </p>
            )}
          </section>

          <div className="grid two" style={{ marginTop: 40, alignItems: 'start' }}>
            <section>
              <div className="section-head"><h2>Estudio de este mes</h2><Link to="/estudio">Plan</Link></div>
              {topics.length ? (
                <div className="list">
                  {topics.slice(0, 6).map((t) => <Link key={t.id} to={`/estudio/tema/${t.id}`} className="list-row"><span>{t.title}</span><Icon name="chevron" /></Link>)}
                </div>
              ) : <p className="small muted">Sin temas para este mes. <Link to="/estudio">Crea o únete a un plan</Link>.</p>}
            </section>
            <section>
              <div className="section-head"><h2>Seguimiento de la semana</h2><Link to="/seguimiento">{daily ? 'Avisos de hoy' : 'Ver detalle'}</Link></div>
              {byPerson.size ? (
                <div className="list">
                  {[...byPerson.values()].slice(0, 6).map((p) => (
                    <Link key={p.name} to="/seguimiento" className="list-row">
                      <span><span className="strong">{p.name}</span><span className="tiny muted">{[...p.projects].slice(0, 2).join(', ')}</span></span>
                      <span className="small muted">{p.n} {p.n === 1 ? 'pendiente' : 'pendientes'}</span>
                    </Link>
                  ))}
                </div>
              ) : <p className="small muted">Todos van al día.</p>}
            </section>
          </div>

          {(recCongresses.length > 0 || recProjects.length > 0) && (
            <section className="section">
              <div className="section-head"><h2>Para ti</h2><Link to="/congresos">Congresos</Link></div>
              <div className="grid auto stagger">
                {recCongresses.map((c) => (
                  <Link key={c.id} to="/congresos" className="card link row" style={{ alignItems: 'flex-start' }}>
                    <DateBox date={c.start_date} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="strong clamp">{c.acronym ?? c.name}</div>
                      <div className="muted small">{fmtRange(c.start_date, c.end_date)}</div>
                      <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                        {forMe(c.specialty_id) && <span className="chip brand">Tu área</span>}
                        {c.abstract_deadline && (daysUntil(c.abstract_deadline) ?? -1) >= 0 && <Deadline date={c.abstract_deadline} />}
                      </div>
                    </div>
                  </Link>
                ))}
                {!isCoordinator && recProjects.map((p) => (
                  <Link key={p.id} to={`/proyectos/${p.id}`} className="card link">
                    <div className="row" style={{ gap: 6, marginBottom: 8 }}><span className="chip ok">Proyecto abierto</span></div>
                    <div className="strong clamp">{p.title}</div>
                    <div className="muted small">{specialtyName(p.specialty_id)}</div>
                  </Link>
                ))}
              </div>
            </section>
          )}
          {!projects.length && !topics.length && !agenda.length && <Empty icon="compass">Empieza creando un proyecto o un plan de estudio, o únete a un programa en Comunidad.</Empty>}
        </>
      )}
    </>
  )
}

/** Lunes de la semana actual. */
function weekStart() {
  const t = today()
  const d = new Date(t)
  d.setDate(t.getDate() - ((t.getDay() + 6) % 7))
  return d
}
