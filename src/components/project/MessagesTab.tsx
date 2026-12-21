import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useAuth } from '../../lib/auth'
import { supabase } from '../../lib/supabase'
import { useDirectory } from '../../lib/directory'
import { addDays, fmtDate, initials, isoDate, today } from '../../lib/format'
import type { ProjectMessage } from '../../lib/types'
import { Empty, Field, Modal, Skeleton, useToast } from '../ui'
import { Icon } from '../Icon'
import CaptureTools, { appendText } from '../capture/CaptureTools'

function when(ts: string) {
  const d = new Date(ts)
  const sameDay = d.toDateString() === new Date().toDateString()
  return sameDay
    ? d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }).replace('.', '') + ', ' + d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })
}

export default function MessagesTab({ projectId, manage }: { projectId: string; manage: boolean }) {
  const { profile } = useAuth()
  const toast = useToast()
  const people = useDirectory()
  const [messages, setMessages] = useState<ProjectMessage[] | null>(null)
  const [draft, setDraft] = useState('')
  const [team, setTeam] = useState<string[]>([])
  const [taskFrom, setTaskFrom] = useState<{ title: string; assignee: string; due: string } | null>(null)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    supabase.from('project_members').select('user_id').eq('project_id', projectId).eq('status', 'aceptado')
      .then(({ data }) => setTeam(((data ?? []) as { user_id: string }[]).map((x) => x.user_id)))
  }, [projectId])

  useEffect(() => {
    supabase.from('project_messages').select('*').eq('project_id', projectId).order('created_at').limit(500)
      .then(({ data }) => setMessages((data as ProjectMessage[]) ?? []))
    const channel = supabase.channel(`mensajes-${projectId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'project_messages', filter: `project_id=eq.${projectId}` }, (p) => {
        const m = p.new as ProjectMessage
        setMessages((all) => (all?.some((x) => x.id === m.id) ? all : [...(all ?? []), m]))
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'project_messages' }, (p) => {
        const id = (p.old as { id?: string }).id
        setMessages((all) => all?.filter((x) => x.id !== id) ?? null)
      })
      .subscribe()
    return () => { supabase.removeChannel(channel) }
  }, [projectId])

  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [messages?.length])

  async function send(e?: FormEvent) {
    e?.preventDefault()
    const body = draft.trim()
    if (!body) return
    setDraft('')
    const { data, error } = await supabase.from('project_messages').insert({ project_id: projectId, body }).select().single()
    if (error) { setDraft(body); return toast('No se pudo enviar') }
    setMessages((all) => (all?.some((x) => x.id === data.id) ? all : [...(all ?? []), data as ProjectMessage]))
  }

  async function remove(m: ProjectMessage) {
    if (!confirm('¿Eliminar mensaje? Se puede restaurar en Eliminados durante 30 días.')) return
    await supabase.from('project_messages').delete().eq('id', m.id)
    setMessages((all) => all?.filter((x) => x.id !== m.id) ?? null)
  }

  /** Anota un pendiente en el plan desde el chat y deja constancia en la conversación. */
  async function saveTask(e: FormEvent) {
    e.preventDefault()
    if (!taskFrom?.title.trim()) return
    const title = taskFrom.title.trim().slice(0, 200)
    const { error } = await supabase.from('project_tasks').insert({
      project_id: projectId, title, due_date: taskFrom.due, assignee_id: taskFrom.assignee || null, start_date: isoDate(today()),
    })
    if (error) return toast(error.message)
    const who = taskFrom.assignee ? `, para ${name(taskFrom.assignee)}` : ''
    await supabase.from('project_messages').insert({ project_id: projectId, body: `Anoté un pendiente: ${title}${who}, vence ${fmtDate(taskFrom.due, { day: 'numeric', month: 'short' })}` })
    setTaskFrom(null)
    if (draft.trim() === title) setDraft('')
    toast('Pendiente agregado al plan')
  }

  const openTask = (title: string) => setTaskFrom({ title: title.slice(0, 200), assignee: '', due: isoDate(addDays(today(), 7)) })

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() }
  }

  if (!messages) return <Skeleton h={60} n={3} />
  const name = (id: string | null) => people.find((p) => p.id === id)?.full_name ?? 'Integrante'

  return (
    <div className="chat">
      <div className="chat-scroll">
        {!messages.length ? <Empty icon="chat">Usa este espacio para acordar avances, dudas y entregas con los coautores</Empty> : (
          <div className="stack" style={{ gap: 14 }}>
            {messages.map((m) => {
              const mine = m.user_id === profile?.id
              return (
                <div key={m.id} className={`msg${mine ? ' mine' : ''}`}>
                  {!mine && <span className="avatar">{initials(name(m.user_id))}</span>}
                  <div className="msg-body">
                    <div className="tiny muted">{mine ? 'Tú' : name(m.user_id)}, {when(m.created_at)}</div>
                    <div className="msg-text">{m.body}</div>
                  </div>
                  {!m.body.startsWith('Anoté un pendiente:') && (
                    <button className="icon-btn msg-task" onClick={() => openTask(m.body)} aria-label="Anotar como pendiente" title="Anotar como pendiente"><Icon name="tasks" size={14} /></button>
                  )}
                  {(mine || manage) && <button className="icon-btn msg-del" onClick={() => remove(m)} aria-label="Eliminar"><Icon name="x" size={14} /></button>}
                </div>
              )
            })}
          </div>
        )}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={send}>
        <textarea className="textarea" rows={1} placeholder="Mensaje para el equipo" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} />
        <CaptureTools onText={(t) => setDraft((p) => appendText(p, t))} />
        <button type="button" className="btn ghost" onClick={() => openTask(draft.trim())} title="Anotar como pendiente del proyecto"><Icon name="tasks" />Pendiente</button>
        <button className="btn primary" disabled={!draft.trim()} aria-label="Enviar"><Icon name="send" /></button>
      </form>
      {taskFrom && (
        <Modal title="Anotar pendiente" onClose={() => setTaskFrom(null)} footer={<>
          <button className="btn ghost" onClick={() => setTaskFrom(null)}>Cancelar</button>
          <button className="btn primary" form="chat-task" disabled={!taskFrom.title.trim()}>Agregar al plan</button>
        </>}>
          <form id="chat-task" className="form-grid" onSubmit={saveTask}>
            <Field label="Pendiente" required full><input className="input" autoFocus value={taskFrom.title} onChange={(e) => setTaskFrom({ ...taskFrom, title: e.target.value })} placeholder="Revisar criterios de inclusión" /></Field>
            <Field label="Para">
              <select className="select" value={taskFrom.assignee} onChange={(e) => setTaskFrom({ ...taskFrom, assignee: e.target.value })}>
                <option value="">Sin asignar</option>
                {team.map((u) => <option key={u} value={u}>{u === profile?.id ? 'Yo' : name(u)}</option>)}
              </select>
            </Field>
            <Field label="Fecha límite"><input className="input" type="date" value={taskFrom.due} onChange={(e) => setTaskFrom({ ...taskFrom, due: e.target.value })} required /></Field>
          </form>
          <p className="small muted" style={{ marginTop: 10 }}>Aparece en el plan del proyecto, en Tareas y en la agenda de quien lo tenga asignado; el equipo recibe el aviso.</p>
        </Modal>
      )}
    </div>
  )
}
