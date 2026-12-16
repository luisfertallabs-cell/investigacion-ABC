import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { myMemberships, projectsByIds } from '../lib/data'
import type { Project } from '../lib/types'
import RefManager from '../components/refs/RefManager'

/** Gestor de referencias: biblioteca personal y la de cada proyecto. */
export default function References() {
  const { profile } = useAuth()
  const [projects, setProjects] = useState<Project[]>([])
  const [scope, setScope] = useState('')

  useEffect(() => {
    if (!profile) return
    myMemberships(profile.id).then(async (ms) => {
      const ids = ms.filter((m) => m.status === 'aceptado').map((m) => m.project_id)
      setProjects(await projectsByIds(ids))
    })
  }, [profile])

  const project = projects.find((p) => p.id === scope)

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Investigación</div>
          <h1>Referencias</h1>
          <p className="muted small" style={{ marginTop: 6 }}>Importa por DOI, PMID o PubMed, pega referencias en cualquier formato y entrégalas en el estilo que pida la revista.</p>
        </div>
        <select className="select" style={{ maxWidth: 300 }} value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="">Mi biblioteca</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
        </select>
      </div>
      {project && <p className="small" style={{ marginBottom: 14 }}>Referencias compartidas con el equipo de <Link to={`/proyectos/${project.id}?tab=referencias`}>{project.title}</Link>.</p>}
      <RefManager key={scope || 'mine'} scope={project ? { project_id: project.id } : null} canEdit initialStyle={project?.ref_style} searchHint={project?.title} />
    </>
  )
}
