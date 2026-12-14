import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { TONES, message, waLink, type FollowItem } from '../../lib/followup'
import { recordNudge } from '../../lib/followupData'
import { fmtDate, initials, relative, daysUntil } from '../../lib/format'
import type { Nudge } from '../../lib/types'
import { Segmented, useToast } from '../ui'
import { Icon } from '../Icon'

export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); return true } catch { return false }
}

export default function FollowCard({ item, showProject = true, onSent }: { item: FollowItem; showProject?: boolean; onSent?: (n: Nudge) => void }) {
  const toast = useToast()
  const [formal, setFormal] = useState(item.person?.formal ?? false)
  const [text, setText] = useState('')
  const [sent, setSent] = useState(item.sent)
  const tone = TONES[item.tone]
  const isCongress = item.project.id.startsWith('c:')

  useEffect(() => {
    if (item.person) setText(message(item.tone, item.person.name, formal, item.ctx))
  }, [formal, item])

  async function markSent() {
    if (!item.person) return
    const { nudge, error } = await recordNudge(item.project.id, item.person, item.tone)
    if (error) return toast('No se pudo registrar')
    setSent(true)
    toast('Registrado')
    if (nudge) onSent?.(nudge)
  }

  async function copy() {
    if (await copyText(text)) toast('Mensaje copiado')
    else toast('No se pudo copiar')
  }

  return (
    <div className={`card follow${sent ? ' sent' : ''}`}>
      <div className="row wrap" style={{ gap: 10, alignItems: 'flex-start' }}>
        {item.person ? <span className="avatar">{initials(item.person.name)}</span> : <span className="avatar self"><Icon name={isCongress ? 'calendar' : 'check'} /></span>}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="row wrap" style={{ gap: 6 }}>
            <span className={`chip ${tone.chip}`}>{tone.label}</span>
            {(item.person || isCongress) && <strong>{item.person ? item.person.name : item.project.title}</strong>}
          </div>
          {showProject && !isCongress && (
            <Link to={`/proyectos/${item.project.id}?tab=seguimiento`} className="small clamp" style={{ display: 'block', marginTop: 4 }}>{item.project.title}</Link>
          )}
          <p className="small" style={{ marginTop: 6, color: 'var(--ink-2)' }}>{item.why}</p>
          {item.tasks.length > 0 && (
            <ul className="follow-tasks">
              {item.tasks.slice(0, 4).map((t) => (
                <li key={t.id}><span>{t.title}</span><span className="muted">{fmtDate(t.due_date)}</span></li>
              ))}
              {item.tasks.length > 4 && <li className="muted">{item.tasks.length - 4} más</li>}
            </ul>
          )}
        </div>
      </div>

      {item.person && (
        <div className="follow-msg">
          <textarea className="textarea" rows={4} value={text} onChange={(e) => setText(e.target.value)} aria-label="Mensaje" />
          <div className="row wrap" style={{ gap: 8, marginTop: 10 }}>
            <Segmented value={formal ? 'u' : 't'} options={[{ value: 't', label: 'Tú' }, { value: 'u', label: 'Usted' }]} onChange={(v) => setFormal(v === 'u')} />
            <span className="spacer" />
            <button className="btn ghost sm" onClick={copy}><Icon name="copy" />Copiar</button>
            <a className="btn wa sm" href={waLink(item.person.phone, text)} target="_blank" rel="noreferrer" title={item.person.phone ? 'Abrir WhatsApp' : 'Sin celular registrado: elige el contacto en WhatsApp'}>
              <Icon name="chat" />WhatsApp
            </a>
            <button className={`btn sm ${sent ? 'ghost' : 'primary'}`} onClick={markSent} disabled={sent}>
              <Icon name="check" />{sent ? 'Escrito' : 'Ya le escribí'}
            </button>
          </div>
          {item.sentAt && <div className="tiny muted" style={{ marginTop: 8 }}>Último mensaje registrado: {relative(daysUntil(item.sentAt.slice(0, 10))).toLowerCase()}</div>}
          {!item.person.phone && <div className="tiny muted" style={{ marginTop: 4 }}>Sin celular registrado; WhatsApp te pedirá elegir el contacto.</div>}
        </div>
      )}
    </div>
  )
}
