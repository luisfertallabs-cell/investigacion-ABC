import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../../lib/auth'
import { supabase } from '../../lib/supabase'
import { useDirectory } from '../../lib/directory'
import { fmtDate } from '../../lib/format'
import { createDoc, createFolder, googleConfigured, kindFromUrl, shareWith } from '../../lib/google'
import { TEMPLATES, buildDocument, type TemplateId } from '../../lib/templates'
import type { DocumentKind, ExternalAuthor, Member, Project, ProjectDocument, Task, Variable } from '../../lib/types'
import { Empty, Field, Modal, Skeleton, useToast } from '../ui'
import { Icon } from '../Icon'

const KIND_LABEL: Record<DocumentKind, string> = {
  carpeta: 'Carpeta', documento: 'Documento', hoja: 'Hoja de cálculo', presentacion: 'Presentación', pdf: 'PDF', enlace: 'Enlace',
}

const folderId = (url: string) => url.match(/\/folders\/([\w-]+)/)?.[1] ?? null

export default function DocumentsTab({ project, manage, onProject }: { project: Project; manage: boolean; onProject: (p: Project) => void }) {
  const { profile } = useAuth()
  const toast = useToast()
  const people = useDirectory()
  const [docs, setDocs] = useState<ProjectDocument[] | null>(null)
  const [busy, setBusy] = useState('')
  const [creating, setCreating] = useState<{ template: TemplateId; title: string } | null>(null)
  const [linking, setLinking] = useState<{ title: string; url: string; folder?: boolean } | null>(null)

  async function load() {
    const { data } = await supabase.from('project_documents').select('*').eq('project_id', project.id).order('created_at', { ascending: false })
    setDocs((data as ProjectDocument[]) ?? [])
  }
  useEffect(() => { load() }, [project.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const name = (id: string | null) => people.find((p) => p.id === id)?.full_name ?? ''

  async function teamEmails() {
    const { data } = await supabase.rpc('project_member_emails', { p: project.id })
    return ((data as { user_id: string; email: string }[]) ?? []).filter((r) => r.user_id !== profile?.id).map((r) => r.email)
  }

  async function makeFolder() {
    setBusy('carpeta')
    try {
      const f = await createFolder(`${project.title} (Investigación ABC)`)
      const { data, error } = await supabase.from('projects')
        .update({ drive_folder_id: f.id, drive_folder_url: f.webViewLink }).eq('id', project.id).select().single()
      if (error) throw error
      onProject(data as Project)
      const n = await shareWith(f.id, await teamEmails())
      toast(n ? `Carpeta creada y compartida con ${n}` : 'Carpeta creada')
    } catch (e) {
      toast((e as Error).message)
    }
    setBusy('')
  }

  async function shareFolder() {
    if (!project.drive_folder_id) return
    setBusy('compartir')
    try {
      const emails = await teamEmails()
      const n = await shareWith(project.drive_folder_id, emails)
      toast(n === emails.length ? 'Carpeta compartida con el equipo' : `Compartida con ${n} de ${emails.length}`)
    } catch (e) {
      toast((e as Error).message)
    }
    setBusy('')
  }

  async function makeDoc(e: FormEvent) {
    e.preventDefault()
    if (!creating) return
    setBusy('documento')
    try {
      const [{ data: ms }, { data: ext }, { data: vs }, { data: ts }, { data: c }] = await Promise.all([
        supabase.from('project_members').select('*').eq('project_id', project.id).eq('status', 'aceptado'),
        supabase.from('project_external_authors').select('*').eq('project_id', project.id),
        supabase.from('project_variables').select('*').eq('project_id', project.id).order('position'),
        supabase.from('project_tasks').select('*').eq('project_id', project.id).order('due_date'),
        project.congress_id ? supabase.from('congresses').select('name, acronym').eq('id', project.congress_id).maybeSingle() : Promise.resolve({ data: null }),
      ])
      const authors = [
        ...((ms as Member[]) ?? []).map((m) => ({ n: name(m.user_id), o: m.author_order })),
        ...((ext as ExternalAuthor[]) ?? []).map((x) => ({ n: x.full_name, o: x.author_order })),
      ].filter((a) => a.n && a.o).sort((a, b) => a.o! - b.o!).map((a) => a.n)
      const congress = c as { name: string; acronym: string | null } | null
      const html = buildDocument(creating.template, {
        project, authors, variables: (vs as Variable[]) ?? [], tasks: (ts as Task[]) ?? [], congress: congress ? congress.acronym ?? congress.name : null,
      })
      const title = creating.title.trim()
      // Solo quien creó la carpeta puede escribir en ella con el permiso limitado de la app;
      // si no, el documento se crea en su Drive y se comparte con el equipo.
      let file
      let inFolder = !!project.drive_folder_id
      try {
        file = await createDoc(title, html, project.drive_folder_id)
      } catch (err) {
        const status = (err as { status?: number }).status
        if (!project.drive_folder_id || (status !== 404 && status !== 403)) throw err
        file = await createDoc(title, html)
        inFolder = false
      }
      if (!inFolder) await shareWith(file.id, await teamEmails())
      const { error } = await supabase.from('project_documents').insert({
        project_id: project.id, title, url: file.webViewLink, kind: 'documento', google_id: file.id,
      })
      if (error) throw error
      setCreating(null)
      toast(inFolder ? 'Documento creado en la carpeta' : 'Documento creado y compartido')
      load()
    } catch (err) {
      toast((err as Error).message)
    }
    setBusy('')
  }

  async function saveLink(e: FormEvent) {
    e.preventDefault()
    if (!linking) return
    const url = linking.url.trim()
    if (!/^https:\/\//.test(url)) return toast('El enlace debe iniciar con https://')
    if (linking.folder) {
      const { data, error } = await supabase.from('projects')
        .update({ drive_folder_id: folderId(url), drive_folder_url: url }).eq('id', project.id).select().single()
      if (error) return toast(error.message)
      onProject(data as Project)
      setLinking(null); toast('Carpeta vinculada')
      return
    }
    const { error } = await supabase.from('project_documents').insert({
      project_id: project.id, title: linking.title.trim(), url, kind: kindFromUrl(url),
    })
    if (error) return toast(error.message)
    setLinking(null); toast('Enlace agregado'); load()
  }

  async function remove(d: ProjectDocument) {
    if (!confirm('¿Quitar de la lista? El archivo seguirá en Google Drive.')) return
    await supabase.from('project_documents').delete().eq('id', d.id)
    load()
  }

  async function unlinkFolder() {
    if (!confirm('¿Desvincular la carpeta? Seguirá en Google Drive.')) return
    const { data } = await supabase.from('projects').update({ drive_folder_id: null, drive_folder_url: null }).eq('id', project.id).select().single()
    if (data) onProject(data as Project)
  }

  if (!docs) return <Skeleton h={64} n={3} />

  return (
    <>
      <div className="card flat row wrap folder-card" style={{ marginBottom: 22 }}>
        <span className="doc-icon"><Icon name="folder" /></span>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div className="strong">Carpeta del proyecto</div>
          <div className="small muted">
            {project.drive_folder_url ? 'Google Drive, compartida con los integrantes' : googleConfigured ? 'Crea una carpeta en Google Drive para el equipo' : 'Vincula una carpeta de Google Drive'}
          </div>
        </div>
        {project.drive_folder_url ? <>
          {manage && project.drive_folder_id && googleConfigured && (
            <button className="btn ghost sm" onClick={shareFolder} disabled={!!busy}>{busy === 'compartir' ? 'Compartiendo' : 'Compartir con el equipo'}</button>
          )}
          {manage && <button className="icon-btn" onClick={unlinkFolder} aria-label="Desvincular"><Icon name="x" /></button>}
          <a className="btn primary sm" href={project.drive_folder_url} target="_blank" rel="noreferrer">Abrir carpeta</a>
        </> : manage ? <>
          <button className="btn ghost sm" onClick={() => setLinking({ title: '', url: '', folder: true })}>Vincular existente</button>
          {googleConfigured && <button className="btn primary sm" onClick={makeFolder} disabled={!!busy}>{busy === 'carpeta' ? 'Creando' : 'Crear carpeta'}</button>}
        </> : <span className="small muted">Sin carpeta</span>}
      </div>

      <div className="section-head">
        <h2>Documentos</h2>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn ghost sm" onClick={() => setLinking({ title: '', url: '' })}><Icon name="link" />Enlace</button>
          {googleConfigured && (
            <button className="btn primary sm" onClick={() => setCreating({ template: 'protocolo', title: `Protocolo, ${project.title}` })}><Icon name="plus" />Nuevo documento</button>
          )}
        </div>
      </div>

      {docs.length === 0 ? <Empty icon="doc">Sin documentos</Empty> : (
        <div className="stack stagger">
          {docs.map((d) => (
            <div key={d.id} className="card row doc-row" style={{ padding: 14 }}>
              <span className="doc-icon"><Icon name={d.kind === 'carpeta' ? 'folder' : d.kind === 'enlace' ? 'link' : 'doc'} /></span>
              <a href={d.url} target="_blank" rel="noreferrer" style={{ flex: 1, minWidth: 0, color: 'inherit' }}>
                <div className="strong clamp">{d.title}</div>
                <div className="small muted">{[KIND_LABEL[d.kind], name(d.created_by), fmtDate(d.created_at.slice(0, 10))].filter(Boolean).join(', ')}</div>
              </a>
              {(manage || d.created_by === profile?.id) && (
                <button className="icon-btn" onClick={() => remove(d)} aria-label="Quitar"><Icon name="x" /></button>
              )}
            </div>
          ))}
        </div>
      )}

      {!googleConfigured && (
        <p className="small muted" style={{ marginTop: 18 }}>Para crear carpetas y documentos desde aquí, coordinación debe configurar Google Drive.</p>
      )}

      {creating && (
        <Modal title="Nuevo documento" onClose={() => setCreating(null)} footer={<>
          <button className="btn ghost" onClick={() => setCreating(null)}>Cancelar</button>
          <button className="btn primary" form="doc-form" disabled={!!busy || !creating.title.trim()}>{busy === 'documento' ? 'Creando' : 'Crear en Google Docs'}</button>
        </>}>
          <form id="doc-form" onSubmit={makeDoc} className="stack" style={{ gap: 14 }}>
            <div className="stack" style={{ gap: 6 }}>
              {TEMPLATES.map((t) => (
                <label key={t.id} className={`check option${creating.template === t.id ? ' on' : ''}`}>
                  <input type="radio" name="template" checked={creating.template === t.id}
                    onChange={() => setCreating({ template: t.id, title: t.id === 'blanco' ? project.title : `${t.label}, ${project.title}` })} />
                  <span><span className="strong">{t.label}</span><br /><span className="small muted">{t.hint}</span></span>
                </label>
              ))}
            </div>
            <Field label="Título" required>
              <input className="input" value={creating.title} onChange={(e) => setCreating({ ...creating, title: e.target.value })} />
            </Field>
            <p className="small muted">Se prellena con autores, diseño, variables y cronograma. {project.drive_folder_id ? 'Se guarda en la carpeta del proyecto.' : 'Se comparte con los integrantes.'}</p>
          </form>
        </Modal>
      )}

      {linking && (
        <Modal title={linking.folder ? 'Vincular carpeta' : 'Agregar enlace'} onClose={() => setLinking(null)} footer={<>
          <button className="btn ghost" onClick={() => setLinking(null)}>Cancelar</button>
          <button className="btn primary" form="link-form" disabled={!linking.url.trim() || (!linking.folder && !linking.title.trim())}>Guardar</button>
        </>}>
          <form id="link-form" onSubmit={saveLink} className="form-grid">
            {!linking.folder && (
              <Field label="Título" required full>
                <input className="input" value={linking.title} onChange={(e) => setLinking({ ...linking, title: e.target.value })} autoFocus />
              </Field>
            )}
            <Field label="Enlace" required full hint={linking.folder ? 'Enlace de la carpeta de Google Drive' : 'Google Docs, Drive u otro sitio'}>
              <input className="input" type="url" value={linking.url} onChange={(e) => setLinking({ ...linking, url: e.target.value })} placeholder="https://" autoFocus={linking.folder} />
            </Field>
          </form>
        </Modal>
      )}
    </>
  )
}
