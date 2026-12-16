import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { canManage, requestJoin, setMemberStatus } from '../lib/data'
import { PROJECT_PHASES, PROJECT_STATUS } from '../lib/catalog'
import { fmtDate, fmtRange } from '../lib/format'
import type { Congress, Member, Project, ProjectPhase, Variable } from '../lib/types'
import { Deadline, Skeleton, useToast } from '../components/ui'
import { Icon } from '../components/Icon'
import PlanTab from '../components/project/PlanTab'
import DataTab from '../components/project/DataTab'
import VariablesTab from '../components/project/VariablesTab'
import TeamTab from '../components/project/TeamTab'
import MessagesTab from '../components/project/MessagesTab'
import AdvisorTab from '../components/project/AdvisorTab'
import DocumentsTab from '../components/project/DocumentsTab'
import FollowTab from '../components/project/FollowTab'
import SubmissionsTab from '../components/project/SubmissionsTab'
import { studyType } from '../lib/roadmap'
import RefManager from '../components/refs/RefManager'
import ProjectPulse from '../components/project/ProjectPulse'
import DocsList from '../components/docs/DocsList'
import { useProjectLive } from '../lib/notifications'

type Tab = 'plan' | 'seguimiento' | 'datos' | 'variables' | 'equipo' | 'envios' | 'referencias' | 'documentos' | 'mensajes' | 'asesor'
const TABS: { id: Tab; label: string }[] = [
  { id: 'plan', label: 'Plan' },
  { id: 'seguimiento', label: 'Seguimiento' },
  { id: 'datos', label: 'Base de datos' },
  { id: 'variables', label: 'Variables' },
  { id: 'equipo', label: 'Equipo y roles' },
  { id: 'envios', label: 'Envíos' },
  { id: 'referencias', label: 'Referencias' },
  { id: 'documentos', label: 'Documentos' },
  { id: 'mensajes', label: 'Mensajes' },
  { id: 'asesor', label: 'Asesor' },
]

export default function ProjectDetail() {
  const { id } = useParams() as { id: string }
  const nav = useNavigate()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const { profile, isCoordinator, specialtyName } = useAuth()
  const [project, setProject] = useState<Project | null>(null)
  const [congress, setCongress] = useState<Congress | null>(null)
  const [membership, setMembership] = useState<Member | null>(null)
  const [variables, setVariables] = useState<Variable[]>([])
  const [loading, setLoading] = useState(true)
  const [rev, setRev] = useState(0)
  const tab = (params.get('tab') as Tab) || 'plan'

  const loadVariables = useCallback(async () => {
    const { data } = await supabase.from('project_variables').select('*').eq('project_id', id).order('position')
    setVariables((data as Variable[]) ?? [])
  }, [id])

  const load = useCallback(async () => {
    if (!profile) return
    const { data } = await supabase.from('projects').select('*').eq('id', id).maybeSingle()
    const p = data as Project | null
    setProject(p)
    if (p?.congress_id) {
      const { data: c } = await supabase.from('congresses').select('*').eq('id', p.congress_id).maybeSingle()
      setCongress(c as Congress)
    }
    const { data: m } = await supabase.from('project_members').select('*').eq('project_id', id).eq('user_id', profile.id).maybeSingle()
    setMembership(m as Member | null)
    await loadVariables()
    setLoading(false)
  }, [id, profile, loadVariables])

  useEffect(() => { load() }, [load])
  // Cambios del equipo en tiempo real: se recargan proyecto, membresía y pestañas.
  const onLive = useCallback(() => { load(); setRev((r) => r + 1) }, [load])
  useProjectLive(project ? id : undefined, onLive)

  if (loading) return <Skeleton h={120} n={3} />
  if (!project || !profile) {
    return <div className="empty">Proyecto no disponible. <Link to="/proyectos">Volver</Link></div>
  }

  const isMember = membership?.status === 'aceptado'
  const manage = canManage(project, profile.id, isCoordinator, membership)
  const full = manage || isMember
  const phaseIndex = PROJECT_PHASES.findIndex((p) => p.value === project.phase)

  async function respond(status: 'aceptado' | 'rechazado') {
    const { error } = await setMemberStatus(id, profile!.id, status)
    if (error) return toast('No se pudo guardar')
    toast(status === 'aceptado' ? 'Bienvenido al proyecto' : 'Invitación rechazada')
    if (status === 'rechazado') nav('/proyectos')
    else load()
  }

  async function join() {
    const { error } = await requestJoin(id, profile!.id)
    if (error) return toast('No se pudo enviar')
    toast('Solicitud enviada')
    load()
  }

  async function setPhase(phase: ProjectPhase) {
    if (!manage || phase === project!.phase) return
    const { error } = await supabase.from('projects').update({ phase }).eq('id', id)
    if (error) return toast('No se pudo guardar')
    setProject({ ...project!, phase })
    toast('Fase actualizada')
  }

  async function cancelRequest() {
    await supabase.from('project_members').delete().eq('project_id', id).eq('user_id', profile!.id)
    load()
  }

  return (
    <>
      <div className="page-head">
        <div style={{ minWidth: 0, flex: 1 }}>
          <Link to="/proyectos" className="btn quiet sm" style={{ marginLeft: -10, marginBottom: 8 }}><Icon name="back" />Proyectos</Link>
          <div className="row wrap" style={{ gap: 6, marginBottom: 10 }}>
            <span className={`chip ${project.status === 'abierto' ? 'ok' : project.status === 'en_curso' ? 'brand' : ''}`}>{PROJECT_STATUS[project.status]}</span>
            {project.design && <span className="chip outline">{project.design}</span>}
            {project.specialty_id && <span className="chip outline">{specialtyName(project.specialty_id)}</span>}
            {project.study_type && <span className="chip outline">{studyType(project.study_type)?.name}</span>}
            {project.blocker && <span className="chip late">Bloqueado</span>}
          </div>
          <h1 className="project-title" style={project.color ? { ['--c' as string]: project.color } : undefined}>{project.title}</h1>
        </div>
        {manage && <Link to={`/proyectos/${id}/editar`} className="btn ghost"><Icon name="edit" />Editar</Link>}
      </div>

      <div className={full ? 'grid two detail-top' : 'stack'} style={{ marginBottom: 28 }}>
        {(project.summary || project.question) && (
          <div className="card flat stack" style={{ gap: 12 }}>
            {project.summary && <p style={{ whiteSpace: 'pre-line', color: 'var(--ink-2)' }}>{project.summary}</p>}
            {project.question && <div><div className="tiny muted">Pregunta de investigación</div><p className="small">{project.question}</p></div>}
            {project.blocker && <div><div className="tiny muted">Bloqueo</div><p className="small" style={{ color: 'var(--late)' }}>{project.blocker}</p></div>}
          </div>
        )}
        {full && <ProjectPulse projectId={id} rev={rev} />}
        {(congress || project.target_n || project.target_date) && (
          <div className="card flat stack" style={{ gap: 14 }}>
            {congress && (
              <div>
                <div className="tiny muted">Congreso objetivo</div>
                <div className="strong">{congress.acronym ?? congress.name}</div>
                <div className="small muted">{fmtRange(congress.start_date, congress.end_date)}</div>
                {congress.abstract_deadline && (
                  <div className="row small" style={{ marginTop: 6 }}>Envío {fmtDate(congress.abstract_deadline)} <Deadline date={congress.abstract_deadline} /></div>
                )}
              </div>
            )}
            {project.target_date && (
              <div>
                <div className="tiny muted">Meta de envío</div>
                <div className="row small strong">{fmtDate(project.target_date)} <Deadline date={project.target_date} /></div>
              </div>
            )}
            {project.target_n && (
              <div>
                <div className="tiny muted">Muestra meta</div>
                <div className="strong">{project.target_n} pacientes</div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="phases card flat" style={{ marginBottom: 28 }}>
        <div className="row" style={{ marginBottom: 12 }}>
          <span className="tiny muted">Fase del proyecto</span>
          <span className="spacer" />
          <span className="small strong">{PROJECT_PHASES[phaseIndex]?.label}</span>
        </div>
        <div className="phase-track" role="list">
          {PROJECT_PHASES.map((p, i) => (
            <button
              key={p.value}
              role="listitem"
              className={`phase${i < phaseIndex ? ' past' : ''}${i === phaseIndex ? ' now' : ''}`}
              onClick={() => setPhase(p.value)}
              disabled={!manage}
              title={manage ? `Cambiar a ${p.label}` : p.label}
            >
              <i />
              <span>{p.label}</span>
            </button>
          ))}
        </div>
      </div>

      {!full && (
        <div className="card row wrap" style={{ marginBottom: 28 }}>
          <div style={{ flex: 1, minWidth: 200 }}>
            {membership?.status === 'invitado' && <><div className="strong">Te invitaron a este proyecto</div><div className="muted small">Al aceptar verás el plan y la base de datos</div></>}
            {membership?.status === 'solicitado' && <><div className="strong">Solicitud enviada</div><div className="muted small">Quien administra el proyecto la revisará</div></>}
            {membership?.status === 'rechazado' && <div className="muted">No participas en este proyecto</div>}
            {!membership && <><div className="strong">¿Te interesa?</div><div className="muted small">{variables.length} variables a capturar</div></>}
          </div>
          {membership?.status === 'invitado' && <>
            <button className="btn ghost" onClick={() => respond('rechazado')}>Rechazar</button>
            <button className="btn primary" onClick={() => respond('aceptado')}>Aceptar</button>
          </>}
          {membership?.status === 'solicitado' && <button className="btn ghost" onClick={cancelRequest}>Retirar</button>}
          {!membership && project.status === 'abierto' && <button className="btn primary" onClick={join}>Me interesa</button>}
        </div>
      )}

      {full && (
        <>
          <div className="tabs">
            {TABS.map((t) => (
              <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => setParams({ tab: t.id }, { replace: true })}>
                {t.label}
              </button>
            ))}
          </div>
          <div className="page" key={tab}>
            {tab === 'plan' && <PlanTab project={project} manage={manage} onProject={setProject} rev={rev} />}
            {tab === 'seguimiento' && <FollowTab project={project} manage={manage} onProject={setProject} rev={rev} />}
            {tab === 'envios' && <SubmissionsTab projectId={id} manage={manage} />}
            {tab === 'datos' && <DataTab project={project} variables={variables} manage={manage} />}
            {tab === 'variables' && <VariablesTab projectId={id} variables={variables} onChange={loadVariables} manage={manage} />}
            {tab === 'equipo' && <TeamTab project={project} manage={manage} rev={rev} onChanged={load} />}
            {tab === 'referencias' && (
              <RefManager scope={{ project_id: project.id }} canEdit initialStyle={project.ref_style}
                searchHint={project.title}
                onStyle={manage ? (st) => { supabase.from('projects').update({ ref_style: st }).eq('id', project.id).then(() => setProject({ ...project, ref_style: st })) } : undefined} />
            )}
            {tab === 'documentos' && (
              <>
                <DocsList projectId={project.id} refStyle={project.ref_style} />
                <details className="external-links">
                  <summary className="small muted">Enlaces externos (Drive y otros archivos)</summary>
                  <DocumentsTab project={project} manage={manage} onProject={setProject} />
                </details>
              </>
            )}
            {tab === 'mensajes' && <MessagesTab projectId={id} manage={manage} />}
            {tab === 'asesor' && <AdvisorTab projectId={id} />}
          </div>
        </>
      )}
    </>
  )
}
