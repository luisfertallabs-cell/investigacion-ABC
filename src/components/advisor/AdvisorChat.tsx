import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { useAuth } from '../../lib/auth'
import { supabase } from '../../lib/supabase'
import { askAdvisor, type AdvisorMode } from '../../lib/advisor'
import { REPORTING, reportingFor, stageContext, type Reporting } from '../../lib/stages'
import type { ProjectPhase } from '../../lib/types'
import { Field, Modal } from '../ui'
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
// Atajos de la asesora en un proyecto: cada uno abre la discusión en su etapa.
const PROJECT: { label: string; text: string; stage: ProjectPhase; mode?: AdvisorMode }[] = [
  { label: 'Pregunta PICO y factibilidad en el ABC', stage: 'pregunta', text: 'Ayúdanos a llevar nuestra idea a una pregunta PICO y a revisar si es factible en el ABC con nuestro tiempo y casos.' },
  { label: 'Tipo de estudio y diseño', stage: 'diseno', text: '¿Qué tipo de estudio y diseño nos conviene y por qué frente a las alternativas?' },
  { label: 'Buscar literatura en PubMed', stage: 'literatura', mode: 'literatura', text: 'Busca en PubMed la literatura clave para nuestra pregunta y dinos qué aporta cada artículo.' },
  { label: 'Qué estadística usar', stage: 'analisis', text: '¿Qué análisis estadístico corresponde a nuestras variables, desenlace y muestra?' },
  { label: 'Revistas y congresos', stage: 'envio', text: 'Sugiérenos revistas y congresos realistas para este trabajo y la fecha que traemos.' },
]
const SECTIONS = ['Título y resumen', 'Introducción', 'Métodos', 'Presentación del caso', 'Resultados', 'Discusión', 'Texto completo']

interface Props {
  threadId: string | null
  projectId?: string | null
  onThread?: (id: string) => void
  initialDraft?: string
  page?: string
  topicId?: string | null
  /** Etapa y modo de la discusión (proyectos). */
  stage?: ProjectPhase | null
  mode?: AdvisorMode | null
  studyType?: string | null
  /** Mensaje que se envía solo al abrir (por ejemplo desde "Me atoré"). */
  autoSend?: string
  onAutoSent?: () => void
}

export default function AdvisorChat({ threadId, projectId, onThread, initialDraft, page, topicId, stage, mode, studyType, autoSend, onAutoSent }: Props) {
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
  const autoDone = useRef(false)
  const [review, setReview] = useState<{ section: string; guide: Reporting; text: string } | null>(null)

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
  useEffect(() => {
    if (!autoSend || autoDone.current || threadId || !profile) return
    // Se difiere para que el efecto que limpia la conversación al montar no borre el mensaje recién enviado.
    const t = setTimeout(() => { autoDone.current = true; send(autoSend); onAutoSent?.() }, 0)
    return () => clearTimeout(t)
  }, [autoSend, profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [messages, status])

  async function send(text: string, extra?: { stage?: ProjectPhase; mode?: AdvisorMode }) {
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
    const st = extra?.stage ?? stage ?? null
    const md = extra?.mode ?? mode ?? null
    await askAdvisor({
      message, thread_id: current.current, project_id: projectId ?? null, page, topic_id: topicId ?? null,
      stage: projectId ? st : null, mode: projectId ? md : null,
      stage_context: projectId && st ? stageContext({ study_type: studyType ?? null }, st) : null,
    }, (e) => {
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
  const suggestions = topicId ? TOPIC : PERSONAL
  function sendReview() {
    if (!review?.text.trim()) return
    const msg = `Revisa mi borrador de la sección ${review.section} contra ${review.guide}. No lo reescribas: dime qué cumple, qué falta o está incompleto y las 3 correcciones más importantes.\n\nBorrador:\n${review.text.trim()}`
    setReview(null)
    send(msg, { stage: 'redaccion', mode: 'revision' })
  }

  return (
    <div className="chat">
      <div className="chat-scroll">
        {messages.length === 0 ? (
          <div className="chat-empty">
            <span className="chat-mark"><Icon name="spark" /></span>
            <h2>{projectId ? 'Tu asesora de investigación' : topicId ? 'Estudiemos este tema' : '¿En qué te ayudo?'}</h2>
            <p className="muted small">{projectId ? 'Te guía para que tú escribas y decidas: pregunta, diseño, literatura real de PubMed, estadística, revisión de borradores y a dónde enviarlo. Conoce la etapa, el plan y el equipo; los integrantes ven esta conversación.' : 'Investigación, estudio, tu agenda y tus pendientes. Puede anotar en tu agenda y crear tarjetas de repaso.'}</p>
            {projectId ? (
              <div className="suggestions stagger">
                {PROJECT.map((s) => <button key={s.label} type="button" onClick={() => send(s.text, { stage: s.stage, mode: s.mode })}><span className="strong">{s.label}</span></button>)}
                <button type="button" onClick={() => setReview({ section: 'Introducción', guide: reportingFor(studyType), text: '' })}><span className="strong">Revisar mi borrador</span></button>
              </div>
            ) : (
              <div className="suggestions stagger">
                {suggestions.map((s) => <button key={s} type="button" onClick={() => send(s)}>{s}</button>)}
              </div>
            )}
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
        {projectId && messages.length > 0 && <button type="button" className="icon-btn" title="Revisar mi borrador" aria-label="Revisar mi borrador" disabled={busy} onClick={() => setReview({ section: 'Introducción', guide: reportingFor(studyType), text: '' })}><Icon name="pen" /></button>}
        <button className="btn primary" disabled={busy || !draft.trim()} aria-label="Enviar"><Icon name="send" /></button>
      </form>
      {review && (
        <Modal title="Revisar mi borrador" onClose={() => setReview(null)} footer={<>
          <button className="btn ghost" onClick={() => setReview(null)}>Cancelar</button>
          <button className="btn primary" disabled={!review.text.trim()} onClick={sendReview}>Pedir revisión</button>
        </>}>
          <p className="small muted" style={{ marginBottom: 14 }}>La asesora lo compara con la guía de reporte y te dice qué cumple, qué falta y qué corregir primero. No lo reescribe: lo mejoras tú.</p>
          <div className="grid two" style={{ gap: 12 }}>
            <Field label="Sección">
              <select className="select" value={review.section} onChange={(e) => setReview({ ...review, section: e.target.value })}>
                {SECTIONS.map((x) => <option key={x}>{x}</option>)}
              </select>
            </Field>
            <Field label="Guía de reporte">
              <select className="select" value={review.guide} onChange={(e) => setReview({ ...review, guide: e.target.value as Reporting })}>
                {REPORTING.map((x) => <option key={x}>{x}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Tu borrador" hint="Pega el texto de la sección, sin nombres ni expedientes de pacientes.">
            <textarea className="textarea" rows={10} maxLength={10000} value={review.text} onChange={(e) => setReview({ ...review, text: e.target.value })} />
          </Field>
        </Modal>
      )}
    </div>
  )
}
