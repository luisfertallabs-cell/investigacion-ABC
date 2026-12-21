import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useAuth } from '../../lib/auth'
import { supabase } from '../../lib/supabase'
import { askAdvisor } from '../../lib/advisor'
import { useDirectory } from '../../lib/directory'
import { initials } from '../../lib/format'
import type { AdvisorMessage } from '../../lib/types'
import { Markdown } from '../Markdown'
import { Icon } from '../Icon'
import CaptureTools, { appendText } from '../capture/CaptureTools'

const PERSONAL = [
  '¿Qué tengo esta semana y qué debo priorizar?',
  'Agrega a mi agenda la clase de hernia inguinal el jueves a las 7:00.',
  'Tengo una idea para un estudio sobre complicaciones en colecistectomía laparoscópica. Ayúdame a plantear la pregunta PICO.',
  'Calcula el tamaño de muestra para detectar una reducción de fuga anastomótica de 12% a 5%.',
]
const TOPIC = [
  'Explícame este tema como para una sesión de 10 minutos.',
  'Hazme 10 tarjetas con lo más preguntado de este tema.',
  '¿Qué cambió en las guías más recientes de este tema?',
  'Pregúntame un caso clínico y corrígeme.',
]
const PROJECT = [
  'Revisa nuestro proyecto y dime los principales riesgos metodológicos.',
  'Propón una división de roles y un orden de autoría para el equipo.',
  '¿Qué análisis estadístico corresponde a nuestras variables?',
  '¿Llegamos a la fecha de envío? Propón un plan ajustado.',
]

interface Props {
  threadId: string | null
  projectId?: string | null
  onThread?: (id: string) => void
  initialDraft?: string
  page?: string
  topicId?: string | null
}

export default function AdvisorChat({ threadId, projectId, onThread, initialDraft, page, topicId }: Props) {
  const { profile } = useAuth()
  const people = useDirectory()
  const [messages, setMessages] = useState<AdvisorMessage[]>([])
  const [draft, setDraft] = useState(initialDraft ?? '')
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const current = useRef<string | null>(threadId)
  const end = useRef<HTMLDivElement>(null)
  const abort = useRef<AbortController | null>(null)

  useEffect(() => {
    // Al crear un hilo nuevo durante el envío no se recarga para no perder el flujo.
    if (threadId && threadId === current.current && messages.length) return
    abort.current?.abort()
    current.current = threadId
    setError('')
    if (!threadId) { setMessages([]); return }
    supabase.from('advisor_messages').select('*').eq('thread_id', threadId).order('created_at')
      .then(({ data }) => setMessages((data as AdvisorMessage[]) ?? []))
  }, [threadId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => abort.current?.abort(), [])
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [messages, status])

  async function send(text: string) {
    const message = text.trim()
    if (!message || busy || !profile) return
    setDraft(''); setError(''); setBusy(true); setStatus('Pensando')
    const now = new Date().toISOString()
    const replyId = `r${Date.now()}`
    setMessages((m) => [
      ...m,
      { id: `u${Date.now()}`, thread_id: current.current ?? '', role: 'user', content: message, author_id: profile.id, created_at: now },
      { id: replyId, thread_id: current.current ?? '', role: 'assistant', content: '', author_id: null, created_at: now },
    ])
    const ctrl = new AbortController()
    abort.current = ctrl
    await askAdvisor({ message, thread_id: current.current, project_id: projectId ?? null, page, topic_id: topicId ?? null }, (e) => {
      if (e.type === 'thread' && e.id !== current.current) { current.current = e.id; onThread?.(e.id) }
      else if (e.type === 'status') setStatus(e.text)
      else if (e.type === 'delta') {
        setStatus('')
        setMessages((m) => m.map((x) => (x.id === replyId ? { ...x, content: x.content + e.text } : x)))
      } else if (e.type === 'error') setError(e.message)
    }, ctrl.signal).catch((err) => { if (err?.name !== 'AbortError') setError('Se interrumpió la respuesta') })
    setMessages((m) => m.filter((x) => x.id !== replyId || x.content))
    setBusy(false); setStatus('')
  }

  function submit(e: FormEvent) { e.preventDefault(); send(draft) }
  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(draft) }
  }

  const name = (id: string | null) => people.find((p) => p.id === id)?.full_name ?? ''
  const suggestions = projectId ? PROJECT : topicId ? TOPIC : PERSONAL

  return (
    <div className="chat">
      <div className="chat-scroll">
        {messages.length === 0 ? (
          <div className="chat-empty">
            <span className="chat-mark"><Icon name="spark" /></span>
            <h2>{projectId ? 'Discute este proyecto con el asesor' : topicId ? 'Estudiemos este tema' : '¿En qué te ayudo?'}</h2>
            <p className="muted small">{projectId ? 'Metodología, estadística, redacción, ética y organización del equipo.' : 'Investigación, estudio, tu agenda y tus pendientes. Puede anotar en tu agenda y crear tarjetas de repaso.'}{projectId ? ' El asesor conoce el plan, las variables y el equipo de este proyecto; los integrantes ven esta conversación.' : ''}</p>
            <div className="suggestions stagger">
              {suggestions.map((s) => <button key={s} type="button" onClick={() => send(s)}>{s}</button>)}
            </div>
          </div>
        ) : (
          <div className="stack" style={{ gap: 18 }}>
            {messages.map((m) => m.role === 'user' ? (
              <div key={m.id} className="bubble user">
                {projectId && m.author_id !== profile?.id && <div className="tiny muted" style={{ marginBottom: 4 }}>{name(m.author_id)}</div>}
                <div style={{ whiteSpace: 'pre-wrap' }}>{m.content}</div>
              </div>
            ) : (
              <div key={m.id} className="bubble bot">
                <span className="avatar bot-avatar"><Icon name="spark" size={16} /></span>
                <div style={{ minWidth: 0, flex: 1 }}>
                  {m.content ? <Markdown text={m.content} /> : <div className="typing"><i /><i /><i /></div>}
                </div>
              </div>
            ))}
            {status && <div className="small muted chat-status">{status}</div>}
          </div>
        )}
        {error && <div className="error" style={{ marginTop: 14 }}>{error}</div>}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={submit}>
        {profile && <span className="avatar" aria-hidden="true">{initials(profile.full_name)}</span>}
        <textarea
          className="textarea"
          rows={1}
          placeholder="Escribe tu pregunta o pega tu borrador. Sin datos identificables de pacientes."
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
          disabled={busy}
        />
        <CaptureTools onText={(t) => setDraft((p) => appendText(p, t))} />
        <button className="btn primary" disabled={busy || !draft.trim()} aria-label="Enviar"><Icon name="send" /></button>
      </form>
    </div>
  )
}
