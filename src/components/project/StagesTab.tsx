import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { useDirectory } from '../../lib/directory'
import { itemKey, routeFor, stageIndex, type Stage } from '../../lib/stages'
import { TEMPLATES, buildDocument, type TemplateId } from '../../lib/templates'
import { downloadHtmlAsDocx } from '../../lib/htmlDocx'
import { gatherTemplate, seedFrom } from '../docs/DocsList'
import { fmtDate } from '../../lib/format'
import type { Project, ProjectPhase, ResearchTemplate } from '../../lib/types'
import { Field, Modal, Skeleton, useToast } from '../ui'
import { Icon } from '../Icon'

const STUCK = [
  'No sé por dónde empezar',
  'No encuentro literatura útil',
  'No sé qué diseño o estadística usar',
  'El equipo no avanza o no hay tiempo',
  'Un trámite está detenido',
  'Otra cosa',
]

export interface Mark { item: string; done_by: string | null; done_at: string }

export function useChecklist(projectId: string, enabled = true) {
  const [marks, setMarks] = useState<Mark[] | null>(null)
  useEffect(() => {
    if (!enabled) { setMarks([]); return }
    let alive = true
    const load = () => supabase.from('project_checklist').select('item, done_by, done_at').eq('project_id', projectId)
      .then(({ data }) => { if (alive) setMarks((data as Mark[]) ?? []) })
    load()
    const ch = supabase.channel(`checklist-${projectId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'project_checklist', filter: `project_id=eq.${projectId}` }, load)
      .subscribe()
    return () => { alive = false; supabase.removeChannel(ch) }
  }, [projectId, enabled])
  return [marks, setMarks] as const
}

/** Etapas del proyecto: qué es cada una, por qué importa, lista de verificación y plantillas. */
export default function StagesTab({ project, manage, onProject, selected, onSelect, checklist }: {
  checklist: ReturnType<typeof useChecklist>
  project: Project
  manage: boolean
  onProject: (p: Project) => void
  selected: ProjectPhase | null
  onSelect: (k: ProjectPhase) => void
}) {
  const { profile } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const people = useDirectory()
  const [marks, setMarks] = checklist
  const [busy, setBusy] = useState('')
  const [stuck, setStuck] = useState<{ reason: string; detail: string } | null>(null)
  const [custom, setCustom] = useState<ResearchTemplate[]>([])
  useEffect(() => {
    supabase.from('research_templates').select('*').order('title').then(({ data }) => setCustom((data as ResearchTemplate[] | null) ?? []))
  }, [])
  const route = routeFor(project)
  const current = stageIndex(project)
  const shownIndex = Math.max(0, selected ? route.findIndex((s) => s.key === selected) : current)
  const stage = route[shownIndex] ?? route[current]
  const done = useMemo(() => new Set((marks ?? []).map((m) => m.item)), [marks])
  const nav = useRef<HTMLOListElement>(null)
  // En móvil la lista es una tira horizontal: centrar la etapa abierta sin mover la página.
  useEffect(() => {
    const el = nav.current?.querySelector<HTMLElement>('button.on')
    if (nav.current && el && nav.current.scrollWidth > nav.current.clientWidth) nav.current.scrollLeft = el.offsetLeft - nav.current.clientWidth / 2 + el.clientWidth / 2
  }, [shownIndex, marks === null])

  function askStuck() {
    if (!stuck) return
    const reason = stuck.reason === 'Otra cosa' ? '' : `${stuck.reason}. `
    const q = `Me atoré en la etapa ${stage.label}. ${reason}${stuck.detail.trim()}`.trim()
    setStuck(null)
    navigate(`/proyectos/${project.id}?tab=asesor&etapa=${stage.key}&modo=atorado&auto=1&q=${encodeURIComponent(q)}`)
  }

  if (!marks) return <Skeleton n={4} h={52} />

  const first = (id: string | null) => people.find((p) => p.id === id)?.full_name.split(' ')[0] ?? ''
  const mark = (k: string) => marks.find((m) => m.item === k)

  async function toggle(st: Stage, key: string) {
    const k = itemKey(st.key, key)
    if (done.has(k)) {
      setMarks((ms) => (ms ?? []).filter((m) => m.item !== k))
      const { error } = await supabase.from('project_checklist').delete().eq('project_id', project.id).eq('item', k)
      if (error) toast('No se pudo desmarcar')
    } else {
      setMarks((ms) => [...(ms ?? []), { item: k, done_by: profile?.id ?? null, done_at: new Date().toISOString() }])
      const { error } = await supabase.from('project_checklist').insert({ project_id: project.id, item: k, done_by: profile?.id })
      if (error) { toast('No se pudo marcar'); setMarks((ms) => (ms ?? []).filter((m) => m.item !== k)) }
    }
  }

  async function goTo(k: ProjectPhase) {
    setBusy('etapa')
    const { data, error } = await supabase.from('projects').update({ phase: k }).eq('id', project.id).select().single()
    setBusy('')
    if (error || !data) return toast('No se pudo guardar')
    onProject(data as Project)
    onSelect(k)
    toast(k === 'publicado' ? 'Felicidades al equipo' : 'Etapa actualizada')
  }

  async function download(id: TemplateId) {
    setBusy(id)
    const data = await gatherTemplate(project.id)
    setBusy('')
    if (!data) return toast('No se pudo leer el proyecto')
    const label = TEMPLATES.find((t) => t.id === id)?.label ?? 'Plantilla'
    await downloadHtmlAsDocx(seedFrom(buildDocument(id, data)), `${label}, ${project.title}`.slice(0, 120))
  }

  async function openInSara(id: TemplateId) {
    setBusy(id + 'sara')
    const data = await gatherTemplate(project.id)
    if (!data) { setBusy(''); return toast('No se pudo leer el proyecto') }
    const label = TEMPLATES.find((t) => t.id === id)?.label ?? 'Documento'
    const kind = id === 'protocolo' || id === 'resumen' || id === 'articulo' ? id : 'documento'
    let seed = seedFrom(buildDocument(id, data))
    if (kind !== 'documento') seed = seed.replace(/<h2>Referencias<\/h2>(<p[^>]*>.*?<\/p>)?/, '') + '<h2>Referencias</h2><div data-bibliography=""></div>'
    const { data: doc, error } = await supabase.from('docs').insert({
      title: `${label}, ${project.title}`.slice(0, 200), kind, project_id: project.id, ref_style: project.ref_style ?? null, seed_html: seed,
    }).select('id').single()
    setBusy('')
    if (error || !doc) return toast(error?.message ?? 'No se pudo crear')
    navigate(`/documentos/${doc.id}`)
  }

  const stDone = stage.items.filter((it) => done.has(itemKey(stage.key, it.key))).length
  const allDone = stDone === stage.items.length
  const next = route[shownIndex + 1]
  const isCurrent = shownIndex === current
  const weeksQuiet = project.last_activity_at ? Math.floor((Date.now() - new Date(project.last_activity_at).getTime()) / 604800000) : 0
  const quiet = !!project.stall_weeks && project.phase !== 'publicado' && weeksQuiet >= project.stall_weeks
  const nextStep = route[current]?.items.find((it) => !done.has(itemKey(route[current].key, it.key)))

  return (
    <div className="stages">
      {quiet && (
        <div className="card flat row wrap banner" style={{ marginBottom: 18 }}>
          <span style={{ flex: 1, minWidth: 200 }} className="small">
            Van {weeksQuiet} {weeksQuiet === 1 ? 'semana' : 'semanas'} sin movimiento. Un paso pequeño basta para retomarlo{nextStep ? `: «${nextStep.label}».` : '.'}
          </span>
          {route[shownIndex]?.key !== route[current]?.key && <button className="btn ghost sm" onClick={() => onSelect(route[current].key)}>Ver la etapa actual</button>}
        </div>
      )}

      <div className="stage-layout">
        <ol className="stage-nav" aria-label="Etapas" ref={nav}>
          {route.map((s, i) => {
            const n = s.items.filter((it) => done.has(itemKey(s.key, it.key))).length
            return (
              <li key={s.key}>
                <button type="button" className={`${i === shownIndex ? 'on' : ''}${i < current ? ' past' : ''}${i === current ? ' now' : ''}`} onClick={() => onSelect(s.key)} aria-current={i === current ? 'step' : undefined}>
                  <span className="stage-dot">{i < current ? <Icon name="check" size={13} /> : i + 1}</span>
                  <span className="stage-name">{s.label}</span>
                  <span className="tiny muted">{n} de {s.items.length}</span>
                </button>
              </li>
            )
          })}
        </ol>

        <section className="card stage-card" key={stage.key}>
          <div className="eyebrow">Etapa {shownIndex + 1} de {route.length}{isCurrent ? ', actual' : shownIndex < current ? ', cumplida' : ''}</div>
          <h2 className="stage-title">{stage.label}</h2>
          <div className="stage-why">
            <div><div className="tiny muted">Qué es</div><p>{stage.what}</p></div>
            <div><div className="tiny muted">Por qué importa</div><p>{stage.why}</p></div>
          </div>
          {stage.guide && <a className="small" href={stage.guide.url} target="_blank" rel="noreferrer">{stage.guide.name} <Icon name="link" size={13} /></a>}

          <h3 className="stage-sub">Lista de verificación <span className="muted small">{stDone} de {stage.items.length}</span></h3>
          <ul className="checklist">
            {stage.items.map((it) => {
              const k = itemKey(stage.key, it.key)
              const m = mark(k)
              return (
                <li key={k} className={m ? 'done' : ''}>
                  <button type="button" className={`task-check${m ? ' on' : ''}`} onClick={() => toggle(stage, it.key)} aria-pressed={!!m} aria-label={it.label}>{m && <Icon name="check" />}</button>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="checklist-label">{it.label}</div>
                    {m && <div className="tiny muted">{first(m.done_by)}{first(m.done_by) ? ', ' : ''}{fmtDate(m.done_at.slice(0, 10), { day: 'numeric', month: 'short' })}</div>}
                  </div>
                  {it.tab && <button type="button" className="btn quiet sm" onClick={() => navigate(`/proyectos/${project.id}?tab=${it.tab}`)}>Abrir</button>}
                </li>
              )
            })}
          </ul>

          {(!!stage.templates?.length || custom.some((t) => t.stage === stage.key)) && (
            <>
              <h3 className="stage-sub">Plantillas</h3>
              <div className="stack" style={{ gap: 8 }}>
                {(stage.templates ?? []).map((id) => {
                  const t = TEMPLATES.find((x) => x.id === id)!
                  return (
                    <div key={id} className="template-row">
                      <span className="doc-icon"><Icon name="doc" /></span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="strong">{t.label}</div>
                        <div className="tiny muted">{t.hint}, prellenada con los datos del proyecto</div>
                      </div>
                      <button type="button" className="btn ghost sm" disabled={!!busy} onClick={() => download(id)}>{busy === id ? 'Preparando' : 'Word'}</button>
                      <button type="button" className="btn quiet sm" disabled={!!busy} onClick={() => openInSara(id)}>{busy === id + 'sara' ? 'Creando' : 'Editar en SARA'}</button>
                    </div>
                  )
                })}
                {custom.filter((t) => t.stage === stage.key).map((t) => (
                  <div key={t.id} className="template-row">
                    <span className="doc-icon"><Icon name="doc" /></span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="strong">{t.title}</div>
                      <div className="tiny muted">{t.notes || (t.program_id ? 'Del programa' : 'Para todos')}</div>
                    </div>
                    <a className="btn ghost sm" href={t.url} target="_blank" rel="noreferrer">Abrir</a>
                  </div>
                ))}
              </div>
            </>
          )}

          <div className="stuck-row">
            <div style={{ flex: 1, minWidth: 200 }}>
              <div className="strong small">¿Se atoraron en esta etapa?</div>
              <div className="tiny muted">La asesora conoce el proyecto y esta etapa; propone el siguiente paso pequeño.</div>
            </div>
            <button type="button" className="btn ghost sm" onClick={() => setStuck({ reason: STUCK[0], detail: '' })}><Icon name="compass" />Me atoré</button>
          </div>

          {manage && (
            <div className="stage-actions">
              {isCurrent && next && (
                <>
                  <span className="small muted" style={{ flex: 1, minWidth: 200 }}>
                    {allDone ? `Todo listo en ${stage.label}.` : `Faltan ${stage.items.length - stDone} de ${stage.items.length}; pueden avanzar si ya no aplican.`}
                  </span>
                  <button type="button" className={`btn ${allDone ? 'primary' : 'ghost'}`} disabled={busy === 'etapa'} onClick={() => goTo(next.key)}>
                    {next.key === 'publicado' ? 'Marcar como publicado o presentado' : `Avanzar a ${next.label}`}<Icon name="arrow" />
                  </button>
                </>
              )}
              {!isCurrent && (
                <>
                  <span className="small muted" style={{ flex: 1, minWidth: 200 }}>{shownIndex < current ? 'Etapa cumplida.' : 'Etapa por venir.'}</span>
                  <button type="button" className="btn quiet sm" disabled={busy === 'etapa'} onClick={() => goTo(stage.key)}>Mover el proyecto aquí</button>
                </>
              )}
            </div>
          )}
        </section>
      </div>
      {stuck && (
        <Modal title={`Me atoré en ${stage.label}`} onClose={() => setStuck(null)} footer={<>
          <button className="btn ghost" onClick={() => setStuck(null)}>Cancelar</button>
          <button className="btn primary" onClick={askStuck}>Pedir ayuda a la asesora</button>
        </>}>
          <Field label="¿Qué pasa?" group>
            <div className="chips">
              {STUCK.map((r) => <button key={r} type="button" className={`chip${stuck.reason === r ? ' on' : ''}`} onClick={() => setStuck({ ...stuck, reason: r })}>{r}</button>)}
            </div>
          </Field>
          <Field label="Cuéntale más (opcional)" hint="Qué intentaron y dónde se detuvieron. Sin datos de pacientes.">
            <textarea className="textarea" rows={4} maxLength={1500} value={stuck.detail} onChange={(e) => setStuck({ ...stuck, detail: e.target.value })} />
          </Field>
          <p className="tiny muted">La discusión queda guardada en la pestaña Asesor del proyecto y la ve todo el equipo.</p>
        </Modal>
      )}
    </div>
  )
}
