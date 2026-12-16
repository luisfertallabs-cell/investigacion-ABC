import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { myMemberships, projectsByIds } from '../lib/data'
import { computeFollowUp, weekPlan, type FollowItem, type Person } from '../lib/followup'
import { loadFollowData, type FollowData } from '../lib/followupData'
import { fmtDate } from '../lib/format'
import type { Congress, CongressPlan, Project } from '../lib/types'
import { Empty, Segmented, Skeleton } from '../components/ui'
import FollowCard from '../components/followup/FollowCard'
import WeeklyCard, { type WeekGroup } from '../components/followup/WeeklyCard'
import Gantt, { projectRows } from '../components/followup/Gantt'

type View = 'hoy' | 'semana' | 'cronograma'

export default function FollowUp() {
  const { profile, isCoordinator } = useAuth()
  const daily = profile?.follow_frequency === 'diario'
  const [view, setView] = useState<View>(daily ? 'hoy' : 'semana')
  const [projects, setProjects] = useState<Project[] | null>(null)
  const [data, setData] = useState<FollowData | null>(null)
  const [congresses, setCongresses] = useState<Congress[]>([])
  const [plans, setPlans] = useState<CongressPlan[]>([])
  const [scope, setScope] = useState<'mios' | 'todos'>('mios')

  useEffect(() => {
    if (!profile) return
    ;(async () => {
      const ms = await myMemberships(profile.id)
      const accepted = ms.filter((m) => m.status === 'aceptado').map((m) => m.project_id)
      let ps: Project[]
      if (isCoordinator && scope === 'todos') {
        ps = ((await supabase.from('projects').select('*').neq('status', 'cerrado')).data as Project[]) ?? []
      } else {
        const own = ((await supabase.from('projects').select('*').eq('created_by', profile.id)).data as Project[]) ?? []
        const linked = await projectsByIds(accepted.filter((id) => !own.some((p) => p.id === id)))
        ps = [...own, ...linked].filter((p) => p.status !== 'cerrado')
      }
      const [d, pl] = await Promise.all([
        loadFollowData(ps, profile),
        supabase.from('congress_plans').select('*').then((r) => (r.data as CongressPlan[]) ?? []),
      ])
      if (pl.length) {
        const { data: cs } = await supabase.from('congresses').select('*').in('id', pl.map((x) => x.congress_id))
        setCongresses((cs as Congress[]) ?? [])
      }
      setPlans(pl); setProjects(ps); setData(d)
    })()
  }, [profile, isCoordinator, scope])

  const items = useMemo(() => (profile && projects && data
    ? computeFollowUp({ me: profile.id, projects, tasks: data.tasks, submissions: data.submissions, people: data.people, nudges: data.nudges, congresses, plans })
    : []), [profile, projects, data, congresses, plans])

  const week = useMemo(() => {
    if (!data || !projects) return { monday: '', sunday: '', cards: [] as { person: Person; groups: WeekGroup[] }[] }
    const w = weekPlan(data.tasks)
    const cards: { person: Person; groups: WeekGroup[] }[] = []
    for (const [uid, ts] of w.byPerson) {
      const groups: WeekGroup[] = []
      let person: Person | undefined
      for (const p of projects) {
        const mine = ts.filter((t) => t.project_id === p.id)
        if (!mine.length) continue
        person = person ?? data.people.get(p.id)?.get(uid)
        groups.push({ projectId: p.id, project: p.title, tasks: mine })
      }
      if (person && groups.length) cards.push({ person, groups })
    }
    cards.sort((a, b) => Number(b.person.userId === profile?.id) - Number(a.person.userId === profile?.id) || a.person.name.localeCompare(b.person.name))
    return { monday: w.monday, sunday: w.sunday, cards }
  }, [data, projects, profile])

  if (!profile) return null
  const mine = items.filter((i) => !i.person)
  const team = items.filter((i) => i.person)
  const pendingTeam = team.filter((i) => !i.sent).length

  const onSent = () => {}

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Seguimiento</div>
          <h1>¿Quién va al día?</h1>
        </div>
        {isCoordinator && <Segmented value={scope} options={[{ value: 'mios', label: 'Mis proyectos' }, { value: 'todos', label: 'Todos' }]} onChange={(v) => { setScope(v); setProjects(null) }} />}
      </div>

      <div className="tabs">
        {((daily
          ? [['hoy', `Hoy${pendingTeam ? ` (${pendingTeam})` : ''}`], ['semana', 'Semana'], ['cronograma', 'Cronograma']]
          : [['semana', 'Semana'], ['hoy', 'Avisos'], ['cronograma', 'Cronograma']]) as [View, string][]).map(([v, l]) => (
          <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{l}</button>
        ))}
      </div>

      {!projects || !data ? <Skeleton h={120} n={3} /> : projects.length === 0 ? (
        <Empty icon="folder">Aún no participas en proyectos. <Link to="/proyectos/nuevo">Crea uno con la ruta guiada</Link></Empty>
      ) : (
        <div className="page" key={view}>
          {view === 'hoy' && (
            <>
              <section className="section" style={{ marginTop: 0 }}>
                <div className="section-head"><h2>Lo tuyo</h2></div>
                {mine.length ? <div className="stack stagger">{mine.map((i) => <FollowCard key={i.key} item={i} />)}</div> : <Empty icon="check">Vas al día</Empty>}
              </section>
              <section className="section">
                <div className="section-head"><h2>Tu equipo</h2><span className="small muted">Mensajes listos para WhatsApp</span></div>
                {team.length ? <div className="stack stagger">{team.map((i: FollowItem) => <FollowCard key={i.key} item={i} onSent={onSent} />)}</div> : <Empty icon="users">Todo el equipo va al día</Empty>}
              </section>
            </>
          )}
          {view === 'semana' && (
            <>
              <p className="muted small" style={{ marginBottom: 16 }}>Del {fmtDate(week.monday, { day: 'numeric', month: 'long' })} al {fmtDate(week.sunday, { day: 'numeric', month: 'long' })}, incluye lo atrasado.</p>
              {week.cards.length ? (
                <div className="grid two stagger">{week.cards.map((c) => <WeeklyCard key={c.person.key} person={c.person} groups={c.groups} isMe={c.person.userId === profile.id} />)}</div>
              ) : <Empty icon="calendar">Sin tareas asignadas esta semana</Empty>}
            </>
          )}
          {view === 'cronograma' && (
            projectRows(projects, data.tasks).length ? <div className="card"><Gantt rows={projectRows(projects, data.tasks)} /></div> : <Empty icon="calendar">Los proyectos aún no tienen plan con fechas</Empty>
          )}
        </div>
      )}
    </>
  )
}
