import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useDirectory } from '../lib/directory'
import { usePresence } from '../lib/presence'
import { initials } from '../lib/format'
import type { DirectMessage } from '../lib/types'
import { Empty, Modal, Skeleton, useToast } from '../components/ui'
import { Icon } from '../components/Icon'
import CaptureTools, { appendText } from '../components/capture/CaptureTools'

function when(ts: string) {
  const d = new Date(ts)
  return d.toDateString() === new Date().toDateString()
    ? d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleDateString('es-MX', { day: 'numeric', month: 'short' }).replace('.', '')
}

/** Mensajes directos entre compañeros, en tiempo real. */
export default function Messages() {
  const { profile } = useAuth()
  const toast = useToast()
  const people = useDirectory()
  const { statusOf, refreshUnread, lastSeen, online } = usePresence()
  const [params, setParams] = useSearchParams()
  const con = params.get('con')
  const [all, setAll] = useState<DirectMessage[] | null>(null)
  const [draft, setDraft] = useState('')
  const [picking, setPicking] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  const uid = profile?.id

  useEffect(() => {
    if (!uid) return
    supabase.from('direct_messages').select('*').order('created_at', { ascending: false }).limit(1000)
      .then(({ data }) => setAll(((data as DirectMessage[]) ?? []).reverse()))
    const ch = supabase.channel(`dm-hilo-${uid}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'direct_messages', filter: `recipient_id=eq.${uid}` }, (p) => {
        const m = p.new as DirectMessage
        setAll((a) => (a?.some((x) => x.id === m.id) ? a : [...(a ?? []), m]))
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'direct_messages', filter: `sender_id=eq.${uid}` }, (p) => {
        const m = p.new as DirectMessage
        setAll((a) => a?.map((x) => (x.id === m.id ? m : x)) ?? null)
      })
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [uid])

  const threads = useMemo(() => {
    const m = new Map<string, { last: DirectMessage; unread: number }>()
    for (const d of all ?? []) {
      const other = d.sender_id === uid ? d.recipient_id : d.sender_id
      const t = m.get(other) ?? { last: d, unread: 0 }
      t.last = d
      if (d.recipient_id === uid && !d.read_at) t.unread += 1
      m.set(other, t)
    }
    return [...m.entries()].sort(([, a], [, b]) => b.last.created_at.localeCompare(a.last.created_at))
  }, [all, uid])

  const thread = (all ?? []).filter((d) => con && (d.sender_id === con || d.recipient_id === con))

  useEffect(() => {
    if (!con || !uid) return
    const unread = thread.filter((d) => d.recipient_id === uid && !d.read_at).map((d) => d.id)
    if (!unread.length) return
    const now = new Date().toISOString()
    supabase.from('direct_messages').update({ read_at: now }).in('id', unread).then(() => {
      setAll((a) => a?.map((x) => (unread.includes(x.id) ? { ...x, read_at: now } : x)) ?? null)
      refreshUnread()
    })
  }, [con, thread.length]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [con, thread.length])

  const name = (id: string) => people.find((p) => p.id === id)?.full_name ?? 'Compañero'

  const send = async (e?: FormEvent) => {
    e?.preventDefault()
    const body = draft.trim()
    if (!body || !con) return
    setDraft('')
    const { data, error } = await supabase.from('direct_messages').insert({ recipient_id: con, body }).select().single()
    if (error) { setDraft(body); toast('No se pudo enviar. Solo puedes escribir a compañeros de proyecto, grupo o programa.'); return }
    setAll((a) => [...(a ?? []), data as DirectMessage])
  }
  const remove = async (m: DirectMessage) => {
    if (!confirm('¿Eliminar el mensaje? Se puede restaurar en Eliminados durante 30 días.')) return
    const { error } = await supabase.from('direct_messages').delete().eq('id', m.id)
    if (error) { toast(error.message); return }
    setAll((a) => a?.filter((x) => x.id !== m.id) ?? null)
  }
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }

  const contacts = people.filter((p) => p.id !== uid && (lastSeen.has(p.id) || online.has(p.id)))

  return (
    <>
      <div className="page-head">
        <div><div className="eyebrow">Comunidad</div><h1>Mensajes</h1></div>
        <button className="btn ghost" onClick={() => setPicking(true)}><Icon name="plus" />Nuevo</button>
      </div>
      <div className={`dm${con ? ' open' : ''}`}>
        <aside className="dm-list">
          {!all ? <Skeleton n={4} h={52} /> : !threads.length && !con ? <p className="small muted" style={{ padding: 16 }}>Sin conversaciones.</p> : (
            <>
              {con && !threads.some(([id]) => id === con) && <ThreadRow id={con} active name={name(con)} status={statusOf(con)} preview="Nueva conversación" onClick={() => {}} />}
              {threads.map(([id, t]) => (
                <ThreadRow key={id} id={id} active={id === con} name={name(id)} status={statusOf(id)} unread={t.unread}
                  preview={`${t.last.sender_id === uid ? 'Tú: ' : ''}${t.last.body}`} time={when(t.last.created_at)} onClick={() => setParams({ con: id })} />
              ))}
            </>
          )}
        </aside>
        <section className="dm-thread">
          {!con ? <Empty icon="message">Elige una conversación o empieza una nueva</Empty> : (
            <div className="chat">
              <div className="dm-head">
                <button className="icon-btn dm-back" aria-label="Volver" onClick={() => setParams({})}><Icon name="back" /></button>
                <span className={`avatar presence${statusOf(con).online ? ' on' : ''}`}>{initials(name(con))}</span>
                <div><div className="strong">{name(con)}</div><div className="tiny muted">{statusOf(con).label}</div></div>
              </div>
              <div className="chat-scroll">
                <div className="stack" style={{ gap: 10 }}>
                  {thread.map((m) => {
                    const mine = m.sender_id === uid
                    return (
                      <div key={m.id} className={`msg${mine ? ' mine' : ''}`}>
                        <div className="msg-body">
                          <div className="msg-text">{m.body}</div>
                          <div className="tiny muted">{when(m.created_at)}{mine && m.read_at ? ', leído' : ''}</div>
                        </div>
                        {mine && <button className="icon-btn msg-del" onClick={() => remove(m)} aria-label="Eliminar mensaje" title="Eliminar mensaje"><Icon name="x" size={14} /></button>}
                      </div>
                    )
                  })}
                </div>
                <div ref={end} />
              </div>
              <form className="composer" onSubmit={send}>
                <textarea className="textarea" rows={1} placeholder="Escribe un mensaje" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} />
                <CaptureTools onText={(t) => setDraft((p) => appendText(p, t))} />
                <button className="btn primary" disabled={!draft.trim()} aria-label="Enviar"><Icon name="send" /></button>
              </form>
            </div>
          )}
        </section>
      </div>
      {picking && (
        <Modal title="Nuevo mensaje" onClose={() => setPicking(false)}>
          {!contacts.length ? <p className="small muted">Aún no tienes compañeros de proyecto, grupo o programa. Únete a uno en <Link to="/comunidad">Comunidad</Link>.</p> : (
            <div className="list">
              {contacts.map((p) => (
                <button key={p.id} className="list-row" onClick={() => { setParams({ con: p.id }); setPicking(false) }}>
                  <span className="row" style={{ gap: 10 }}><span className={`avatar presence${statusOf(p.id).online ? ' on' : ''}`}>{initials(p.full_name)}</span>{p.full_name}</span>
                  <span className="tiny muted">{statusOf(p.id).label}</span>
                </button>
              ))}
            </div>
          )}
        </Modal>
      )}
    </>
  )
}

function ThreadRow({ name, status, preview, time, unread, active, onClick }: { id: string; name: string; status: { online: boolean; label: string }; preview: string; time?: string; unread?: number; active?: boolean; onClick: () => void }) {
  return (
    <button className={`dm-row${active ? ' on' : ''}`} onClick={onClick}>
      <span className={`avatar presence${status.online ? ' on' : ''}`}>{initials(name)}</span>
      <span className="dm-row-text">
        <span className="row" style={{ justifyContent: 'space-between' }}><span className="strong clamp">{name}</span><span className="tiny muted">{time}</span></span>
        <span className="tiny muted clamp">{preview}</span>
      </span>
      {!!unread && <span className="count">{unread}</span>}
    </button>
  )
}
