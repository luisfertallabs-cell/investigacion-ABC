import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import IdeasPanel from '../components/IdeasPanel'
import { studyType } from '../lib/roadmap'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { matchesUser, myMemberships, tasksFor } from '../lib/data'
import { MEMBER_STATUS, PROJECT_STATUS, phaseLabel } from '../lib/catalog'
import type { Congress, Member, Project, Task } from '../lib/types'
import { Deadline, Empty, Progress, Skeleton } from '../components/ui'
import { Icon } from '../components/Icon'

type Tab = 'mios' | 'disponibles' | 'todos' | 'ideas'

export default function Projects() {
  const { profile, isCoordinator, specialties, specialtyName } = useAuth()
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || (isCoordinator ? 'todos' : 'mios')
  const setTab = (t: Tab) => setParams({ tab: t }, { replace: true })
  const [loading, setLoading] = useState(true)
  const [projects, setProjects] = useState<Project[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [congresses, setCongresses] = useState<Congress[]>([])

  useEffect(() => {
    if (!profile) return
    ;(async () => {
      const [ps, ms, cs] = await Promise.all([
        supabase.from('projects').select('*').order('created_at', { ascending: false }).then((r) => (r.data as Project[]) ?? []),
        myMemberships(profile.id),
        supabase.from('congresses').select('*').then((r) => (r.data as Congress[]) ?? []),
      ])
      setProjects(ps); setMembers(ms); setCongresses(cs)
      const visible = isCoordinator ? 'all' : ms.filter((m) => m.status === 'aceptado').map((m) => m.project_id)
      setTasks(await tasksFor(visible))
      setLoading(false)
    })()
  }, [profile, isCoordinator])

  const statusOf = useMemo(() => new Map(members.map((m) => [m.project_id, m.status])), [members])

  if (!profile) return null

  const list = projects.filter((p) => {
    const st = statusOf.get(p.id)
    if (tab === 'mios') return st && st !== 'rechazado'
    if (tab === 'disponibles') return p.status === 'abierto' && !st
    return true
  }).sort((a, b) => {
    if (tab !== 'disponibles') return 0
    const ma = matchesUser(a.specialty_id, profile.specialty_id, profile.subspecialty_id, specialties) ? 0 : 1
    const mb = matchesUser(b.specialty_id, profile.specialty_id, profile.subspecialty_id, specialties) ? 0 : 1
    return ma - mb
  })

  const tabs: { id: Tab; label: string }[] = [
    ...(isCoordinator ? [{ id: 'todos' as Tab, label: 'Todos' }] : []),
    { id: 'mios', label: isCoordinator ? 'Donde participo' : 'Mis proyectos' },
    { id: 'disponibles', label: 'Disponibles' },
    { id: 'ideas', label: 'Banco de ideas' },
  ]

  return (
    <>
      <div className="page-head">
        <h1>Proyectos</h1>
        <div className="row" style={{ gap: 8 }}>
          {isCoordinator && <button className="btn ghost" onClick={() => exportCsv(projects, tasks, specialtyName)}><Icon name="download" />CSV</button>}
          <Link to="/proyectos/nuevo" className="btn primary"><Icon name="plus" />Nuevo proyecto</Link>
        </div>
      </div>

      <div className="tabs">
        {tabs.map((t) => <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>{t.label}</button>)}
      </div>

      {tab === 'ideas' ? <div className="page" key="ideas"><IdeasPanel /></div> : loading ? <Skeleton h={150} n={2} /> : list.length === 0 ? (
        <Empty icon="folder">{tab === 'disponibles' ? 'No hay proyectos abiertos' : 'Aún no hay proyectos'}</Empty>
      ) : (
        <div className="grid auto stagger" key={tab}>
          {list.map((p) => {
            const ts = tasks.filter((t) => t.project_id === p.id)
            const done = ts.filter((t) => t.done_at).length
            const next = ts.find((t) => !t.done_at)
            const st = statusOf.get(p.id)
            const congress = congresses.find((c) => c.id === p.congress_id)
            const forMe = matchesUser(p.specialty_id, profile.specialty_id, profile.subspecialty_id, specialties)
            return (
              <Link key={p.id} to={`/proyectos/${p.id}`} className={`card link${p.color ? ' tinted' : ''}`} style={{ display: 'flex', flexDirection: 'column', gap: 14, ...(p.color ? { ['--c' as string]: p.color } : {}) }}>
                <div className="row wrap" style={{ gap: 6 }}>
                  <span className={`chip ${p.status === 'abierto' ? 'ok' : p.status === 'en_curso' ? 'brand' : ''}`}>{PROJECT_STATUS[p.status]}</span>
                  <span className="chip outline">{phaseLabel(p.phase)}</span>
                  {p.blocker && <span className="chip late">Bloqueado</span>}
                  {st && st !== 'aceptado' && <span className="chip soon">{MEMBER_STATUS[st]}</span>}
                  {tab === 'disponibles' && forMe && <span className="chip brand">Tu área</span>}
                </div>
                <div>
                  <h3 className="clamp">{p.title}</h3>
                  <div className="muted small" style={{ marginTop: 4 }}>{[studyType(p.study_type)?.name, specialtyName(p.specialty_id), congress && (congress.acronym ?? congress.name)].filter(Boolean).join(', ')}</div>
                </div>
                {ts.length > 0 && (
                  <div style={{ marginTop: 'auto' }}>
                    <Progress value={(done / ts.length) * 100} />
                    <div className="row small muted" style={{ marginTop: 8 }}>
                      <span>{done} de {ts.length}</span>
                      <span className="spacer" />
                      {next && <Deadline date={next.due_date} />}
                    </div>
                  </div>
                )}
              </Link>
            )
          })}
        </div>
      )}
    </>
  )
}

function exportCsv(projects: Project[], tasks: Task[], specialtyName: (id: number | null | undefined) => string) {
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const head = ['Título', 'Tipo de estudio', 'Área', 'Estado', 'Fase', 'Inicio', 'Meta', 'Tareas', 'Hechas', 'Vencidas', 'Bloqueo']
  const today = new Date().toISOString().slice(0, 10)
  const rows = projects.map((p) => {
    const ts = tasks.filter((t) => t.project_id === p.id)
    return [p.title, studyType(p.study_type)?.name, specialtyName(p.specialty_id), PROJECT_STATUS[p.status], phaseLabel(p.phase), p.start_date, p.target_date,
      ts.length, ts.filter((t) => t.done_at).length, ts.filter((t) => !t.done_at && t.due_date < today).length, p.blocker].map(q).join(',')
  })
  const blob = new Blob(['\ufeff' + [head.map(q).join(','), ...rows].join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob); a.download = `proyectos-${today}.csv`; a.click()
  URL.revokeObjectURL(a.href)
}
