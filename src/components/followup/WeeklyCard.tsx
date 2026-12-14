import { useEffect, useState } from 'react'
import { taskList, waLink, weeklyMessage, type Person } from '../../lib/followup'
import { recordNudge } from '../../lib/followupData'
import { initials } from '../../lib/format'
import type { Task } from '../../lib/types'
import { Segmented, useToast } from '../ui'
import { Icon } from '../Icon'
import { copyText } from './FollowCard'

export interface WeekGroup { projectId: string; project: string; tasks: Task[] }

export default function WeeklyCard({ person, groups, isMe }: { person: Person; groups: WeekGroup[]; isMe: boolean }) {
  const toast = useToast()
  const [formal, setFormal] = useState(person.formal)
  const [text, setText] = useState('')
  const [sent, setSent] = useState(false)
  useEffect(() => { setText(weeklyMessage(person.name, formal, groups)) }, [formal, person, groups])

  async function markSent() {
    const results = await Promise.all(groups.map((g) => recordNudge(g.projectId, person, 'semanal')))
    if (results.some((r) => r.error)) return toast('No se pudo registrar')
    setSent(true); toast('Registrado')
  }

  return (
    <div className="card follow">
      <div className="row" style={{ gap: 10 }}>
        <span className="avatar">{initials(person.name)}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <strong>{isMe ? 'Tú' : person.name}</strong>
          <div className="small muted">{(() => { const n = groups.reduce((a, g) => a + g.tasks.length, 0); return `${n} ${n === 1 ? 'pendiente' : 'pendientes'} esta semana` })()}</div>
        </div>
      </div>
      <ul className="follow-tasks">
        {groups.map((g) => <li key={g.projectId}><span><b>{g.project}</b>: {taskList(g.tasks)}</span></li>)}
      </ul>
      {!isMe && (
        <div className="follow-msg">
          <textarea className="textarea" rows={5} value={text} onChange={(e) => setText(e.target.value)} aria-label="Mensaje semanal" />
          <div className="row wrap" style={{ gap: 8, marginTop: 10 }}>
            <Segmented value={formal ? 'u' : 't'} options={[{ value: 't', label: 'Tú' }, { value: 'u', label: 'Usted' }]} onChange={(v) => setFormal(v === 'u')} />
            <span className="spacer" />
            <button className="btn ghost sm" onClick={async () => toast((await copyText(text)) ? 'Mensaje copiado' : 'No se pudo copiar')}><Icon name="copy" />Copiar</button>
            <a className="btn wa sm" href={waLink(person.phone, text)} target="_blank" rel="noreferrer"><Icon name="chat" />WhatsApp</a>
            <button className={`btn sm ${sent ? 'ghost' : 'primary'}`} onClick={markSent} disabled={sent}><Icon name="check" />{sent ? 'Escrito' : 'Ya le escribí'}</button>
          </div>
        </div>
      )}
    </div>
  )
}
