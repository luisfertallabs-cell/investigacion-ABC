import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useDirectory } from '../../lib/directory'
import { fmtShort } from '../../lib/format'
import { routeFor, stageLabel } from '../../lib/stages'
import type { AdvisorMode } from '../../lib/advisor'
import type { AdvisorThread, Project, ProjectPhase } from '../../lib/types'
import AdvisorChat from '../advisor/AdvisorChat'
import { Icon } from '../Icon'
import Rename from '../Rename'
import { useAuth } from '../../lib/auth'

const KIND: Record<string, string> = { atorado: 'Me atoré', revision: 'Revisión', literatura: 'Literatura' }
const MODES: AdvisorMode[] = ['libre', 'atorado', 'revision', 'literatura']

/** Asesora del proyecto: historial de discusiones por etapa y conversación con el contexto del proyecto. */
export default function AdvisorTab({ project }: { project: Project }) {
  const projectId = project.id
  const people = useDirectory()
  const { profile } = useAuth()
  const [params, setParams] = useSearchParams()
  const [threads, setThreads] = useState<AdvisorThread[]>([])
  const [active, setActive] = useState<string | null>(null)
  const [filter, setFilter] = useState('')

  // Llegada desde "Me atoré" o "Preguntar al asesor": etapa, modo y mensaje en la URL.
  const [auto] = useState(() => (params.get('auto') === '1' ? params.get('q') ?? '' : ''))
  const [newStage, setNewStage] = useState<ProjectPhase | null>(() => params.get('etapa') as ProjectPhase | null)
  const [newMode, setNewMode] = useState<AdvisorMode | null>(() => {
    const m = params.get('modo') as AdvisorMode | null
    return m && MODES.includes(m) ? m : null
  })

  async function load() {
    const { data } = await supabase.from('advisor_threads').select('*').eq('project_id', projectId).order('updated_at', { ascending: false })
    setThreads((data as AdvisorThread[]) ?? [])
  }
  useEffect(() => { load() }, [projectId]) // eslint-disable-line react-hooks/exhaustive-deps

  const first = (id: string) => people.find((p) => p.id === id)?.full_name.split(' ')[0] ?? ''
  const thread = threads.find((t) => t.id === active)
  const stages = useMemo(() => {
    const used = new Set(threads.map((t) => t.stage).filter(Boolean) as string[])
    const route = routeFor(project).map((s) => s.key as string)
    return [...route.filter((k) => used.has(k)), ...[...used].filter((k) => !route.includes(k))]
  }, [threads, project])
  const shown = filter ? threads.filter((t) => (filter === 'sin' ? !t.stage : t.stage === filter)) : threads

  function startNew() {
    setActive(null); setNewStage(null); setNewMode(null)
  }
  function clearUrl() {
    const p = new URLSearchParams(params)
    ;['q', 'auto', 'modo', 'etapa'].forEach((k) => p.delete(k))
    setParams(p, { replace: true })
  }

  return (
    <div className="advisor-layout">
      <aside className="threads">
        <button className={`thread-item new${active === null ? ' on' : ''}`} onClick={startNew}><Icon name="plus" size={16} />Nueva discusión</button>
        {stages.length > 0 && (
          <select className="select sm thread-filter" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filtrar por etapa">
            <option value="">Todas las etapas</option>
            {stages.map((k) => <option key={k} value={k}>{stageLabel(k as ProjectPhase)}</option>)}
            {threads.some((t) => !t.stage) && <option value="sin">Sin etapa</option>}
          </select>
        )}
        {shown.map((t) => (
          <div key={t.id} className={`thread-item${active === t.id ? ' on' : ''}`} onClick={() => setActive(t.id)} role="button" tabIndex={0}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="thread-title">{t.title}</div>
              <div className="tiny muted">
                {t.kind && KIND[t.kind] ? <span className="thread-kind">{KIND[t.kind]}</span> : null}
                {t.stage ? `${stageLabel(t.stage as ProjectPhase)}, ` : ''}{first(t.user_id)}, {fmtShort(t.updated_at.slice(0, 10))}
              </div>
            </div>
            {t.user_id === profile?.id && <Rename table="advisor_threads" id={t.id} value={t.title} max={120} what="nombre de la discusión" onDone={load} />}
          </div>
        ))}
      </aside>
      <AdvisorChat
        threadId={active}
        projectId={projectId}
        studyType={project.study_type}
        stage={thread ? (thread.stage as ProjectPhase | null) ?? null : newStage}
        mode={thread ? thread.kind ?? null : newMode}
        onThread={(id) => { setActive(id); load() }}
        initialDraft={auto ? undefined : params.get('q') ?? undefined}
        autoSend={auto || undefined}
        onAutoSent={clearUrl}
      />
    </div>
  )
}
