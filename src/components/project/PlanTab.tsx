import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { toggleTask } from '../../lib/data'
import { useDirectory } from '../../lib/directory'
import { phaseLabel } from '../../lib/catalog'
import { routeFor } from '../../lib/stages'
import { currentPhaseFromTasks } from '../../lib/roadmap'
import { addDays, daysUntil, isoDate, today } from '../../lib/format'
import type { Member, Project, ProjectPhase, Task } from '../../lib/types'
import { ColorPicker, Empty, Field, Modal, Progress, Segmented, Skeleton, useToast } from '../ui'
import { Icon } from '../Icon'
import TaskItem from '../TaskItem'
import { RoadmapModal } from './Roadmap'

type Filter = 'pendientes' | 'hoy' | 'semana' | 'todo'

export default function PlanTab({ project, manage, onProject, rev = 0 }: { project: Project; manage: boolean; onProject: (p: Project) => void; rev?: number }) {
  const projectId = project.id
  const toast = useToast()
  const { profile } = useAuth()
  const people = useDirectory()
  const canEdit = (t: Task) => manage || (!!t.created_by && t.created_by === profile?.id)
  const [tasks, setTasks] = useState<Task[] | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [editing, setEditing] = useState<Partial<Task> | null>(null)
  const [filter, setFilter] = useState<Filter>('pendientes')
  const [onlyMine, setOnlyMine] = useState(false)
  const [roadmap, setRoadmap] = useState(false)
  const [open, setOpen] = useState<Record<string, boolean>>({})

  async function load() {
    const [{ data: t }, { data: m }] = await Promise.all([
      supabase.from('project_tasks').select('*').eq('project_id', projectId).order('due_date').order('position'),
      supabase.from('project_members').select('*').eq('project_id', projectId).eq('status', 'aceptado'),
    ])
    setTasks((t as Task[]) ?? [])
    setMembers((m as Member[]) ?? [])
  }
  useEffect(() => { load() }, [projectId, rev]) // eslint-disable-line react-hooks/exhaustive-deps

  const name = (uid: string | null) => (uid ? people.find((p) => p.id === uid)?.full_name : undefined)
  const team = members.map((m) => ({ id: m.user_id, name: name(m.user_id) ?? '' })).filter((t) => t.name)

  const visible = useMemo(() => {
    if (!tasks) return []
    const end = isoDate(addDays(today(), 6 - ((today().getDay() + 6) % 7)))
    return tasks.filter((t) => {
      if (onlyMine && t.assignee_id !== profile?.id && t.assignee_id) return false
      if (filter === 'todo') return true
      if (t.done_at) return false
      if (filter === 'hoy') return (t.start_date ?? t.due_date) <= isoDate(today())
      if (filter === 'semana') return (t.start_date ?? t.due_date) <= end
      return true
    })
  }, [tasks, filter, onlyMine, profile?.id])

  const groups = useMemo(() => {
    const m = new Map<string, Task[]>()
    for (const t of visible) {
      const k = t.phase ?? ''
      m.set(k, [...(m.get(k) ?? []), t])
    }
    const order = routeFor(project).map((s) => s.key as string)
    return [...m.entries()].sort((a, b) => (a[0] ? order.indexOf(a[0]) : 99) - (b[0] ? order.indexOf(b[0]) : 99))
  }, [visible, project.study_type])

  async function onToggle(t: Task) {
    const next = await toggleTask(t)
    setTasks((all) => all!.map((x) => (x.id === t.id ? next : x)))
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!editing) return
    const payload = {
      project_id: projectId,
      title: editing.title?.trim() ?? '',
      description: editing.description ?? '',
      guide: editing.guide ?? '',
      due_date: editing.due_date,
      start_date: editing.start_date || null,
      phase: editing.phase || null,
      assignee_id: editing.assignee_id || null,
      position: editing.position ?? (tasks?.length ?? 0),
      color: editing.color ?? null,
    }
    if (payload.start_date && payload.due_date && payload.start_date > payload.due_date) return toast('El inicio debe ser antes de la fecha límite')
    const { error } = editing.id
      ? await supabase.from('project_tasks').update(payload).eq('id', editing.id)
      : await supabase.from('project_tasks').insert(payload)
    if (error) return toast(error.message)
    setEditing(null); toast('Tarea guardada'); load()
  }

  async function remove() {
    if (!editing?.id) return
    await supabase.from('project_tasks').delete().eq('id', editing.id)
    setEditing(null); load()
  }

  async function advance(phase: ProjectPhase) {
    const { data, error } = await supabase.from('projects').update({ phase }).eq('id', projectId).select().single()
    if (error) return toast('No se pudo guardar')
    onProject(data as Project); toast(`Avanzaron a ${phaseLabel(phase)}`)
  }

  if (!tasks) return <Skeleton h={70} n={4} />
  const done = tasks.filter((t) => t.done_at).length
  const order = routeFor(project).map((s) => s.key)
  const computed = currentPhaseFromTasks(tasks, order)
  const suggest = manage && computed && order.indexOf(computed) > order.indexOf(project.phase) ? computed : null
  const todayCount = tasks.filter((t) => !t.done_at && (t.start_date ?? t.due_date) <= isoDate(today()) && (!t.assignee_id || t.assignee_id === profile?.id)).length

  return (
    <>
      {suggest && (
        <div className="card flat row wrap banner" style={{ marginBottom: 18 }}>
          <Icon name="spark" />
          <span style={{ flex: 1, minWidth: 200 }} className="small">Las tareas de {phaseLabel(project.phase)} ya están hechas. ¿Avanzar el proyecto a {phaseLabel(suggest)}?</span>
          <button className="btn primary sm" onClick={() => advance(suggest)}>Avanzar</button>
        </div>
      )}

      <div className="row wrap" style={{ marginBottom: 18, gap: 12 }}>
        {tasks.length > 0 && (
          <div style={{ flex: 1, minWidth: 200, maxWidth: 360 }}>
            <Progress value={(done / tasks.length) * 100} />
            <div className="small muted" style={{ marginTop: 6 }}>{done} de {tasks.length} hechas{todayCount ? `, ${todayCount} tuyas para hoy` : ''}</div>
          </div>
        )}
        <span className="spacer" />
        {manage && <button className="btn primary sm" onClick={() => setRoadmap(true)}><Icon name="spark" />Ruta guiada</button>}
        <button className="btn ghost sm" onClick={() => setEditing({ due_date: isoDate(addDays(today(), 7)), description: '', guide: '', assignee_id: profile?.id ?? null })}>
          <Icon name="plus" />Tarea
        </button>
      </div>

      {tasks.length > 0 && (
        <div className="row wrap" style={{ gap: 10, marginBottom: 18 }}>
          <Segmented value={filter} options={[{ value: 'hoy', label: 'Hasta hoy' }, { value: 'semana', label: 'Esta semana' }, { value: 'pendientes', label: 'Pendientes' }, { value: 'todo', label: 'Todo' }]} onChange={setFilter} />
          <label className="check"><input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} /><span>Solo mías</span></label>
        </div>
      )}

      {tasks.length === 0 ? (
        <div className="card flat empty-cta">
          <Icon name="spark" />
          <div className="strong">Sin plan de trabajo</div>
          <p className="small muted">{manage ? 'La ruta guiada arma el plan día a día según el tipo de estudio, con la guía de cada tarea, y lo reparte entre el equipo hasta tu fecha meta.' : 'Quien administra el proyecto puede generar la ruta guiada. También puedes agregar tareas.'}</p>
          {manage && <button className="btn primary" onClick={() => setRoadmap(true)}>Crear ruta guiada</button>}
        </div>
      ) : visible.length === 0 ? <Empty icon="check">{filter === 'hoy' ? 'Nada pendiente para hoy' : 'Sin tareas en este filtro'}</Empty> : (
        <div className="stack" style={{ gap: 22 }}>
          {groups.map(([k, ts]) => {
            const all = tasks.filter((t) => (t.phase ?? '') === k)
            const doneG = all.filter((t) => t.done_at).length
            const late = ts.some((t) => !t.done_at && (daysUntil(t.due_date) ?? 0) < 0)
            const isOpen = open[k] ?? (groups.length <= 2 || ts.some((t) => !t.done_at) || filter !== 'todo')
            return (
              <div key={k || 'sin'}>
                {groups.length > 1 || k ? (
                  <button className="group-head" onClick={() => setOpen({ ...open, [k]: !isOpen })} aria-expanded={isOpen}>
                    <Icon name={isOpen ? 'down' : 'chevron'} size={14} />
                    <span className="strong">{k ? phaseLabel(k as ProjectPhase) : 'Otras tareas'}</span>
                    <span className="tiny muted">{doneG} de {all.length}</span>
                    {late && <span className="chip late">Atrasada</span>}
                  </button>
                ) : null}
                {isOpen && (
                  <div className="stack stagger">
                    {ts.map((t) => (
                      <TaskItem key={t.id} task={t} assigneeName={name(t.assignee_id) ?? (t.assignee_id ? '' : 'Equipo')} canToggle onToggle={onToggle} onEdit={canEdit(t) ? (x) => setEditing(x) : undefined} />
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {roadmap && (
        <RoadmapModal project={project} team={team} hasPending={tasks.some((t) => !t.done_at)}
          onClose={() => setRoadmap(false)} onDone={(p) => { setRoadmap(false); onProject(p); load() }} />
      )}

      {editing && (
        <Modal
          title={editing.id ? 'Editar tarea' : 'Nueva tarea'}
          onClose={() => setEditing(null)}
          footer={<>
            {editing.id && <button className="btn danger" onClick={remove} style={{ marginRight: 'auto' }}>Eliminar</button>}
            <button className="btn ghost" onClick={() => setEditing(null)}>Cancelar</button>
            <button className="btn primary" form="task-form" disabled={!editing.title?.trim() || !editing.due_date}>Guardar</button>
          </>}
        >
          <form id="task-form" onSubmit={save} className="form-grid">
            <Field label="Título" required full>
              <input className="input" value={editing.title ?? ''} onChange={(e) => setEditing({ ...editing, title: e.target.value })} autoFocus />
            </Field>
            <Field label="Inicio">
              <input className="input" type="date" value={editing.start_date ?? ''} onChange={(e) => setEditing({ ...editing, start_date: e.target.value })} />
            </Field>
            <Field label="Fecha límite" required>
              <input className="input" type="date" value={editing.due_date ?? ''} onChange={(e) => setEditing({ ...editing, due_date: e.target.value })} />
            </Field>
            <Field label="Responsable">
              <select className="select" value={editing.assignee_id ?? ''} onChange={(e) => setEditing({ ...editing, assignee_id: e.target.value || null })}>
                <option value="">Todo el equipo</option>
                {members.map((m) => <option key={m.user_id} value={m.user_id}>{name(m.user_id)}</option>)}
              </select>
            </Field>
            <Field label="Etapa">
              <select className="select" value={editing.phase ?? ''} onChange={(e) => setEditing({ ...editing, phase: (e.target.value || null) as ProjectPhase | null })}>
                <option value="">Sin etapa</option>
                {routeFor(project).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </Field>
            <Field label="Color" full group>
              <ColorPicker value={editing.color ?? null} onChange={(color) => setEditing({ ...editing, color })} />
            </Field>
            <Field label="Pasos a seguir" hint="Uno por línea" full>
              <textarea className="textarea" rows={4} value={editing.description ?? ''} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
            </Field>
            <Field label="Cómo hacerlo" hint="Explicación o recurso para aprender a hacer la tarea" full>
              <textarea className="textarea" rows={3} value={editing.guide ?? ''} onChange={(e) => setEditing({ ...editing, guide: e.target.value })} />
            </Field>
          </form>
        </Modal>
      )}
    </>
  )
}
