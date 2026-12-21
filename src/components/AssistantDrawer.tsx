import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAssistant } from '../lib/assistant'
import AdvisorChat from './advisor/AdvisorChat'
import { Icon } from './Icon'

const PAGES: [RegExp, string][] = [
  [/^\/$/, 'Inicio, resumen semanal'],
  [/^\/agenda/, 'Agenda'],
  [/^\/estudio\/repaso/, 'Estudio, repaso de tarjetas'],
  [/^\/estudio\/evaluacion/, 'Estudio, evaluación'],
  [/^\/estudio\/fuentes/, 'Estudio, fuentes'],
  [/^\/estudio/, 'Estudio'],
  [/^\/proyectos\/[^/]+/, 'Detalle de un proyecto'],
  [/^\/proyectos/, 'Proyectos'],
  [/^\/seguimiento/, 'Seguimiento de proyectos'],
  [/^\/referencias/, 'Gestor de referencias'],
  [/^\/documentos/, 'Documentos'],
  [/^\/congresos/, 'Congresos'],
  [/^\/comunidad/, 'Comunidad'],
  [/^\/mensajes/, 'Mensajes'],
  [/^\/tareas/, 'Tareas'],
]
const KEY = 'asistente-hilo'

/** Botón y panel lateral para preguntarle al asistente desde cualquier pantalla. */
export default function AssistantDrawer() {
  const { open, draft, topicId, topicTitle, show, hide } = useAssistant()
  const location = useLocation()
  const [thread, setThread] = useState<string | null>(() => localStorage.getItem(KEY))
  const [n, setN] = useState(0)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && hide()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, hide])

  // La pantalla Conversaciones ya es el asistente; Pacientes nunca se envía (privacidad).
  // En el examen tampoco: el asistente no debe estar a la mano mientras se responde.
  const hidden = /^\/(asesor|pacientes|mensajes|examen)/.test(location.pathname)
  const page = PAGES.find(([r]) => r.test(location.pathname))?.[1] ?? 'Plataforma'

  if (hidden) return null
  return (
    <>
      {!open && <button className="ask-fab" onClick={() => show()} aria-label="Preguntar al asistente"><Icon name="ask" /><span>Preguntar</span></button>}
      {open && (
        <>
          <div className="drawer-back" onClick={hide} />
          <aside className="drawer" role="dialog" aria-label="Asistente">
            <div className="drawer-head">
              <Icon name="ask" />
              <span className="strong">Asistente</span>
              <button className="btn quiet sm" onClick={() => { localStorage.removeItem(KEY); setThread(null); setN((x) => x + 1) }}>Nueva</button>
              <Link className="btn quiet sm" to={thread ? `/asesor?hilo=${thread}` : '/asesor'} onClick={hide}>Historial</Link>
              <button className="icon-btn" aria-label="Cerrar" onClick={hide}><Icon name="x" /></button>
            </div>
            <div className="drawer-ctx">{topicId ? `Tema abierto: ${topicTitle}` : `Contexto: ${page}`}</div>
            <div className="drawer-body">
              <AdvisorChat key={`${n}-${draft}`} threadId={thread} initialDraft={draft} page={page} topicId={topicId}
                onThread={(id) => { localStorage.setItem(KEY, id); setThread(id) }} />
            </div>
          </aside>
        </>
      )}
    </>
  )
}
