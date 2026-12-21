import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { routeFor, stageIndex, stageLabel } from '../../lib/stages'
import type { Project, Submission } from '../../lib/types'
import { useToast } from '../ui'

interface Seen { stage: number; subs: string[] }
const GOOD = ['Aceptado', 'Publicado', 'Presentado']
const key = (id: string) => `sara:celebrated:${id}`
const verb = (s: Submission) => (s.status === 'Publicado' ? 'está publicado en' : s.status === 'Presentado' ? 'se presentó en' : 'fue aceptado en')

/** Felicitación al equipo cuando el proyecto avanza de etapa o un envío se acepta. La primera visita solo recuerda el estado. */
export default function Celebration({ project, rev }: { project: Project; rev: number }) {
  const toast = useToast()
  const [msg, setMsg] = useState<{ title: string; text: string } | null>(null)
  const [seen, setSeen] = useState<Seen | null>(null)
  const [sent, setSent] = useState(false)

  useEffect(() => {
    let off = false
    supabase.from('submissions').select('id, status, venue, kind').eq('project_id', project.id).then(({ data }) => {
      if (off) return
      const good = ((data as Submission[] | null) ?? []).filter((s) => GOOD.includes(s.status))
      const now: Seen = { stage: stageIndex(project), subs: good.map((s) => `${s.id}:${s.status}`) }
      const raw = localStorage.getItem(key(project.id))
      const prev: Seen | null = raw ? JSON.parse(raw) : null
      setSeen(now)
      if (!prev) { localStorage.setItem(key(project.id), JSON.stringify(now)); return }
      const fresh = good.find((s) => !prev.subs.includes(`${s.id}:${s.status}`))
      if (fresh) setMsg({ title: `Felicidades: «${project.title}» ${verb(fresh)} ${fresh.venue}`, text: 'Es trabajo de todo el equipo. Ya aparece en el portafolio de cada autor.' })
      else if (now.stage > prev.stage) {
        const route = routeFor(project)
        setMsg({ title: `El proyecto llegó a ${stageLabel(route[now.stage]?.key)}`, text: 'Un paso más. Vale la pena reconocerlo con el equipo.' })
      } else if (now.stage !== prev.stage || now.subs.length !== prev.subs.length) localStorage.setItem(key(project.id), JSON.stringify(now))
    })
    return () => { off = true }
  }, [project.id, project.phase, rev]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!msg || !seen) return null
  const close = () => { localStorage.setItem(key(project.id), JSON.stringify(seen)); setMsg(null); setSent(false) }
  const congratulate = async () => {
    const { error } = await supabase.from('project_messages').insert({ project_id: project.id, body: `Felicidades, equipo. ${msg.title.replace(/^Felicidades: /, '')}. Gracias por el trabajo de todos.` })
    if (error) { toast(error.message); return }
    setSent(true)
    toast('Felicitación enviada al equipo')
  }
  return (
    <div className="celebrate card" role="status">
      <div>
        <div className="eyebrow">Logro del equipo</div>
        <div className="strong">{msg.title}</div>
        <p className="small muted">{msg.text}</p>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        {sent ? <Link className="btn ghost sm" to="?tab=mensajes" onClick={close}>Ver mensajes</Link>
          : <button className="btn primary sm" onClick={congratulate}>Felicitar al equipo</button>}
        <button className="btn ghost sm" onClick={close}>Cerrar</button>
      </div>
    </div>
  )
}
