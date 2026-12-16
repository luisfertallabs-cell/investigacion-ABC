import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { isMine, myMemberships, tasksFor, toggleTask } from '../lib/data'
import { daysUntil } from '../lib/format'
import type { Project, Task } from '../lib/types'
import { Empty, Progress, Segmented, Skeleton } from '../components/ui'
import TaskItem from '../components/TaskItem'

type Scope = 'mias' | 'todas'

export default function Tasks() {
  const { profile, isCoordinator } = useAuth()
  const [tasks, setTasks] = useState<Task[] | null>(null)
  const [projects, setProjects] = useState<Project[]>([])
  const [filter, setFilter] = useState<string>('')
  const [scope, setScope] = useState<Scope>('mias')
  const [showDone, setShowDone] = useState(false)
  const [view, setView] = useState<'proyecto' | 'fecha'>(() => (localStorage.getItem('tareas-vista') as 'proyecto' | 'fecha') || 'proyecto')
  const [folded, setFolded] = useState<string[]>([])

  useEffect(() => {
    if (!profile) return
    ;(async () => {
      const ms = await myMemberships(profile.id)
      const accepted = ms.filter((m) => m.status === 'aceptado').map((m) => m.project_id)
      const ids = isCoordinator ? 'all' : accepted
      const [ts, ps] = await Promise.all([
        tasksFor(ids),
        supabase.from('projects').select('*').neq('status', 'cerrado').then((r) => (r.data as Project[]) ?? []),
      ])
      setProjects(ps)
      setTasks(ts.filter((t) => ps.some((p) => p.id === t.project_id)))
      if (isCoordinator && !accepted.length) setScope('todas')
    })()
  }, [profile, isCoordinator])

  if (!profile) return null
  const title = (id: string) => projects.find((p) => p.id === id)?.title

  async function onToggle(t: Task) {
    const next = await toggleTask(t)
    setTasks((all) => all!.map((x) => (x.id === t.id ? next : x)))
  }

  const list = (tasks ?? []).filter((t) => (!filter || t.project_id === filter) && (scope === 'todas' || isMine(t, profile.id)))
  const pending = list.filter((t) => !t.done_at)
  const groups = [
    { label: 'Vencidas', items: pending.filter((t) => (daysUntil(t.due_date) ?? 0) < 0) },
    { label: 'Esta semana', items: pending.filter((t) => { const d = daysUntil(t.due_date) ?? 0; return d >= 0 && d <= 7 }) },
    { label: 'Próximas', items: pending.filter((t) => (daysUntil(t.due_date) ?? 0) > 7) },
  ]
  const done = list.filter((t) => t.done_at)
  const projectIds = [...new Set((tasks ?? []).map((t) => t.project_id))]
  const byProject = projectIds
    .filter((id) => !filter || id === filter)
    .map((id) => {
      const all = (tasks ?? []).filter((t) => t.project_id === id)
      const mine = list.filter((t) => t.project_id === id)
      const open = mine.filter((t) => !t.done_at).sort((a, b) => a.due_date.localeCompare(b.due_date))
      return {
        id, project: projects.find((p) => p.id === id), open,
        late: open.filter((t) => (daysUntil(t.due_date) ?? 0) < 0).length,
        week: open.filter((t) => { const d = daysUntil(t.due_date) ?? 0; return d >= 0 && d <= 7 }).length,
        pct: all.length ? (all.filter((t) => t.done_at).length / all.length) * 100 : 0,
      }
    })
    .filter((g) => g.open.length)
    .sort((a, b) => b.late - a.late || (a.open[0]?.due_date ?? '').localeCompare(b.open[0]?.due_date ?? ''))
  const setV = (v: 'proyecto' | 'fecha') => { setView(v); localStorage.setItem('tareas-vista', v) }

  return (
    <>
      <div className="page-head">
        <h1>Tareas</h1>
        <div className="row wrap">
          <Segmented value={view} onChange={setV} options={[{ value: 'proyecto', label: 'Por proyecto' }, { value: 'fecha', label: 'Por fecha' }]} />
          <div className="segmented">
            <button className={scope === 'mias' ? 'on' : ''} onClick={() => setScope('mias')}>Mías</button>
            <button className={scope === 'todas' ? 'on' : ''} onClick={() => setScope('todas')}>{isCoordinator ? 'Todas' : 'Del equipo'}</button>
          </div>
          {projectIds.length > 1 && (
            <select className="select" value={filter} onChange={(e) => setFilter(e.target.value)} style={{ width: 240 }}>
              <option value="">Todos los proyectos</option>
              {projectIds.map((id) => <option key={id} value={id}>{title(id)}</option>)}
            </select>
          )}
        </div>
      </div>

      {!tasks ? <Skeleton h={70} n={5} /> : !list.length ? <Empty icon="check">Sin tareas asignadas</Empty> : (
        <>
          {view === 'proyecto' && byProject.map((g) => {
            const shut = folded.includes(g.id)
            return (
              <section key={g.id} className="task-project" style={{ ['--c' as string]: g.project?.color ?? 'var(--brand)' }}>
                <div className="task-project-head">
                  <button className="fold" aria-expanded={!shut} onClick={() => setFolded(shut ? folded.filter((x) => x !== g.id) : [...folded, g.id])}>
                    <span className="swatch" />
                    <span className="strong clamp">{g.project?.title ?? 'Proyecto'}</span>
                  </button>
                  <span className="small muted">{g.open.length} pendientes</span>
                  {g.late > 0 && <span className="chip late">{g.late} vencidas</span>}
                  {g.week > 0 && <span className="chip soon">{g.week} esta semana</span>}
                  <span className="spacer" />
                  <div style={{ width: 120 }}><Progress value={g.pct} /></div>
                  <Link className="btn quiet sm" to={`/proyectos/${g.id}?tab=plan`}>Abrir</Link>
                </div>
                {!shut && (
                  <div className="stack stagger">
                    {g.open.map((t) => <TaskItem key={t.id} task={t} canToggle onToggle={onToggle} />)}
                  </div>
                )}
              </section>
            )
          })}
          {view === 'fecha' && groups.filter((g) => g.items.length).map((g) => (
            <section key={g.label} className="section" style={{ marginTop: 0, marginBottom: 32 }}>
              <div className="section-head"><h2>{g.label}</h2><span className="muted small">{g.items.length}</span></div>
              <div className="stack stagger">
                {g.items.map((t) => <TaskItem key={t.id} task={t} projectTitle={title(t.project_id)} canToggle onToggle={onToggle} />)}
              </div>
            </section>
          ))}
          {!pending.length && <Empty icon="check">Todo al día</Empty>}
          {done.length > 0 && (
            <section className="section">
              <button className="btn quiet sm" onClick={() => setShowDone(!showDone)} style={{ marginLeft: -10 }}>
                {showDone ? 'Ocultar' : 'Ver'} completadas ({done.length})
              </button>
              {showDone && (
                <div className="stack stagger" style={{ marginTop: 12 }}>
                  {done.map((t) => <TaskItem key={t.id} task={t} projectTitle={title(t.project_id)} canToggle onToggle={onToggle} />)}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </>
  )
}
