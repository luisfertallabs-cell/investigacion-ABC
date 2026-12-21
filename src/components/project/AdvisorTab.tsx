import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useDirectory } from '../../lib/directory'
import { fmtShort } from '../../lib/format'
import type { AdvisorThread } from '../../lib/types'
import AdvisorChat from '../advisor/AdvisorChat'
import { Icon } from '../Icon'
import Rename from '../Rename'
import { useAuth } from '../../lib/auth'

export default function AdvisorTab({ projectId }: { projectId: string }) {
  const people = useDirectory()
  const { profile } = useAuth()
  const [params] = useSearchParams()
  const [threads, setThreads] = useState<AdvisorThread[]>([])
  const [active, setActive] = useState<string | null>(null)

  async function load() {
    const { data } = await supabase.from('advisor_threads').select('*').eq('project_id', projectId).order('updated_at', { ascending: false })
    setThreads((data as AdvisorThread[]) ?? [])
  }
  useEffect(() => { load() }, [projectId]) // eslint-disable-line react-hooks/exhaustive-deps

  const first = (id: string) => people.find((p) => p.id === id)?.full_name.split(' ')[0] ?? ''

  return (
    <div className="advisor-layout">
      <aside className="threads">
        <button className={`thread-item new${active === null ? ' on' : ''}`} onClick={() => setActive(null)}><Icon name="plus" size={16} />Nueva discusión</button>
        {threads.map((t) => (
          <div key={t.id} className={`thread-item${active === t.id ? ' on' : ''}`} onClick={() => setActive(t.id)} role="button" tabIndex={0}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="thread-title">{t.title}</div>
              <div className="tiny muted">{first(t.user_id)}, {fmtShort(t.updated_at.slice(0, 10))}</div>
            </div>
            {t.user_id === profile?.id && <Rename table="advisor_threads" id={t.id} value={t.title} max={120} what="nombre de la discusión" onDone={load} />}
          </div>
        ))}
      </aside>
      <AdvisorChat threadId={active} projectId={projectId} onThread={(id) => { setActive(id); load() }} initialDraft={params.get('q') ?? undefined} />
    </div>
  )
}
