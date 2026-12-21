import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { fmtShort } from '../lib/format'
import type { AdvisorThread } from '../lib/types'
import AdvisorChat from '../components/advisor/AdvisorChat'
import ResearchTools from '../components/advisor/ResearchTools'
import { Icon } from '../components/Icon'
import Rename from '../components/Rename'

type View = 'asesor' | 'herramientas'

export default function Advisor() {
  const { profile } = useAuth()
  const [params, setParams] = useSearchParams()
  const view = (params.get('v') as View) || 'asesor'
  const [threads, setThreads] = useState<AdvisorThread[]>([])
  const [active, setActive] = useState<string | null>(params.get('hilo'))

  async function load() {
    if (!profile) return
    const { data } = await supabase.from('advisor_threads').select('*').eq('user_id', profile.id).is('project_id', null)
      .order('updated_at', { ascending: false }).limit(50)
    setThreads((data as AdvisorThread[]) ?? [])
  }
  useEffect(() => { load() }, [profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  async function remove(t: AdvisorThread) {
    if (!confirm('¿Eliminar esta conversación? Se puede restaurar en Eliminados durante 30 días.')) return
    await supabase.from('advisor_threads').delete().eq('id', t.id)
    if (active === t.id) setActive(null)
    load()
  }

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Asistente de investigación y estudio</div>
          <h1>Conversaciones</h1>
        </div>
      </div>

      <div className="tabs">
        <button className={view === 'asesor' ? 'on' : ''} onClick={() => setParams({}, { replace: true })}>Conversaciones</button>
        <button className={view === 'herramientas' ? 'on' : ''} onClick={() => setParams({ v: 'herramientas' }, { replace: true })}>Herramientas</button>
      </div>

      {view === 'herramientas' ? <ResearchTools /> : (
        <div className="advisor-layout">
          <aside className="threads">
            <button className={`thread-item new${active === null ? ' on' : ''}`} onClick={() => setActive(null)}><Icon name="plus" size={16} />Nueva conversación</button>
            {threads.map((t) => (
              <div key={t.id} className={`thread-item${active === t.id ? ' on' : ''}`} onClick={() => setActive(t.id)} role="button" tabIndex={0}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="thread-title">{t.title}</div>
                  <div className="tiny muted">{fmtShort(t.updated_at.slice(0, 10))}</div>
                </div>
                <Rename table="advisor_threads" id={t.id} value={t.title} max={120} what="nombre de la conversación" onDone={load} />
                <button className="icon-btn" onClick={(e) => { e.stopPropagation(); remove(t) }} aria-label="Eliminar"><Icon name="trash" size={15} /></button>
              </div>
            ))}
            <p className="tiny muted" style={{ padding: '10px 12px' }}>Desde cualquier pantalla también puedes usar Preguntar. Para discutir un proyecto con su equipo usa la pestaña Asesor del proyecto.</p>
          </aside>
          <AdvisorChat threadId={active} page="Conversaciones" onThread={(id) => { setActive(id); load() }} />
        </div>
      )}
    </>
  )
}
