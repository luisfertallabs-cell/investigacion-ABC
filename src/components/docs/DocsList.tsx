import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { loadDirectory, useDirectory } from '../../lib/directory'
import { TEMPLATES, buildDocument, type TemplateData, type TemplateId } from '../../lib/templates'
import { fmtDate } from '../../lib/format'
import type { ExternalAuthor, Member, Project, Task, Variable } from '../../lib/types'
import { Empty, Field, Modal, Skeleton, useToast } from '../ui'
import { Icon } from '../Icon'

export interface DocRow {
  id: string
  owner_id: string
  project_id: string | null
  program_id: string | null
  title: string
  kind: string
  words: number
  updated_at: string
  updated_by: string | null
}

const KIND_FOR: Record<TemplateId, string> = { protocolo: 'protocolo', resumen: 'resumen', articulo: 'articulo', consentimiento: 'documento', recoleccion: 'documento', carta: 'documento', blanco: 'documento' }
export const DOC_KIND_LABEL: Record<string, string> = {
  documento: 'Documento', protocolo: 'Protocolo', resumen: 'Resumen', articulo: 'Artículo', tesis: 'Tesis', otro: 'Otro',
}

/** Datos del proyecto para prellenar una plantilla. */
export async function gatherTemplate(projectId: string): Promise<TemplateData | null> {
  const [{ data: project }, { data: ms }, { data: ext }, { data: vs }, { data: ts }, people] = await Promise.all([
    supabase.from('projects').select('*').eq('id', projectId).maybeSingle(),
    supabase.from('project_members').select('*').eq('project_id', projectId).eq('status', 'aceptado'),
    supabase.from('project_external_authors').select('*').eq('project_id', projectId),
    supabase.from('project_variables').select('*').eq('project_id', projectId).order('position'),
    supabase.from('project_tasks').select('*').eq('project_id', projectId).order('due_date'),
    loadDirectory(),
  ])
  if (!project) return null
  const p = project as Project
  const name = (id: string) => people.find((x) => x.id === id)?.full_name ?? ''
  const authors = [
    ...((ms as Member[]) ?? []).map((m) => ({ n: name(m.user_id), o: m.author_order })),
    ...((ext as ExternalAuthor[]) ?? []).map((x) => ({ n: x.full_name, o: x.author_order })),
  ].filter((a) => a.n && a.o).sort((a, b) => a.o! - b.o!).map((a) => a.n)
  let congress: string | null = null
  if (p.congress_id) {
    const { data: c } = await supabase.from('congresses').select('name, acronym').eq('id', p.congress_id).maybeSingle()
    congress = c ? (c.acronym as string | null) ?? (c.name as string) : null
  }
  return { project: p, authors, variables: (vs as Variable[]) ?? [], tasks: (ts as Task[]) ?? [], congress }
}

/** HTML inicial del documento: el cuerpo de la plantilla, sin estilos en línea. */
export function seedFrom(html: string) {
  const body = new DOMParser().parseFromString(html, 'text/html').body
  body.querySelectorAll('[style]').forEach((el) => el.removeAttribute('style'))
  return body.innerHTML
}

interface Props {
  projectId?: string; programId?: string; refStyle?: string | null; canCreate?: boolean
  /** Todos los documentos que puede abrir, con selector de dónde guardar los nuevos. */
  all?: boolean; projects?: { id: string; title: string }[]
}

/** Documentos de la plataforma (edición en tiempo real) de un proyecto, de un programa o personales. */
export default function DocsList({ projectId: fixedProject, programId, refStyle, canCreate = true, all, projects = [] }: Props) {
  const toast = useToast()
  const navigate = useNavigate()
  const people = useDirectory()
  const [docs, setDocs] = useState<DocRow[] | null>(null)
  const [creating, setCreating] = useState<{ title: string; template: TemplateId; project: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const load = async () => {
    let q = supabase.from('docs').select('id, owner_id, project_id, program_id, title, kind, words, updated_at, updated_by')
    if (all) { /* todos los que permite RLS */ }
    else if (fixedProject) q = q.eq('project_id', fixedProject)
    else if (programId) q = q.eq('program_id', programId)
    else q = q.is('project_id', null).is('program_id', null)
    const { data } = await q.order('updated_at', { ascending: false })
    setDocs((data as DocRow[]) ?? [])
  }
  useEffect(() => { load() }, [fixedProject, programId, all]) // eslint-disable-line react-hooks/exhaustive-deps

  const create = async () => {
    if (!creating) return
    const projectId = fixedProject ?? (creating.project || undefined)
    setBusy(true)
    let seed = ''
    if (projectId) {
      const data = await gatherTemplate(projectId)
      if (data) seed = seedFrom(buildDocument(creating.template, data))
    } else if (creating.template !== 'blanco') {
      seed = `<h1>${creating.title.replace(/</g, '&lt;')}</h1><p></p>`
    }
    // Lugar para la bibliografía al final.
    if (['protocolo', 'resumen', 'articulo'].includes(creating.template) || (creating.template === 'blanco' && projectId)) seed = seed.replace(/<h2>Referencias<\/h2>(<p[^>]*>.*?<\/p>)?/, '') + '<h2>Referencias</h2><div data-bibliography=""></div>'
    const { data, error } = await supabase.from('docs').insert({
      title: creating.title.trim() || 'Documento sin título',
      kind: KIND_FOR[creating.template],
      project_id: projectId ?? null,
      program_id: programId ?? null,
      ref_style: refStyle ?? null,
      seed_html: seed,
    }).select('id').single()
    setBusy(false)
    if (error) { toast(error.message); return }
    navigate(`/documentos/${data.id}`)
  }

  const name = (id: string | null) => people.find((p) => p.id === id)?.full_name.split(' ')[0] ?? ''

  return (
    <div className="docs-list">
      <div className="section-head">
        <div>
          <h3>Documentos</h3>
          <p className="muted small">Se editan aquí mismo, entre todos y en tiempo real, con citas y bibliografía automáticas.</p>
        </div>
        {canCreate && (
          <button className="btn primary" onClick={() => setCreating({ title: '', template: fixedProject ? 'protocolo' : 'blanco', project: '' })}>
            <Icon name="plus" /> Nuevo documento
          </button>
        )}
      </div>
      {!docs ? <Skeleton n={3} /> : !docs.length ? (
        <Empty icon="doc">Aún no hay documentos. Crea uno desde una plantilla.</Empty>
      ) : (
        <div className="list stagger">
          {docs.map((d) => (
            <Link key={d.id} to={`/documentos/${d.id}`} className="list-row doc-row">
              <span className="doc-icon"><Icon name="doc" /></span>
              <span className="grow">
                <span className="strong">{d.title}</span>
                <span className="muted small"> {DOC_KIND_LABEL[d.kind] ?? 'Documento'},{all ? ` ${projects.find((p) => p.id === d.project_id)?.title ?? (d.program_id ? 'Programa' : 'Personal')},` : ''} {d.words} palabras, editado {fmtDate(d.updated_at.slice(0, 10))}{d.updated_by ? ` por ${name(d.updated_by)}` : ''}</span>
              </span>
              <Icon name="chevron" />
            </Link>
          ))}
        </div>
      )}

      {creating && (
        <Modal
          title="Nuevo documento"
          onClose={() => setCreating(null)}
          footer={<>
            <button className="btn ghost" onClick={() => setCreating(null)}>Cancelar</button>
            <button className="btn primary" disabled={busy} onClick={create}>{busy ? 'Creando' : 'Crear y abrir'}</button>
          </>}
        >
          <Field label="Título">
            <input className="input" autoFocus value={creating.title} onChange={(e) => setCreating({ ...creating, title: e.target.value })} placeholder="Protocolo, resumen, capítulo de tesis" />
          </Field>
          <Field label="Plantilla" group>
            <div className="choice-list">
              {TEMPLATES.map((t) => (
                <label key={t.id} className={`choice${creating.template === t.id ? ' on' : ''}`}>
                  <input type="radio" name="tpl" checked={creating.template === t.id} onChange={() => setCreating({ ...creating, template: t.id })} />
                  <span><span className="strong">{t.label}</span><span className="muted small"> {t.hint}</span></span>
                </label>
              ))}
            </div>
          </Field>
          {all && !fixedProject && (
            <Field label="Guardar en">
              <select className="select" value={creating.project} onChange={(e) => setCreating({ ...creating, project: e.target.value })}>
                <option value="">Solo para mí</option>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
              </select>
            </Field>
          )}
          {(fixedProject || creating.project) && <p className="muted small">Se prellena con autores, diseño, variables y cronograma del proyecto.</p>}
        </Modal>
      )}
    </div>
  )
}
