import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { myMemberships, projectsByIds } from '../lib/data'
import { usePrograms, isIn } from '../lib/programs'
import { kindFromUrl } from '../lib/google'
import { useRoom, usePresence } from '../lib/presence'
import { useDirectory } from '../lib/directory'
import { fmtDate, initials } from '../lib/format'
import type { DocumentKind, Project, ProjectDocument, SharedDoc } from '../lib/types'
import { Empty, Field, Modal, Segmented, Skeleton, useToast } from '../components/ui'
import { Icon } from '../components/Icon'
import DocsList from '../components/docs/DocsList'
import Rename from '../components/Rename'

const NEW = [
  { kind: 'documento' as const, label: 'Documento', icon: 'doc', url: 'https://docs.google.com/document/create' },
  { kind: 'hoja' as const, label: 'Hoja de cálculo', icon: 'sheet', url: 'https://docs.google.com/spreadsheets/create' },
  { kind: 'presentacion' as const, label: 'Presentación', icon: 'slides', url: 'https://docs.google.com/presentation/create' },
]
const KIND_ICON: Record<DocumentKind, string> = { carpeta: 'folder', documento: 'doc', hoja: 'sheet', presentacion: 'slides', pdf: 'doc', enlace: 'link' }
const KIND_LABEL: Record<DocumentKind, string> = { carpeta: 'Carpeta', documento: 'Documento', hoja: 'Hoja', presentacion: 'Presentación', pdf: 'PDF', enlace: 'Enlace' }

interface Item { id: string; title: string; url: string; kind: DocumentKind; where: string; whereLink?: string; created_at: string; by: string | null; table: 'shared_docs' | 'project_documents' }

/** Todos los archivos de Google del usuario: los de sus proyectos y los compartidos con sus programas. */
export default function Documents() {
  const { profile } = useAuth()
  const toast = useToast()
  const people = useDirectory()
  const { items: programsOrNull } = usePrograms(profile?.id)
  const programs = programsOrNull ?? []
  const [params, setParams] = useSearchParams()
  const [projects, setProjects] = useState<Project[]>([])
  const [items, setItems] = useState<Item[] | null>(null)
  const [filter, setFilter] = useState<'todo' | DocumentKind>('todo')
  const [adding, setAdding] = useState<{ kind: DocumentKind; title: string; url: string; target: string } | null>(null)
  const open = params.get('ver')
  const [tab, setTab] = useState<'plataforma' | 'google'>(() => (localStorage.getItem('docs-tab') as 'google' | null) ?? 'plataforma')
  const pickTab = (t: 'plataforma' | 'google') => { setTab(t); localStorage.setItem('docs-tab', t) }

  const myPrograms = programs.filter(isIn)

  const load = async () => {
    if (!profile) return
    const ms = await myMemberships(profile.id)
    const ps = await projectsByIds(ms.filter((m) => m.status === 'aceptado').map((m) => m.project_id))
    setProjects(ps)
    const [{ data: pd }, { data: sd }] = await Promise.all([
      ps.length ? supabase.from('project_documents').select('*').in('project_id', ps.map((p) => p.id)) : Promise.resolve({ data: [] }),
      supabase.from('shared_docs').select('*'),
    ])
    const progName = (id: string | null) => programs.find((p) => p.id === id)?.name
    setItems([
      ...((pd as ProjectDocument[]) ?? []).map((d) => {
        const p = ps.find((x) => x.id === d.project_id)
        return { id: d.id, title: d.title, url: d.url, kind: d.kind, where: p?.title ?? 'Proyecto', whereLink: `/proyectos/${d.project_id}?tab=documentos`, created_at: d.created_at, by: d.created_by, table: 'project_documents' as const }
      }),
      ...((sd as SharedDoc[]) ?? []).map((d) => ({ id: d.id, title: d.title, url: d.url, kind: d.kind, where: d.program_id ? progName(d.program_id) ?? 'Programa' : 'Personal', whereLink: d.program_id ? `/comunidad/${d.program_id}` : undefined, created_at: d.created_at, by: d.user_id, table: 'shared_docs' as const })),
    ].sort((a, b) => b.created_at.localeCompare(a.created_at)))
  }
  useEffect(() => { load() }, [profile?.id, programs.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const shown = (items ?? []).filter((i) => filter === 'todo' || i.kind === filter)
  const viewing = items?.find((i) => i.id === open)

  const startNew = (n: typeof NEW[number]) => {
    window.open(n.url, '_blank', 'noopener')
    setAdding({ kind: n.kind, title: '', url: '', target: '' })
  }

  const save = async () => {
    if (!adding) return
    const url = adding.url.trim()
    if (!/^https:\/\//.test(url)) { toast('Pega el enlace completo (https)'); return }
    const kind = kindFromUrl(url) === 'enlace' ? adding.kind : kindFromUrl(url)
    const title = adding.title.trim() || 'Sin título'
    const [type, id] = adding.target.split(':')
    const { error } = type === 'proyecto'
      ? await supabase.from('project_documents').insert({ project_id: id, title, url, kind })
      : await supabase.from('shared_docs').insert({ title, url, kind, program_id: type === 'programa' ? id : null })
    if (error) { toast(error.message); return }
    setAdding(null); load()
  }

  const remove = async (i: Item) => {
    if (!confirm('¿Quitar este archivo de la lista? El archivo sigue en Google Drive.')) return
    await supabase.from(i.table).delete().eq('id', i.id)
    load()
  }

  if (viewing) return <Viewer item={viewing} onClose={() => setParams({})} />

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Espacio de trabajo</div>
          <h1>Documentos</h1>
          <p className="muted small" style={{ marginTop: 6 }}>{tab === 'plataforma' ? 'Escribe aquí mismo con tu equipo, en tiempo real, con citas y bibliografía automáticas.' : 'Enlaces a archivos de Google de tus proyectos y programas.'}</p>
        </div>
        <Segmented value={tab} options={[{ value: 'plataforma', label: 'En la plataforma' }, { value: 'google', label: 'Enlaces de Google' }]} onChange={pickTab} />
      </div>
      {tab === 'plataforma' ? <DocsList all projects={projects} /> : <>
      <div className="row wrap" style={{ marginBottom: 14 }}>
          {NEW.map((n) => <button key={n.kind} className="btn ghost" onClick={() => startNew(n)}><Icon name={n.icon} />{n.label}</button>)}
          <button className="btn quiet" onClick={() => setAdding({ kind: 'enlace', title: '', url: '', target: '' })}><Icon name="link" />Enlace</button>
      </div>
      <div className="chips" style={{ marginBottom: 16 }}>
        {(['todo', 'documento', 'hoja', 'presentacion', 'carpeta', 'pdf', 'enlace'] as const).map((k) => (
          <button key={k} className={`chip${filter === k ? ' on' : ''}`} onClick={() => setFilter(k)}>{k === 'todo' ? 'Todo' : KIND_LABEL[k]}</button>
        ))}
      </div>
      {!items ? <Skeleton n={4} h={52} /> : !shown.length ? <Empty icon="doc">Sin documentos. Crea uno nuevo o agrega el enlace de un archivo de Drive.</Empty> : (
        <div className="list">
          {shown.map((i) => (
            <div key={`${i.table}${i.id}`} className="list-row">
              <button className="doc-open" onClick={() => setParams({ ver: i.id })}>
                <span className={`doc-icon k-${i.kind}`}><Icon name={KIND_ICON[i.kind]} /></span>
                <span style={{ minWidth: 0 }}>
                  <span className="strong clamp">{i.title}</span>
                  <span className="tiny muted">{KIND_LABEL[i.kind]}, {i.where}, {people.find((p) => p.id === i.by)?.full_name ?? ''} {fmtDate(i.created_at, { day: 'numeric', month: 'short' })}</span>
                </span>
              </button>
              <div className="row" style={{ gap: 4 }}>
                <a className="btn quiet sm" href={i.url} target="_blank" rel="noreferrer">Abrir en Google</a>
                {i.by === profile?.id && <Rename table={i.table} id={i.id} value={i.title} what="nombre del documento" className="icon-btn sm" onDone={load} />}
                {i.by === profile?.id && <button className="icon-btn sm" aria-label="Quitar" onClick={() => remove(i)}><Icon name="trash" /></button>}
              </div>
            </div>
          ))}
        </div>
      )}
      </>}

      {adding && (
        <Modal title={adding.kind === 'enlace' ? 'Agregar enlace' : `Nuevo ${KIND_LABEL[adding.kind].toLowerCase()}`} onClose={() => setAdding(null)}
          footer={<><button className="btn ghost" onClick={() => setAdding(null)}>Cancelar</button><button className="btn primary" disabled={!adding.url.trim()} onClick={save}>Guardar</button></>}>
          {adding.kind !== 'enlace' && <p className="small muted" style={{ marginBottom: 12 }}>Se abrió Google en otra pestaña. Ponle nombre, comparte con tu equipo desde Google (Compartir) y pega aquí el enlace.</p>}
          <Field label="Enlace" full><input className="input" autoFocus value={adding.url} onChange={(e) => setAdding({ ...adding, url: e.target.value })} placeholder="https://docs.google.com/..." /></Field>
          <Field label="Título" full><input className="input" value={adding.title} onChange={(e) => setAdding({ ...adding, title: e.target.value })} /></Field>
          <Field label="Guardar en" full>
            <select className="select" value={adding.target} onChange={(e) => setAdding({ ...adding, target: e.target.value })}>
              <option value="">Solo para mí</option>
              {myPrograms.length > 0 && <optgroup label="Programas">{myPrograms.map((p) => <option key={p.id} value={`programa:${p.id}`}>{p.name}</option>)}</optgroup>}
              {projects.length > 0 && <optgroup label="Proyectos">{projects.map((p) => <option key={p.id} value={`proyecto:${p.id}`}>{p.title}</option>)}</optgroup>}
            </select>
          </Field>
        </Modal>
      )}
    </>
  )
}

/** Convierte un enlace de Google en uno que se pueda incrustar. */
function embedUrl(url: string, kind: DocumentKind, mode: 'editar' | 'vista') {
  const id = url.match(/\/d\/([\w-]+)/)?.[1]
  const folder = url.match(/\/folders\/([\w-]+)/)?.[1]
  if (folder) return `https://drive.google.com/embeddedfolderview?id=${folder}#list`
  if (!id) return url
  const base = kind === 'hoja' ? 'spreadsheets' : kind === 'presentacion' ? 'presentation' : kind === 'documento' ? 'document' : 'file'
  if (base === 'file') return `https://drive.google.com/file/d/${id}/preview`
  return mode === 'editar' ? `https://docs.google.com/${base}/d/${id}/edit?rm=minimal` : `https://docs.google.com/${base}/d/${id}/preview`
}

function Viewer({ item, onClose }: { item: Item; onClose: () => void }) {
  const { profile } = useAuth()
  const people = useDirectory()
  const { statusOf } = usePresence()
  const here = useRoom(`doc-${item.id}`, profile?.id)
  const [mode, setMode] = useState<'editar' | 'vista'>('editar')
  const src = useMemo(() => embedUrl(item.url, item.kind, mode), [item, mode])
  const name = (id: string) => people.find((p) => p.id === id)?.full_name ?? 'Alguien'

  return (
    <div className="viewer">
      <div className="viewer-bar">
        <button className="back" onClick={onClose} style={{ margin: 0 }}><Icon name="back" />Documentos</button>
        <div className="strong clamp" style={{ flex: 1 }}>{item.title}</div>
        <div className="here" title={here.map(name).join(', ')}>
          {here.slice(0, 5).map((id) => <span key={id} className="avatar xs" title={`${name(id)}, ${statusOf(id).label}`}>{initials(name(id))}</span>)}
          <span className="tiny muted">{here.length ? `${here.length === 1 ? name(here[0]).split(' ')[0] + ' está' : here.length + ' personas están'} viendo ahora` : 'Solo tú'}</span>
        </div>
        {item.kind !== 'carpeta' && item.kind !== 'pdf' && item.kind !== 'enlace' && (
          <select className="select sm" value={mode} onChange={(e) => setMode(e.target.value as 'editar' | 'vista')}><option value="editar">Editar</option><option value="vista">Vista previa</option></select>
        )}
        <a className="btn primary sm" href={item.url} target="_blank" rel="noreferrer">Abrir en Google</a>
        {item.whereLink && <Link className="btn quiet sm" to={item.whereLink}>{item.where}</Link>}
      </div>
      {item.kind === 'enlace' && !/google\.com/.test(item.url) ? (
        <Empty icon="link">Este enlace no se puede mostrar dentro de la plataforma. <a href={item.url} target="_blank" rel="noreferrer">Abrirlo</a></Empty>
      ) : (
        <iframe className="viewer-frame" src={src} title={item.title} allow="clipboard-read; clipboard-write; fullscreen" />
      )}
      <p className="tiny muted" style={{ marginTop: 8 }}>Si Google pide iniciar sesión o no carga, usa Abrir en Google. Los cambios se guardan en Drive y los ve todo el equipo en tiempo real.</p>
    </div>
  )
}
