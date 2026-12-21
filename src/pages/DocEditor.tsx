import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import * as Y from 'yjs'
import { useEditor, EditorContent, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Collaboration from '@tiptap/extension-collaboration'
import CollaborationCaret from '@tiptap/extension-collaboration-caret'
import { TableKit } from '@tiptap/extension-table'
import TextAlign from '@tiptap/extension-text-align'
import Subscript from '@tiptap/extension-subscript'
import Superscript from '@tiptap/extension-superscript'
import { Placeholder } from '@tiptap/extensions'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { ia } from '../lib/ia'
import { SupabaseProvider, type SyncState } from '../lib/collab'
import { JOURNALS, STYLES, formatRef, stripHtml, orderFor, type Ref, type StyleKey } from '../lib/refs'
import { fmtDate, initials } from '../lib/format'
import { canManage } from '../lib/data'
import type { Member, Project } from '../lib/types'
import { Bibliography, Citation, CitationPainter, citeKey, citeStore, plainText, resolve } from '../components/docs/citations'
import { exportDocx } from '../components/docs/exportDocx'
import { DOC_KIND_LABEL } from '../components/docs/DocsList'
import RefManager from '../components/refs/RefManager'
import { Empty, Field, Modal, Skeleton, useToast } from '../components/ui'
import { Icon } from '../components/Icon'
import CaptureTools from '../components/capture/CaptureTools'

interface DocRow {
  id: string
  owner_id: string
  project_id: string | null
  program_id: string | null
  title: string
  kind: string
  ref_style: string | null
  seed_html: string
  created_at: string
  updated_at: string
}

interface Peer { id: number; name: string; color: string }

const COLORS = ['#1B4F7E', '#2f6b4a', '#7a4f9a', '#9A7440', '#1f7a7a', '#8a3b5c', '#4a5d23', '#5b6b7d']
const colorFor = (id: string) => COLORS[[...id].reduce((a, c) => a + c.charCodeAt(0), 0) % COLORS.length]

/** Estilo base (para el formato) a partir del estilo guardado, que puede ser de una revista. */
export function baseStyle(v: string | null): StyleKey {
  if (!v) return 'vancouver'
  if (STYLES.some((s) => s.value === v)) return v as StyleKey
  return (JOURNALS.find((j) => `revista:${j.name}` === v)?.style ?? 'vancouver') as StyleKey
}

const QUICK = [
  'Introducción con antecedentes, vacío de conocimiento y objetivo',
  'Material y métodos según el diseño del estudio',
  'Resumen estructurado de 250 palabras',
  'Discusión: comparación con la literatura, fortalezas y limitaciones',
  'Justificación del protocolo',
  'Criterios de inclusión, exclusión y eliminación',
]

export default function DocEditor() {
  const { id } = useParams()
  const { profile, isCoordinator } = useAuth()
  const [doc, setDoc] = useState<DocRow | null | undefined>(undefined)
  const [project, setProject] = useState<Project | null>(null)
  const [membership, setMembership] = useState<Member | null>(null)

  useEffect(() => {
    if (!id) return
    supabase.from('docs').select('*').eq('id', id).maybeSingle().then(async ({ data }) => {
      const d = data as DocRow | null
      setDoc(d)
      if (d?.project_id && profile) {
        const [{ data: p }, { data: m }] = await Promise.all([
          supabase.from('projects').select('*').eq('id', d.project_id).maybeSingle(),
          supabase.from('project_members').select('*').eq('project_id', d.project_id).eq('user_id', profile.id).maybeSingle(),
        ])
        setProject(p as Project | null)
        setMembership(m as Member | null)
      }
    })
  }, [id, profile])

  if (doc === undefined || !profile) return <div className="page"><Skeleton n={3} /></div>
  if (!doc) return <div className="page"><Empty icon="doc">No encontramos este documento o no tienes acceso.</Empty></div>
  const manage = doc.owner_id === profile.id || (project ? canManage(project, profile.id, isCoordinator, membership) : false)
  return <Workspace key={doc.id} doc={doc} setDoc={setDoc} project={project} manage={manage} me={{ id: profile.id, name: profile.full_name }} />
}

function Workspace({ doc, setDoc, project, manage, me }: {
  doc: DocRow; setDoc: (d: DocRow) => void; project: Project | null; manage: boolean; me: { id: string; name: string }
}) {
  const toast = useToast()
  const navigate = useNavigate()
  const ydoc = useMemo(() => new Y.Doc(), [])
  const provider = useMemo(() => new SupabaseProvider(doc.id, ydoc), [doc.id, ydoc])
  const [sync, setSync] = useState<SyncState>('cargando')
  const [ready, setReady] = useState(false)
  const [peers, setPeers] = useState<Peer[]>([])
  const [title, setTitle] = useState(doc.title)
  const [refs, setRefs] = useState<Ref[]>([])
  const [style, setStyle] = useState<string | null>(doc.ref_style)
  const [panel, setPanel] = useState<null | 'citar' | 'redactar'>(null)
  const [askStyle, setAskStyle] = useState<null | 'citar' | 'cambiar'>(null)
  const [manageRefs, setManageRefs] = useState(false)
  const [words, setWords] = useState(0)
  const [, force] = useState(0)
  const dirty = useRef(false)
  const started = useRef(false)
  const closing = useRef<number | undefined>(undefined)
  const myColor = colorFor(me.id)

  const base = baseStyle(style)
  citeStore.style = base
  citeStore.refs = new Map(refs.map((r) => [r.id, r]))

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ undoRedo: false, link: { openOnClick: false, autolink: true } }),
      Collaboration.configure({ document: ydoc }),
      CollaborationCaret.configure({ provider, user: { name: me.name.split(' ')[0], color: myColor } }),
      TableKit.configure({ table: { resizable: false } }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Subscript, Superscript,
      Placeholder.configure({ placeholder: 'Escribe aquí. Usa Citar para insertar referencias.' }),
      Citation, Bibliography, CitationPainter,
    ],
    editorProps: { attributes: { class: 'doc-body', spellcheck: 'true', lang: 'es-MX' } },
    onTransaction: () => force((n) => n + 1),
  }, [ydoc, provider])

  // Conexión, siembra inicial y presencia.
  useEffect(() => {
    if (!editor) return
    provider.onState = setSync
    provider.onReady = (empty) => {
      if (empty && doc.seed_html && doc.owner_id === me.id) editor.commands.setContent(doc.seed_html)
      setReady(true)
      setWords(countWords(editor))
    }
    provider.onLocalChange = () => { dirty.current = true }
    const aw = provider.awareness
    const onAw = () => {
      const list: Peer[] = []
      aw.getStates().forEach((s, cid) => {
        const u = (s as { user?: { name: string; color: string } }).user
        if (u && cid !== ydoc.clientID) list.push({ id: cid, name: u.name, color: u.color })
      })
      setPeers(list)
    }
    aw.on('change', onAw)
    // En modo estricto React desmonta y vuelve a montar: el cierre se aplaza y se cancela si regresa.
    window.clearTimeout(closing.current)
    if (!started.current) { started.current = true; provider.connect() }
    return () => {
      aw.off('change', onAw)
      closing.current = window.setTimeout(() => { provider.destroy(); ydoc.destroy() }, 50)
    }
  }, [editor]) // eslint-disable-line react-hooks/exhaustive-deps

  // Referencias del proyecto (o personales) y cambios de título o estilo hechos por otros.
  const loadRefs = async () => {
    let q = supabase.from('refs').select('*')
    q = doc.project_id ? q.eq('project_id', doc.project_id) : q.is('project_id', null).is('topic_id', null)
    const { data } = await q.order('position').order('created_at')
    setRefs((data as Ref[]) ?? [])
  }
  useEffect(() => {
    loadRefs()
    const ch = supabase.channel(`doc-row-${doc.id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'docs', filter: `id=eq.${doc.id}` }, (p) => {
        const row = p.new as DocRow
        setStyle(row.ref_style)
        setTitle((t) => (document.activeElement?.classList.contains('doc-title') ? t : row.title))
      })
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [doc.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Repinta citas cuando cambian referencias o estilo.
  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(citeKey, true))
  }, [editor, refs, base])

  // Guarda un respaldo en HTML y el conteo de palabras unos segundos después de escribir.
  useEffect(() => {
    if (!editor) return
    const t = window.setInterval(async () => {
      if (!dirty.current) return
      dirty.current = false
      const w = countWords(editor)
      setWords(w)
      await supabase.from('docs').update({ snapshot: editor.getHTML().slice(0, 390000), words: w }).eq('id', doc.id)
    }, 6000)
    return () => window.clearInterval(t)
  }, [editor, doc.id])

  const saveTitle = async () => {
    const t = title.trim() || 'Documento sin título'
    if (t === doc.title) return
    const { error } = await supabase.from('docs').update({ title: t }).eq('id', doc.id)
    if (error) toast(error.message); else setDoc({ ...doc, title: t })
  }

  const pickStyle = async (v: string) => {
    setStyle(v)
    await supabase.from('docs').update({ ref_style: v }).eq('id', doc.id)
    if (project && manage) await supabase.from('projects').update({ ref_style: v }).eq('id', project.id)
    const next = askStyle
    setAskStyle(null)
    if (next === 'citar') setPanel('citar')
  }

  const openCite = () => {
    if (!style) { setAskStyle('citar'); return }
    setPanel(panel === 'citar' ? null : 'citar')
  }

  const insertCitation = (ids: string[]) => {
    if (!editor || !ids.length) return
    const chain = editor.chain().focus().insertContent({ type: 'citation', attrs: { ids: ids.join(',') } })
    chain.run()
    ensureBibliography(editor)
    setPanel(null)
  }

  const importWord = async (file: File) => {
    if (!editor) return
    try {
      const mammoth = await import('mammoth')
      const { value } = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() })
      editor.chain().focus().insertContent(value).run()
      toast('Documento de Word importado')
    } catch {
      toast('No se pudo leer el archivo de Word (.docx)')
    }
  }

  const remove = async () => {
    if (!confirm('¿Eliminar este documento para todo el equipo? Se puede restaurar en Eliminados durante 30 días.')) return
    const { error } = await supabase.from('docs').delete().eq('id', doc.id)
    if (error) { toast(error.message); return }
    navigate(doc.project_id ? `/proyectos/${doc.project_id}?tab=documentos` : '/documentos')
  }

  const copyAll = async () => {
    if (!editor) return
    const html = editor.getHTML()
    const text = plainText(editor.state.doc)
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })])
    } catch { await navigator.clipboard.writeText(text) }
    toast('Documento copiado')
  }

  const back = doc.project_id ? `/proyectos/${doc.project_id}?tab=documentos` : '/documentos'
  const cited = editor ? resolve(editor.state.doc).order.length : 0

  return (
    <div className="page doc-page-wrap">
      <div className="doc-top">
        <Link to={back} className="btn ghost sm"><Icon name="back" /> {project ? project.title : 'Documentos'}</Link>
        <div className="doc-meta">
          <span className={`sync ${sync.replace(' ', '-')}`}>{sync === 'cargando' ? 'Cargando' : sync === 'guardando' ? 'Guardando' : sync === 'guardado' ? 'Guardado' : 'Sin conexión, se reintenta'}</span>
          <span className="peers" aria-label="Quién está editando">
            <span className="avatar stacked" style={{ background: myColor, color: '#fff' }} title={`${me.name} (tú)`}>{initials(me.name)}</span>
            {peers.map((p) => <span key={p.id} className="avatar stacked" style={{ background: p.color, color: '#fff' }} title={p.name}>{initials(p.name)}</span>)}
          </span>
        </div>
      </div>

      <input className="doc-title" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={saveTitle} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} aria-label="Título del documento" />
      <p className="muted small doc-sub">{DOC_KIND_LABEL[doc.kind] ?? 'Documento'}, {words} palabras, creado {fmtDate(doc.created_at.slice(0, 10))}{peers.length ? `, ${peers.length + 1} personas editando` : ''}</p>

      {editor && <Toolbar editor={editor} onCite={openCite} onDraft={() => setPanel(panel === 'redactar' ? null : 'redactar')} onWord={importWord}
        onExportDocx={() => exportDocx(editor.state.doc, title)} onPrint={() => window.print()} onCopy={copyAll}
        onStyle={() => setAskStyle('cambiar')} styleLabel={style ? STYLES.find((s) => s.value === style)?.label ?? style.replace('revista:', '') : 'Sin estilo'}
        onRemove={manage ? remove : undefined} />}

      <div className={`doc-layout${panel ? ' with-panel' : ''}`}>
        <div className="doc-paper">
          {!ready && <Skeleton n={3} />}
          <EditorContent editor={editor} className={ready ? '' : 'hidden'} />
        </div>
        {panel === 'citar' && (
          <CitePanel refs={refs} style={base} cited={editor ? resolve(editor.state.doc).order : []} onInsert={insertCitation}
            onManage={() => setManageRefs(true)} onClose={() => setPanel(null)} />
        )}
        {panel === 'redactar' && editor && (
          <DraftPanel editor={editor} doc={doc} title={title} refs={refs} style={base} onClose={() => setPanel(null)} onNeedStyle={() => !style && setAskStyle('cambiar')} />
        )}
      </div>
      <p className="muted small doc-foot">{cited ? `${cited} referencias citadas. ` : ''}Los cambios se guardan solos y los ve todo el equipo al momento.</p>

      {askStyle && (
        <Modal title="Estilo de la bibliografía" onClose={() => setAskStyle(null)}>
          <p className="muted small">Elige cómo se citan y ordenan las referencias. Puedes cambiarlo después: las citas y la bibliografía se reacomodan solas.</p>
          <div className="choice-list">
            {STYLES.map((s) => (
              <button key={s.value} className={`choice${style === s.value ? ' on' : ''}`} onClick={() => pickStyle(s.value)}>
                <span className="strong">{s.label}</span><span className="muted small"> {s.numbered ? 'Numerado por orden de aparición' : 'Autor y año, orden alfabético'}</span>
              </button>
            ))}
          </div>
          <Field label="O el de una revista">
            <select className="select" value="" onChange={(e) => e.target.value && pickStyle(`revista:${e.target.value}`)}>
              <option value="">Elegir revista</option>
              {JOURNALS.map((j) => <option key={j.name} value={j.name}>{j.name}</option>)}
            </select>
          </Field>
        </Modal>
      )}

      {manageRefs && (
        <Modal title="Referencias" wide onClose={() => { setManageRefs(false); loadRefs() }}>
          <RefManager scope={doc.project_id ? { project_id: doc.project_id } : null} canEdit initialStyle={style} onStyle={(v) => setStyle(v)} />
        </Modal>
      )}
    </div>
  )
}

function countWords(editor: Editor) {
  const t = plainText(editor.state.doc)
  return t ? t.split(/\s+/).filter(Boolean).length : 0
}

function ensureBibliography(editor: Editor) {
  let has = false
  editor.state.doc.descendants((n) => { if (n.type.name === 'bibliography') has = true; return !has })
  if (has) return
  const end = editor.state.doc.content.size
  editor.chain().insertContentAt(end, [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Referencias' }] }, { type: 'bibliography' }]).run()
}

// Barra de herramientas ------------------------------------------------------------------

function Toolbar({ editor, onCite, onDraft, onWord, onExportDocx, onPrint, onCopy, onStyle, styleLabel, onRemove }: {
  editor: Editor; onCite: () => void; onDraft: () => void; onWord: (f: File) => void; onExportDocx: () => void; onPrint: () => void
  onCopy: () => void; onStyle: () => void; styleLabel: string; onRemove?: () => void
}) {
  const file = useRef<HTMLInputElement>(null)
  const [more, setMore] = useState(false)
  const block = editor.isActive('heading', { level: 1 }) ? 'h1' : editor.isActive('heading', { level: 2 }) ? 'h2' : editor.isActive('heading', { level: 3 }) ? 'h3' : 'p'
  const setBlock = (v: string) => {
    const c = editor.chain().focus()
    if (v === 'p') c.setParagraph().run()
    else c.setHeading({ level: Number(v[1]) as 1 | 2 | 3 }).run()
  }
  const B = ({ icon, label, on, run, disabled }: { icon: string; label: string; on?: boolean; run: () => void; disabled?: boolean }) => (
    <button type="button" className={`tb${on ? ' on' : ''}`} title={label} aria-label={label} aria-pressed={on} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={run}>
      <Icon name={icon} />
    </button>
  )
  const link = () => {
    const prev = editor.getAttributes('link').href as string | undefined
    const url = prompt('Dirección del enlace (https://...)', prev ?? 'https://')
    if (url === null) return
    if (!url || url === 'https://') editor.chain().focus().unsetLink().run()
    else if (/^https?:\/\//.test(url)) editor.chain().focus().setLink({ href: url }).run()
  }
  const inTable = editor.isActive('table')
  return (
    <div className="doc-toolbar" role="toolbar" aria-label="Formato">
      <B icon="undo" label="Deshacer" run={() => editor.chain().focus().undo().run()} disabled={!editor.can().undo()} />
      <B icon="redo" label="Rehacer" run={() => editor.chain().focus().redo().run()} disabled={!editor.can().redo()} />
      <span className="tb-sep" />
      <select className="select sm tb-block" value={block} onChange={(e) => setBlock(e.target.value)} aria-label="Estilo de párrafo">
        <option value="p">Texto normal</option>
        <option value="h1">Título</option>
        <option value="h2">Encabezado 1</option>
        <option value="h3">Encabezado 2</option>
      </select>
      <span className="tb-sep" />
      <B icon="bold" label="Negritas" on={editor.isActive('bold')} run={() => editor.chain().focus().toggleBold().run()} />
      <B icon="italic" label="Cursivas" on={editor.isActive('italic')} run={() => editor.chain().focus().toggleItalic().run()} />
      <B icon="underline" label="Subrayado" on={editor.isActive('underline')} run={() => editor.chain().focus().toggleUnderline().run()} />
      <B icon="strike" label="Tachado" on={editor.isActive('strike')} run={() => editor.chain().focus().toggleStrike().run()} />
      <B icon="sup" label="Superíndice" on={editor.isActive('superscript')} run={() => editor.chain().focus().toggleSuperscript().run()} />
      <B icon="link" label="Enlace" on={editor.isActive('link')} run={link} />
      <span className="tb-sep" />
      <B icon="listbullet" label="Lista" on={editor.isActive('bulletList')} run={() => editor.chain().focus().toggleBulletList().run()} />
      <B icon="listnum" label="Lista numerada" on={editor.isActive('orderedList')} run={() => editor.chain().focus().toggleOrderedList().run()} />
      <B icon="alignleft" label="Alinear a la izquierda" on={editor.isActive({ textAlign: 'left' })} run={() => editor.chain().focus().setTextAlign('left').run()} />
      <B icon="aligncenter" label="Centrar" on={editor.isActive({ textAlign: 'center' })} run={() => editor.chain().focus().setTextAlign('center').run()} />
      <B icon="alignjustify" label="Justificar" on={editor.isActive({ textAlign: 'justify' })} run={() => editor.chain().focus().setTextAlign('justify').run()} />
      <B icon="table" label="Insertar tabla" on={inTable} run={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} />
      <B icon="blockquote" label="Cita textual" on={editor.isActive('blockquote')} run={() => editor.chain().focus().toggleBlockquote().run()} />
      <B icon="hr" label="Línea" run={() => editor.chain().focus().setHorizontalRule().run()} />
      <span className="tb-sep" />
      <button type="button" className="btn sm" onMouseDown={(e) => e.preventDefault()} onClick={onCite}><Icon name="cite" /> Citar</button>
      <button type="button" className="btn sm" onMouseDown={(e) => e.preventDefault()} onClick={onDraft}><Icon name="pen" /> Redactar</button>
      <span onMouseDown={(e) => e.preventDefault()}><CaptureTools onText={(t) => editor.chain().focus().insertContent(`${t} `).run()} /></span>
      <span className="grow" />
      <div className="tb-more">
        <button type="button" className="btn sm ghost" onClick={() => setMore(!more)} aria-expanded={more}>Archivo <Icon name="chevron" /></button>
        {more && (
          <div className="tb-menu" onClick={() => setMore(false)}>
            <button onClick={onExportDocx}><Icon name="word" /> Descargar Word</button>
            <button onClick={onPrint}><Icon name="doc" /> Imprimir o guardar PDF</button>
            <button onClick={onCopy}><Icon name="copy" /> Copiar todo</button>
            <button onClick={() => file.current?.click()}><Icon name="upload" /> Importar Word</button>
            <button onClick={onStyle}><Icon name="cite" /> Estilo: {styleLabel}</button>
            {onRemove && <button className="danger" onClick={onRemove}><Icon name="trash" /> Eliminar documento</button>}
          </div>
        )}
      </div>
      {inTable && (
        <div className="tb-row">
          <button className="btn sm ghost" onClick={() => editor.chain().focus().addRowAfter().run()}>Fila abajo</button>
          <button className="btn sm ghost" onClick={() => editor.chain().focus().addColumnAfter().run()}>Columna a la derecha</button>
          <button className="btn sm ghost" onClick={() => editor.chain().focus().deleteRow().run()}>Quitar fila</button>
          <button className="btn sm ghost" onClick={() => editor.chain().focus().deleteColumn().run()}>Quitar columna</button>
          <button className="btn sm ghost" onClick={() => editor.chain().focus().deleteTable().run()}>Quitar tabla</button>
        </div>
      )}
      <input ref={file} type="file" hidden accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onWord(f) }} />
    </div>
  )
}

// Panel para citar ------------------------------------------------------------------------

function CitePanel({ refs, style, cited, onInsert, onManage, onClose }: {
  refs: Ref[]; style: StyleKey; cited: string[]; onInsert: (ids: string[]) => void; onManage: () => void; onClose: () => void
}) {
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<string[]>([])
  const list = orderFor(refs, style).filter((r) => !q.trim() || `${r.title} ${r.authors.map((a) => a.family).join(' ')} ${r.year ?? ''}`.toLowerCase().includes(q.toLowerCase()))
  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]))
  return (
    <aside className="doc-panel">
      <div className="doc-panel-head">
        <h3>Citar</h3>
        <button className="icon-btn" onClick={onClose} aria-label="Cerrar"><Icon name="x" /></button>
      </div>
      <p className="muted small">Elige una o varias y se insertan donde está el cursor. Si borras el texto, la numeración se ajusta sola.</p>
      <input className="input" placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="cite-list">
        {!refs.length && <p className="muted small">Aún no hay referencias. Agrégalas por DOI, PMID o PubMed.</p>}
        {list.map((r) => (
          <label key={r.id} className={`cite-item${sel.includes(r.id) ? ' on' : ''}`}>
            <input type="checkbox" checked={sel.includes(r.id)} onChange={() => toggle(r.id)} />
            <span>
              <span className="small" dangerouslySetInnerHTML={{ __html: formatRef(r, style) }} />
              {cited.includes(r.id) && <span className="chip ok">Citada</span>}
            </span>
          </label>
        ))}
      </div>
      <div className="row gap">
        <button className="btn primary sm" disabled={!sel.length} onClick={() => onInsert(sel)}>Insertar cita</button>
        <button className="btn ghost sm" onClick={onManage}><Icon name="plus" /> Agregar referencias</button>
      </div>
    </aside>
  )
}

// Panel para redactar con IA --------------------------------------------------------------

interface Block { type: 'h2' | 'h3' | 'p' | 'li' | 'ol'; text: string }

function DraftPanel({ editor, doc, title, refs, style, onClose, onNeedStyle }: {
  editor: Editor; doc: DocRow; title: string; refs: Ref[]; style: StyleKey; onClose: () => void; onNeedStyle: () => void
}) {
  const toast = useToast()
  const [instruction, setInstruction] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ blocks: Block[]; note: string } | null>(null)
  const ordered = orderFor(refs, style)

  const run = async () => {
    setBusy(true)
    setResult(null)
    const { data, error } = await ia<{ blocks: Block[]; note: string }>('draft', {
      instruction, project_id: doc.project_id, title,
      doc_text: plainText(editor.state.doc).slice(0, 30000),
      refs: ordered.map((r) => stripHtml(formatRef(r, 'vancouver'))),
    })
    setBusy(false)
    if (error || !data) { toast(error ?? 'Sin respuesta'); return }
    setResult(data)
  }

  const html = (blocks: Block[]) => {
    const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const inline = (t: string) => esc(t)
      .replace(/((?:\{\{\d+\}\}\s*)+)/g, (m) => {
        const ids = [...m.matchAll(/\{\{(\d+)\}\}/g)].map((x) => ordered[Number(x[1]) - 1]?.id).filter(Boolean)
        return ids.length ? `<span data-cite="" data-ids="${ids.join(',')}"></span>` : ''
      })
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    let out = ''
    let list: 'ul' | 'ol' | null = null
    for (const b of blocks) {
      const want = b.type === 'li' ? 'ul' : b.type === 'ol' ? 'ol' : null
      if (list && want !== list) { out += `</${list}>`; list = null }
      if (want && !list) { out += `<${want}>`; list = want }
      if (want) out += `<li><p>${inline(b.text)}</p></li>`
      else out += `<${b.type}>${inline(b.text)}</${b.type}>`
    }
    if (list) out += `</${list}>`
    return out
  }

  const insert = () => {
    if (!result) return
    editor.chain().focus().insertContent(html(result.blocks)).run()
    if (/\{\{\d+\}\}/.test(result.blocks.map((b) => b.text).join(' '))) { ensureBibliography(editor); onNeedStyle() }
    toast('Borrador insertado; revísalo antes de usarlo')
    setResult(null)
    setInstruction('')
  }

  return (
    <aside className="doc-panel">
      <div className="doc-panel-head">
        <h3>Redactar borrador</h3>
        <button className="icon-btn" onClick={onClose} aria-label="Cerrar"><Icon name="x" /></button>
      </div>
      <p className="muted small">El asesor escribe con los datos del proyecto y cita solo tus referencias ({refs.length}). Donde falte un dato pone [pendiente].</p>
      <div className="chips-wrap">
        {QUICK.map((q) => <button key={q} className="chip outline" onClick={() => setInstruction(q)}>{q}</button>)}
      </div>
      <textarea className="input" rows={4} value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="Qué quieres que redacte, por ejemplo un párrafo sobre la incidencia de fuga anastomótica" />
      <button className="btn primary sm" disabled={busy || instruction.trim().length < 3} onClick={run}>{busy ? 'Redactando, puede tardar un minuto' : 'Redactar'}</button>
      {result && (
        <div className="draft-preview">
          <div className="doc-body small-doc" dangerouslySetInnerHTML={{ __html: html(result.blocks).replace(/<span data-cite="" data-ids="([^"]+)"><\/span>/g, (_m, ids: string) => ` [${ids.split(',').map((x) => ordered.findIndex((r) => r.id === x) + 1).join(',')}]`) }} />
          {result.note && <p className="muted small">{result.note}</p>}
          <div className="row gap">
            <button className="btn primary sm" onClick={insert}>Insertar en el cursor</button>
            <button className="btn ghost sm" onClick={() => setResult(null)}>Descartar</button>
          </div>
        </div>
      )}
    </aside>
  )
}
