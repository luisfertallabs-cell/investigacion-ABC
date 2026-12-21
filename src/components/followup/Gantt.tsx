import { Link } from 'react-router-dom'
import { phaseLabel } from '../../lib/catalog'
import { daysUntil, fmtDate, isoDate, parseDate, today } from '../../lib/format'
import type { Project, ProjectPhase, Task } from '../../lib/types'

export interface GanttMark { date: string; state: 'hecho' | 'pendiente' | 'vencido'; title: string }
export interface GanttRow { key: string; label: string; sub?: string; start: string; end: string; done: number; total: number; late: boolean; color?: string | null; href?: string; marks?: GanttMark[] }

/** Cada tarea como marca: hecha en la fecha en que se completó, pendiente o vencida en su fecha límite. */
function marksOf(ts: Task[]): GanttMark[] {
  return ts.map((t) => {
    if (t.done_at) return { date: t.done_at.slice(0, 10), state: 'hecho' as const, title: `${t.title}, hecha el ${fmtDate(t.done_at.slice(0, 10), { day: 'numeric', month: 'short' })}` }
    const late = (daysUntil(t.due_date) ?? 0) < 0
    return { date: t.due_date, state: late ? 'vencido' as const : 'pendiente' as const, title: `${t.title}, ${late ? 'venció' : 'vence'} el ${fmtDate(t.due_date, { day: 'numeric', month: 'short' })}` }
  })
}

const PHASE_COLORS: Record<ProjectPhase, string> = {
  pregunta: '#2a78d6', literatura: '#3a6ab8', diseno: '#55657a', protocolo: '#eb6834', comite: '#c2417a',
  recoleccion: '#1baf7a', analisis: '#b08a3e', redaccion: '#7a5af5', envio: '#138a8a', publicado: '#2f8f5b',
  caso: '#2a78d6', consentimiento: '#c2417a',
}
export const phaseColor = (p: ProjectPhase | null | undefined) => (p ? PHASE_COLORS[p] : '#0072ce')

/** Una fila por fase del proyecto a partir de sus tareas. */
export function phaseRows(tasks: Task[]): GanttRow[] {
  const map = new Map<string, Task[]>()
  for (const t of tasks) {
    const k = t.phase ?? 'sin'
    map.set(k, [...(map.get(k) ?? []), t])
  }
  return [...map.entries()].map(([k, ts]) => {
    const start = ts.reduce((a, t) => ((t.start_date ?? t.due_date) < a ? (t.start_date ?? t.due_date) : a), '9999')
    const end = ts.reduce((a, t) => (t.due_date > a ? t.due_date : a), '')
    const done = ts.filter((t) => t.done_at).length
    const late = ts.some((t) => !t.done_at && (daysUntil(t.due_date) ?? 0) < 0)
    return { key: k, label: k === 'sin' ? 'Otras tareas' : phaseLabel(k as ProjectPhase), start, end, done, total: ts.length, late, color: k === 'sin' ? null : phaseColor(k as ProjectPhase), marks: marksOf(ts) }
  }).sort((a, b) => a.start.localeCompare(b.start))
}

/** Una fila por proyecto. */
export function projectRows(projects: Project[], tasks: Task[]): GanttRow[] {
  return projects.flatMap((p) => {
    const ts = tasks.filter((t) => t.project_id === p.id)
    if (!ts.length) return []
    const rows = phaseRows(ts)
    const start = p.start_date ?? rows[0].start
    const end = p.target_date ?? rows.reduce((a, r) => (r.end > a ? r.end : a), '')
    const done = ts.filter((t) => t.done_at).length
    return [{ key: p.id, label: p.title, sub: phaseLabel(p.phase), start, end, done, total: ts.length, late: rows.some((r) => r.late), color: p.color, href: `/proyectos/${p.id}?tab=seguimiento`, marks: marksOf(ts) }]
  })
}

export default function Gantt({ rows }: { rows: GanttRow[] }) {
  if (!rows.length) return null
  const dates = rows.flatMap((r) => [r.start, r.end, ...(r.marks ?? []).map((m) => m.date)])
  const min = dates.reduce((a, d) => (d < a ? d : a), rows[0].start)
  const max = dates.reduce((a, d) => (d > a ? d : a), rows[0].end)
  const t0 = parseDate(min).getTime()
  const span = Math.max(1, (parseDate(max).getTime() - t0) / 86400000 + 1)
  const pos = (d: string) => (((parseDate(d).getTime() - t0) / 86400000) / span) * 100
  const now = isoDate(today())
  const months: { label: string; left: number }[] = []
  const m = parseDate(min); m.setDate(1)
  while (isoDate(m) <= max) {
    const iso = isoDate(m)
    if (iso >= min) months.push({ label: m.toLocaleDateString('es-MX', { month: 'short' }).replace('.', '').replace(/^./, (c) => c.toUpperCase()), left: pos(iso) })
    m.setMonth(m.getMonth() + 1)
  }
  return (
    <div className="gantt">
      {rows.some((r) => r.marks?.length) && (
        <div className="gantt-legend tiny muted">
          <span><i className="gantt-mark hecho" />Hecho</span>
          <span><i className="gantt-mark pendiente" />Por hacer</span>
          <span><i className="gantt-mark vencido" />Vencido</span>
          <span><i className="gantt-today-key" />Hoy</span>
        </div>
      )}
      <div className="gantt-scale">
        {months.map((x) => <span key={x.left} style={{ left: `${x.left}%` }}>{x.label}</span>)}
      </div>
      {rows.map((r) => {
        const left = pos(r.start), width = Math.max(1.5, pos(r.end) - left + 100 / span)
        const label = (
          <div className="gantt-label">
            <span className="clamp strong small">{r.label}</span>
            <span className="tiny muted">{r.sub ? `${r.sub}, ` : ''}{fmtDate(r.start, { day: 'numeric', month: 'short' })} al {fmtDate(r.end, { day: 'numeric', month: 'short' })}</span>
          </div>
        )
        return (
          <div className="gantt-row" key={r.key}>
            {r.href ? <Link to={r.href} style={{ color: 'inherit', minWidth: 0 }}>{label}</Link> : label}
            <div className="gantt-track">
              <div className={`gantt-bar${r.late ? ' late' : ''}`} style={{ left: `${left}%`, width: `${Math.min(width, 100 - left)}%`, ['--c' as string]: r.color ?? 'var(--brand)' }} title={`${r.done} de ${r.total}`}>
                <i style={{ width: `${r.total ? (r.done / r.total) * 100 : 0}%` }} />
              </div>
              {(r.marks ?? []).map((m, i) => (
                <span key={i} className={`gantt-mark ${m.state}`} style={{ left: `${pos(m.date) + 50 / span}%` }} title={m.title} />
              ))}
              {now >= min && now <= max && <span className="gantt-today" style={{ left: `${pos(now)}%` }} />}
            </div>
          </div>
        )
      })}
    </div>
  )
}
