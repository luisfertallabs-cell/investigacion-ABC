import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../lib/auth'
import { supabase } from '../../lib/supabase'
import { compliance, computeFollowUp, weekPlan } from '../../lib/followup'
import { loadFollowData, type FollowData } from '../../lib/followupData'
import { reschedule } from '../../lib/roadmap'
import { daysUntil, fmtDate, initials } from '../../lib/format'
import type { Project } from '../../lib/types'
import { Empty, Field, Modal, Progress, Skeleton, useToast } from '../ui'
import { Icon } from '../Icon'
import FollowCard from '../followup/FollowCard'
import WeeklyCard from '../followup/WeeklyCard'
import Gantt, { phaseRows } from '../followup/Gantt'

export default function FollowTab({ project, manage, onProject, rev = 0 }: { project: Project; manage: boolean; onProject: (p: Project) => void; rev?: number }) {
  const { profile } = useAuth()
  const toast = useToast()
  const [data, setData] = useState<FollowData | null>(null)
  const [moving, setMoving] = useState(false)
  const [target, setTarget] = useState(project.target_date ?? '')
  const [weekends, setWeekends] = useState(false)

  async function load() {
    if (!profile) return
    setData(await loadFollowData([project], profile))
  }
  useEffect(() => { load() }, [project.id, rev]) // eslint-disable-line react-hooks/exhaustive-deps

  const items = useMemo(() => (profile && data
    ? computeFollowUp({ me: profile.id, projects: [project], tasks: data.tasks, submissions: data.submissions, people: data.people, nudges: data.nudges })
    : []), [profile, data, project])

  if (!data || !profile) return <Skeleton h={90} n={3} />
  const team = [...(data.people.get(project.id)?.values() ?? [])].filter((p) => p.userId)
  const week = weekPlan(data.tasks)
  const pending = data.tasks.filter((t) => !t.done_at)
  const late = pending.filter((t) => (daysUntil(t.due_date) ?? 0) < 0)

  async function doReschedule() {
    if (!target) return
    const changes = reschedule(pending, target, weekends)
    for (let i = 0; i < changes.length; i += 10) {
      const res = await Promise.all(changes.slice(i, i + 10).map((c) => supabase.from('project_tasks').update({ start_date: c.start_date, due_date: c.due_date }).eq('id', c.id)))
      const err = res.find((r) => r.error)
      if (err) { toast(err.error!.message); return }
    }
    if (target !== project.target_date) {
      const { data: p } = await supabase.from('projects').update({ target_date: target }).eq('id', project.id).select().single()
      if (p) onProject(p as Project)
    }
    setMoving(false); toast(`${changes.length} pendientes reprogramados`); load()
  }

  return (
    <>
      <section className="section" style={{ marginTop: 0 }}>
        <div className="section-head">
          <h2>Cumplimiento del equipo</h2>
          {manage && pending.length > 0 && <button className="btn ghost sm" onClick={() => setMoving(true)}><Icon name="calendar" />Reprogramar pendientes</button>}
        </div>
        {team.length === 0 ? <Empty icon="users">Sin integrantes</Empty> : (
          <div className="grid auto stagger">
            {team.map((p) => {
              const c = compliance(data.tasks, p.userId!)
              return (
                <div key={p.key} className="card flat compliance">
                  <div className="row" style={{ gap: 10 }}>
                    <span className="avatar">{initials(p.name)}</span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="strong clamp">{p.name}{p.userId === profile.id ? ' (tú)' : ''}</div>
                      <div className="tiny muted">{c.total ? `${c.done} de ${c.total} hechas` : 'Sin tareas asignadas'}</div>
                    </div>
                    {c.rate !== null && <span className={`chip ${c.rate >= 80 ? 'ok' : c.rate >= 50 ? 'soon' : 'late'}`}>{c.rate} %</span>}
                  </div>
                  {c.total > 0 && <div style={{ marginTop: 12 }}><Progress value={(c.done / c.total) * 100} /></div>}
                  <div className="row wrap small" style={{ gap: 6, marginTop: 10 }}>
                    {c.overdue.length > 0 ? <span className="chip late">{c.overdue.length} {c.overdue.length === 1 ? 'vencida' : 'vencidas'}</span> : c.total > 0 && <span className="chip ok">Al día</span>}
                    {c.today.length > 0 && <span className="chip soon">{c.today.length} para hoy</span>}
                    {c.done > 0 && <span className="chip outline">{c.onTime} a tiempo</span>}
                  </div>
                  {c.overdue.length > 0 && (
                    <ul className="follow-tasks">
                      {c.overdue.slice(0, 3).map((t) => <li key={t.id}><span>{t.title}</span><span className="muted">{fmtDate(t.due_date, { day: 'numeric', month: 'short' })}</span></li>)}
                    </ul>
                  )}
                </div>
              )
            })}
          </div>
        )}
        <p className="tiny muted" style={{ marginTop: 10 }}>El porcentaje cuenta las tareas que ya debían estar hechas. {late.length ? `${late.length} ${late.length === 1 ? 'tarea vencida' : 'tareas vencidas'} en el proyecto.` : ''}</p>
      </section>

      <section className="section">
        <div className="section-head"><h2>A quién escribirle hoy</h2></div>
        {items.length ? <div className="stack stagger">{items.map((i) => <FollowCard key={i.key} item={i} showProject={false} />)}</div> : <Empty icon="check">Nadie tiene pendientes que requieran mensaje hoy</Empty>}
      </section>

      {week.byPerson.size > 0 && (
        <section className="section">
          <div className="section-head"><h2>Esta semana</h2><span className="small muted">Del {fmtDate(week.monday, { day: 'numeric', month: 'short' })} al {fmtDate(week.sunday, { day: 'numeric', month: 'short' })}</span></div>
          <div className="grid two stagger">
            {[...week.byPerson.entries()].map(([uid, ts]) => {
              const person = data.people.get(project.id)?.get(uid)
              if (!person) return null
              return <WeeklyCard key={uid} person={person} groups={[{ projectId: project.id, project: project.title, tasks: ts }]} isMe={uid === profile.id} />
            })}
          </div>
        </section>
      )}

      {data.tasks.length > 0 && (
        <section className="section">
          <div className="section-head"><h2>Cronograma</h2>{project.target_date && <span className="small muted">Meta {fmtDate(project.target_date)}</span>}</div>
          <div className="card"><Gantt rows={phaseRows(data.tasks)} /></div>
        </section>
      )}

      {moving && (
        <Modal title="Reprogramar pendientes" onClose={() => setMoving(false)} footer={<>
          <button className="btn ghost" onClick={() => setMoving(false)}>Cancelar</button>
          <button className="btn primary" onClick={doReschedule} disabled={!target}>Reprogramar</button>
        </>}>
          <p className="muted small" style={{ marginBottom: 16 }}>Los {pending.length} pendientes se reparten desde hoy hasta la fecha meta, en el mismo orden y con el mismo peso. Lo ya hecho no cambia.</p>
          <div className="form-grid">
            <Field label="Fecha meta" required>
              <input className="input" type="date" value={target} onChange={(e) => setTarget(e.target.value)} />
            </Field>
            <Field label="Días de trabajo" group>
              <label className="check"><input type="checkbox" checked={weekends} onChange={(e) => setWeekends(e.target.checked)} /><span>Incluir fines de semana</span></label>
            </Field>
          </div>
        </Modal>
      )}
    </>
  )
}
