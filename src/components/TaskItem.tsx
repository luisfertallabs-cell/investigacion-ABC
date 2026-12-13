import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Icon } from './Icon'
import { Deadline } from './ui'
import { fmtDate } from '../lib/format'
import type { Task } from '../lib/types'

interface Props {
  task: Task
  projectTitle?: string
  assigneeName?: string
  canToggle: boolean
  onToggle: (t: Task) => void
  onEdit?: (t: Task) => void
}

/** Texto con URL convertidas en enlaces. */
export function Linkify({ text }: { text: string }) {
  const parts: ReactNode[] = []
  text.split(/(https:\/\/[^\s)]+)/g).forEach((p, i) => {
    if (/^https:\/\//.test(p)) {
      const clean = p.replace(/[.,;]+$/, '')
      parts.push(<a key={i} href={clean} target="_blank" rel="noreferrer">{new URL(clean).hostname.replace(/^www\./, '')}</a>)
      if (clean.length < p.length) parts.push(p.slice(clean.length))
    } else parts.push(p)
  })
  return <>{parts}</>
}

export default function TaskItem({ task, projectTitle, assigneeName, canToggle, onToggle, onEdit }: Props) {
  const [open, setOpen] = useState(false)
  const steps = task.description.split('\n').map((s) => s.trim()).filter(Boolean)
  const guide = task.guide?.trim() ?? ''
  const expandable = steps.length > 0 || !!guide
  const done = !!task.done_at
  const range = task.start_date && task.start_date !== task.due_date ? `${fmtDate(task.start_date, { day: 'numeric', month: 'short' })} al ${fmtDate(task.due_date)}` : fmtDate(task.due_date)
  const ask = `¿Cómo hago esta tarea paso a paso?: ${task.title.replace(/\s*\((día|semana) \d+ de \d+\)$/, '')}`
  return (
    <div className={`task${done ? ' done' : ''}${task.color ? ' tinted' : ''}`} style={task.color ? { ['--c' as string]: task.color } : undefined}>
      <button
        className={`task-check${done ? ' on' : ''}`}
        onClick={() => canToggle && onToggle(task)}
        disabled={!canToggle}
        aria-label={done ? 'Marcar pendiente' : 'Marcar hecha'}
      >
        {done && <Icon name="check" />}
      </button>
      <div style={{ minWidth: 0, cursor: expandable ? 'pointer' : undefined }} onClick={() => expandable && setOpen(!open)}>
        <div className="task-title">{task.title}</div>
        <div className="task-meta">
          <span>{range}</span>
          {projectTitle && <Link to={`/proyectos/${task.project_id}`} onClick={(e) => e.stopPropagation()} className="clamp">{projectTitle}</Link>}
          {assigneeName && <span>{assigneeName}</span>}
          {expandable && <span className="row" style={{ gap: 2 }}>{guide ? 'Cómo hacerlo' : `${steps.length} ${steps.length === 1 ? 'paso' : 'pasos'}`} <Icon name={open ? 'up' : 'down'} size={13} /></span>}
        </div>
        {open && (
          <div className="task-more" onClick={(e) => e.stopPropagation()}>
            {steps.length > 0 && <ol className="steps">{steps.map((s, i) => <li key={i}>{s}</li>)}</ol>}
            {guide && <p className="guide"><Linkify text={guide} /></p>}
            {guide && <Link className="small" to={`/proyectos/${task.project_id}?tab=asesor&q=${encodeURIComponent(ask)}`}>Preguntar al asesor</Link>}
          </div>
        )}
      </div>
      <div className="row" style={{ gap: 4 }}>
        <Deadline date={task.due_date} done={done} />
        {onEdit && <button className="icon-btn" onClick={() => onEdit(task)} aria-label="Editar"><Icon name="edit" /></button>}
      </div>
    </div>
  )
}
