import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useDirectory } from '../../lib/directory'
import { daysUntil } from '../../lib/format'
import { lastSeenLabel } from '../../lib/presence'
import type { Member, Task } from '../../lib/types'

interface Move { at: string; text: string; kind: 'hecho' | 'nuevo' | 'equipo' }

/** Avance del proyecto y últimos movimientos del equipo; se recarga en vivo (rev). */
export default function ProjectPulse({ projectId, rev }: { projectId: string; rev: number }) {
  const people = useDirectory()
  const [tasks, setTasks] = useState<Task[] | null>(null)
  const [members, setMembers] = useState<Member[]>([])

  useEffect(() => {
    Promise.all([
      supabase.from('project_tasks').select('id,title,due_date,done_at,done_by,created_at,created_by,assignee_id').eq('project_id', projectId),
      supabase.from('project_members').select('*').eq('project_id', projectId),
    ]).then(([{ data: t }, { data: m }]) => { setTasks((t as Task[]) ?? []); setMembers((m as Member[]) ?? []) })
  }, [projectId, rev])

  if (!tasks) return null
  const name = (id: string | null | undefined) => people.find((p) => p.id === id)?.full_name.split(' ').slice(0, 2).join(' ') ?? 'Alguien'
  const total = tasks.length
  const done = tasks.filter((t) => t.done_at).length
  const late = tasks.filter((t) => !t.done_at && (daysUntil(t.due_date) ?? 0) < 0).length
  const week = tasks.filter((t) => !t.done_at && (daysUntil(t.due_date) ?? 99) >= 0 && (daysUntil(t.due_date) ?? 99) <= 7).length
  const pct = total ? Math.round((done / total) * 100) : 0

  const moves: Move[] = [
    ...tasks.filter((t) => t.done_at).map((t) => ({ at: t.done_at!, kind: 'hecho' as const, text: `${name(t.done_by)} completó ${t.title}` })),
    ...tasks.filter((t) => t.created_at && t.created_by).map((t) => ({ at: t.created_at!, kind: 'nuevo' as const, text: `${name(t.created_by)} agregó ${t.title}` })),
    ...members.filter((m) => m.status === 'aceptado' && m.responded_at).map((m) => ({ at: m.responded_at!, kind: 'equipo' as const, text: `${name(m.user_id)} se unió al equipo` })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 5)

  return (
    <div className="card flat pulse-card">
      <div className="row" style={{ marginBottom: 10 }}>
        <span className="tiny muted">Avance</span>
        <span className="live-dot" title="Se actualiza en tiempo real">En vivo</span>
        <span className="spacer" />
        <span className="small strong">{pct}%</span>
      </div>
      <div className="progress"><i style={{ width: `${pct}%` }} /></div>
      <div className="row wrap small" style={{ gap: 14, marginTop: 10 }}>
        <span>{done} de {total} hechas</span>
        {late > 0 && <span style={{ color: 'var(--late)' }}>{late} vencidas</span>}
        {week > 0 && <span style={{ color: 'var(--soon)' }}>{week} esta semana</span>}
      </div>
      {moves.length > 0 && (
        <div className="moves">
          {moves.map((m, i) => (
            <div key={i} className={`move ${m.kind}`}>
              <span className="clamp small">{m.text}</span>
              <span className="tiny muted">{lastSeenLabel(m.at).replace('Activo ', '')}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
