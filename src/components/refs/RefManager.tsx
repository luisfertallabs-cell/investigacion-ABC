import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { ia } from '../../lib/ia'
import {
  JOURNALS, KINDS, STYLES, cleanDoi, formatRef, fromAI, fromDoi, fromPmids, inText, orderFor, parseBibtex, parseRis,
  searchPubmed, stripHtml, toBibtex, toRis, toRow, type Ref, type RefInput, type StyleKey,
} from '../../lib/refs'
import { Empty, Field, Modal, Skeleton, useToast } from '../ui'
import { Icon } from '../Icon'

interface Scope { project_id?: string; topic_id?: string }

interface Props {
  scope: Scope | null // null: biblioteca personal
  canEdit: boolean
  initialStyle?: string | null
  onStyle?: (style: string) => void
  searchHint?: string
}

type Adding = null | 'id' | 'pubmed' | 'paste' | 'manual' | 'ai'
interface JournalFormat { journal: string; style_name: string; rules: string; in_text: string; formatted: string[]; source_url: string; ids: string[] }

export default function RefManager({ scope, canEdit, initialStyle, onStyle, searchHint }: Props) {
  const toast = useToast()
  const [refs, setRefs] = useState<Ref[] | null>(null)
  const [style, setStyle] = useState<string>(initialStyle || localStorage.getItem('ref-style') || 'vancouver')
  const [adding, setAdding] = useState<Adding>(null)
  const [editing, setEditing] = useState<Ref | null>(null)
  const [journal, setJournal] = useState<JournalFormat | null>(null)
  const [askJournal, setAskJournal] = useState(false)
  const [q, setQ] = useState('')

  const load = async () => {
    let query = supabase.from('refs').select('*')
    if (scope?.project_id) query = query.eq('project_id', scope.project_id)
    else if (scope?.topic_id) query = query.eq('topic_id', scope.topic_id)
    else query = query.is('project_id', null).is('topic_id', null)
    const { data } = await query.order('position').order('created_at')
    setRefs((data as Ref[]) ?? [])
  }
  useEffect(() => { load() }, [scope?.project_id, scope?.topic_id]) // eslint-disable-line react-hooks/exhaustive-deps

  const journalStyle = style.startsWith('revista:') ? style.slice(8) : null
  const base: StyleKey = (STYLES.some((s) => s.value === style) ? style : JOURNALS.find((j) => `revista:${j.name}` === style)?.style ?? 'vancouver') as StyleKey
  const ordered = useMemo(() => orderFor(refs ?? [], base), [refs, base])
  const shown = q.trim() ? ordered.filter((r) => `${r.title} ${r.authors.map((a) => a.family).join(' ')} ${r.container ?? ''} ${r.year ?? ''}`.toLowerCase().includes(q.toLowerCase())) : ordered
  const knownJournal = journalStyle && JOURNALS.some((j) => j.name === journalStyle)
  const aiFormatted = journal && journalStyle === journal.journal && journal.ids.join() === ordered.map((r) => r.id).join() ? journal : null

  useEffect(() => {
    if (!journalStyle || knownJournal) return
    const cached = localStorage.getItem(`ref-journal-${journalStyle}-${ordered.map((r) => r.id).join()}`)
    if (cached) setJournal(JSON.parse(cached))
  }, [journalStyle, ordered.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const pickStyle = (v: string) => {
    if (v === '__otra') { setAskJournal(true); return }
    setStyle(v)
    localStorage.setItem('ref-style', v)
    onStyle?.(v)
  }

  const html = (r: Ref, k: number) => (aiFormatted ? escapeText(aiFormatted.formatted[k] ?? '') : formatRef(r, base))

  const copyAll = async () => {
    const list = ordered.map((r, k) => html(r, k))
    const numbered = STYLES.find((s) => s.value === base)?.numbered || !!aiFormatted
    const plain = list.map((h, k) => (numbered ? `${k + 1}. ` : '') + stripHtml(h)).join('\n')
    const rich = `<ol>${list.map((h) => `<li>${h}</li>`).join('')}</ol>`
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([numbered ? rich : list.map((h) => `<p>${h}</p>`).join('')], { type: 'text/html' }), 'text/plain': new Blob([plain], { type: 'text/plain' }) })])
    } catch { await navigator.clipboard.writeText(plain) }
    toast('Referencias copiadas con formato')
  }

  const download = (text: string, name: string) => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
    a.download = name
    a.click()
  }

  const insert = async (items: RefInput[]) => {
    const start = (refs ?? []).reduce((m, r) => Math.max(m, r.position), 0) + 1
    const rows = items.filter((r) => r.title).map((r, k) => ({ ...toRow(r), ...(scope ?? {}), position: start + k }))
    if (!rows.length) return 0
    const { error } = await supabase.from('refs').insert(rows)
    if (error) { toast(error.message); return 0 }
    await load()
    return rows.length
  }

  const move = async (r: Ref, dir: -1 | 1) => {
    const list = ordered
    const k = list.findIndex((x) => x.id === r.id)
    const other = list[k + dir]
    if (!other) return
    await Promise.all([
      supabase.from('refs').update({ position: k + dir }).eq('id', r.id),
      supabase.from('refs').update({ position: k }).eq('id', other.id),
    ])
    // Normaliza el resto para que el orden sea estable.
    await Promise.all(list.map((x, i) => (x.id !== r.id && x.id !== other.id && x.position !== i ? supabase.from('refs').update({ position: i }).eq('id', x.id) : null)))
    load()
  }

  const remove = async (r: Ref) => {
    await supabase.from('refs').delete().eq('id', r.id)
    setRefs((x) => (x ?? []).filter((y) => y.id !== r.id))
  }

  const formatJournal = async (name: string) => {
    setAskJournal(false)
    const key = `revista:${name}`
    setStyle(key); onStyle?.(key); localStorage.setItem('ref-style', key)
    if (JOURNALS.some((j) => j.name === name)) return
    toast('Buscando las instrucciones para autores de la revista')
    const payload = ordered.map((r) => ({ kind: r.kind, title: r.title, authors: r.authors, editors: r.editors, container: r.container, container_abbr: r.container_abbr, year: r.year, volume: r.volume, issue: r.issue, pages: r.pages, doi: r.doi, pmid: r.pmid, url: r.url, publisher: r.publisher, place: r.place, edition: r.edition, accessed: r.accessed }))
    const res = await ia<Omit<JournalFormat, 'journal' | 'ids'>>('ref_format', { journal: name, refs: payload })
    if (res.error !== undefined) { toast(res.error); return }
    const j = { ...res.data, journal: name, ids: ordered.map((r) => r.id) }
    setJournal(j)
    localStorage.setItem(`ref-journal-${name}-${j.ids.join()}`, JSON.stringify(j))
  }

  const styleValue = STYLES.some((s) => s.value === style) || style.startsWith('revista:') ? style : 'vancouver'

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="toolbar">
        <select className="select sm" value={styleValue} onChange={(e) => pickStyle(e.target.value)} aria-label="Estilo">
          <optgroup label="Estilos">{STYLES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}</optgroup>
          <optgroup label="Revistas">
            {JOURNALS.map((j) => <option key={j.name} value={`revista:${j.name}`}>{j.name}</option>)}
            {journalStyle && !knownJournal && <option value={style}>{journalStyle}</option>}
            <option value="__otra">Otra revista</option>
          </optgroup>
        </select>
        <input className="input sm" placeholder="Filtrar" value={q} onChange={(e) => setQ(e.target.value)} style={{ maxWidth: 200 }} />
        <span className="spacer" />
        {canEdit && (
          <>
            <button className="btn ghost sm" onClick={() => setAdding('id')}><Icon name="plus" />DOI o PMID</button>
            <button className="btn ghost sm" onClick={() => setAdding('pubmed')}>PubMed</button>
            <button className="btn ghost sm" onClick={() => setAdding('paste')}>Pegar</button>
            <button className="btn ghost sm" onClick={() => setAdding('ai')}>Buscar recientes</button>
            <button className="btn quiet sm" onClick={() => setAdding('manual')}>Manual</button>
          </>
        )}
      </div>

      {aiFormatted && (
        <div className="note small">
          <strong>{aiFormatted.style_name}</strong>. {aiFormatted.rules} {aiFormatted.in_text && <>Citas en el texto: {aiFormatted.in_text}. </>}
          {aiFormatted.source_url && <a href={aiFormatted.source_url} target="_blank" rel="noreferrer">Instrucciones para autores</a>}
        </div>
      )}
      {journalStyle && !knownJournal && !aiFormatted && (refs?.length ?? 0) > 0 && (
        <div className="note small row wrap">Se muestra en Vancouver mientras se aplica el estilo de {journalStyle}.<button className="btn quiet sm" onClick={() => formatJournal(journalStyle)}>Aplicar estilo de la revista</button></div>
      )}

      {!refs ? <Skeleton n={3} h={50} /> : !refs.length ? (
        <Empty icon="quote">Sin referencias. Agrégalas por DOI, PMID, búsqueda en PubMed, pegándolas en cualquier formato o pide al asistente las más recientes del tema.</Empty>
      ) : (
        <>
          <ol className={`ref-list${STYLES.find((s) => s.value === base)?.numbered || aiFormatted ? '' : ' plain'}`}>
            {shown.map((r) => {
              const k = ordered.findIndex((x) => x.id === r.id)
              return (
                <li key={r.id}>
                  <div className="ref-text" dangerouslySetInnerHTML={{ __html: html(r, k) }} />
                  <div className="ref-actions">
                    <span className="tiny muted">{aiFormatted || STYLES.find((s) => s.value === base)?.numbered ? '' : `En el texto: ${inText(r, k + 1, base)}`}</span>
                    {r.doi && <a className="tiny" href={`https://doi.org/${r.doi}`} target="_blank" rel="noreferrer">DOI</a>}
                    {r.pmid && <a className="tiny" href={`https://pubmed.ncbi.nlm.nih.gov/${r.pmid}/`} target="_blank" rel="noreferrer">PubMed</a>}
                    <button className="icon-btn sm" aria-label="Copiar" onClick={() => { navigator.clipboard.writeText(stripHtml(html(r, k))); toast('Copiada') }}><Icon name="copy" /></button>
                    {canEdit && (
                      <>
                        {STYLES.find((s) => s.value === base)?.numbered && !q && (
                          <>
                            <button className="icon-btn sm" aria-label="Subir" disabled={k === 0} onClick={() => move(r, -1)}><Icon name="up" /></button>
                            <button className="icon-btn sm" aria-label="Bajar" disabled={k === ordered.length - 1} onClick={() => move(r, 1)}><Icon name="down" /></button>
                          </>
                        )}
                        <button className="icon-btn sm" aria-label="Editar" onClick={() => setEditing(r)}><Icon name="edit" /></button>
                        <button className="icon-btn sm" aria-label="Eliminar" onClick={() => remove(r)}><Icon name="trash" /></button>
                      </>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
          <div className="row wrap">
            <button className="btn primary sm" onClick={copyAll}><Icon name="copy" />Copiar lista con formato</button>
            <button className="btn ghost sm" onClick={() => download(toRis(ordered), 'referencias.ris')}><Icon name="download" />RIS</button>
            <button className="btn ghost sm" onClick={() => download(toBibtex(ordered), 'referencias.bib')}><Icon name="download" />BibTeX</button>
            <span className="tiny muted">RIS y BibTeX se importan en Zotero, Mendeley y EndNote.</span>
          </div>
        </>
      )}

      {adding === 'id' && <AddById onClose={() => setAdding(null)} onAdd={insert} />}
      {adding === 'pubmed' && <AddPubmed initial={searchHint} onClose={() => setAdding(null)} onAdd={insert} />}
      {adding === 'paste' && <AddPaste onClose={() => setAdding(null)} onAdd={insert} />}
      {adding === 'ai' && <AddAI scope={scope} initial={searchHint} onClose={() => setAdding(null)} onAdd={insert} />}
      {(adding === 'manual' || editing) && <EditRef ref0={editing} onClose={() => { setAdding(null); setEditing(null) }} onSave={async (r) => {
        if (editing) { await supabase.from('refs').update(toRow(r)).eq('id', editing.id); await load() } else await insert([r])
        setAdding(null); setEditing(null)
      }} />}
      {askJournal && <JournalAsk onClose={() => setAskJournal(false)} onPick={formatJournal} />}
    </div>
  )
}

const escapeText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function JournalAsk({ onClose, onPick }: { onClose: () => void; onPick: (n: string) => void }) {
  const [name, setName] = useState('')
  return (
    <Modal title="Estilo de una revista" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={name.trim().length < 3} onClick={() => onPick(name.trim())}>Aplicar</button></>}>
      <Field label="Revista" hint="El asistente busca sus instrucciones para autores y da formato a toda la lista" full>
        <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Surgery, Langenbeck's Archives of Surgery" />
      </Field>
    </Modal>
  )
}

function AddById({ onClose, onAdd }: { onClose: () => void; onAdd: (r: RefInput[]) => Promise<number> }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const go = async () => {
    setBusy(true); setMsg('')
    const tokens = text.split(/[\s,;]+/).filter(Boolean)
    const pmids = tokens.filter((t) => /^\d{5,9}$/.test(t))
    const dois = tokens.map(cleanDoi).filter(Boolean) as string[]
    const found: RefInput[] = []
    try {
      found.push(...(await fromPmids(pmids)))
      for (const d of dois) { const r = await fromDoi(d); if (r) found.push(r) }
    } catch { /* red */ }
    const n = await onAdd(found)
    setBusy(false)
    if (n) onClose()
    else setMsg('No se encontraron referencias con esos identificadores')
  }
  return (
    <Modal title="Agregar por DOI o PMID" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={!text.trim() || busy} onClick={go}>{busy ? 'Buscando' : 'Agregar'}</button></>}>
      <Field label="Identificadores" hint="Uno o varios, separados por espacio o renglón" full>
        <textarea className="textarea" rows={4} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={'10.1186/s13017-020-00306-3\n32574354'} />
      </Field>
      {msg && <p className="error">{msg}</p>}
    </Modal>
  )
}

function AddPubmed({ initial, onClose, onAdd }: { initial?: string; onClose: () => void; onAdd: (r: RefInput[]) => Promise<number> }) {
  const [q, setQ] = useState(initial ?? '')
  const [res, setRes] = useState<RefInput[] | null>(null)
  const [pick, setPick] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState(false)
  const search = async () => { setBusy(true); setRes(await searchPubmed(q, 15).catch(() => [])); setPick(new Set()); setBusy(false) }
  return (
    <Modal title="Buscar en PubMed" wide onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cerrar</button><button className="btn primary" disabled={!pick.size} onClick={async () => { await onAdd([...pick].map((i) => res![i])); onClose() }}>Agregar {pick.size || ''}</button></>}>
      <div className="row">
        <input className="input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} placeholder="appendicitis antibiotics guideline" />
        <button className="btn ghost" disabled={!q.trim() || busy} onClick={search}>{busy ? 'Buscando' : 'Buscar'}</button>
      </div>
      {res && (
        <div className="pick-list" style={{ marginTop: 14 }}>
          {!res.length && <p className="small muted">Sin resultados</p>}
          {res.map((r, i) => (
            <label key={i} className="check pick">
              <input type="checkbox" checked={pick.has(i)} onChange={() => setPick((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n })} />
              <span className="small"><span dangerouslySetInnerHTML={{ __html: formatRef(r, 'vancouver') }} /></span>
            </label>
          ))}
        </div>
      )}
    </Modal>
  )
}

function AddPaste({ onClose, onAdd }: { onClose: () => void; onAdd: (r: RefInput[]) => Promise<number> }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const go = async () => {
    setBusy(true); setMsg('')
    let items: RefInput[] = /^\s*TY\s{2}-/m.test(text) ? parseRis(text) : /@\w+\s*\{/.test(text) ? parseBibtex(text) : []
    if (!items.length) {
      const r = await ia<{ refs: Record<string, unknown>[] }>('ref_parse', { text })
      if (r.error !== undefined) { setMsg(r.error); setBusy(false); return }
      items = r.data.refs.map(fromAI)
    }
    const n = await onAdd(items)
    setBusy(false)
    if (n) onClose(); else setMsg('No se reconocieron referencias')
  }
  return (
    <Modal title="Pegar referencias" wide onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={!text.trim() || busy} onClick={go}>{busy ? 'Leyendo' : 'Agregar'}</button></>}>
      <Field label="Referencias" hint="En cualquier estilo (una por renglón o párrafo), o un archivo exportado en RIS o BibTeX" full>
        <textarea className="textarea" rows={10} autoFocus value={text} onChange={(e) => setText(e.target.value)} />
      </Field>
      <label className="btn quiet sm" style={{ marginTop: 8 }}><Icon name="up" />Abrir archivo RIS o BibTeX
        <input type="file" accept=".ris,.bib,.txt" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()) }} />
      </label>
      {msg && <p className="error">{msg}</p>}
    </Modal>
  )
}

function AddAI({ scope, initial, onClose, onAdd }: { scope: Scope | null; initial?: string; onClose: () => void; onAdd: (r: RefInput[]) => Promise<number> }) {
  const [q, setQ] = useState(initial ?? '')
  const [res, setRes] = useState<{ ref: RefInput; why: string }[] | null>(null)
  const [pick, setPick] = useState<Set<number>>(new Set())
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const go = async () => {
    setBusy(true); setMsg('')
    const r = await ia<{ refs: { ref: Record<string, unknown>; why: string }[] }>('refs_search', { query: q, topic_id: scope?.topic_id })
    setBusy(false)
    if (r.error !== undefined) { setMsg(r.error); return }
    const list = r.data.refs.map((x) => ({ ref: fromAI(x.ref), why: x.why }))
    setRes(list); setPick(new Set(list.map((_, i) => i)))
  }
  return (
    <Modal title="Referencias clave y recientes" wide onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cerrar</button><button className="btn primary" disabled={!pick.size} onClick={async () => { await onAdd([...pick].map((i) => res![i].ref)); onClose() }}>Agregar {pick.size || ''}</button></>}>
      <div className="row">
        <input className="input" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={scope?.topic_id ? 'Enfoque opcional' : 'Tema: manejo de diverticulitis complicada'} />
        <button className="btn ghost" disabled={busy || (!q.trim() && !scope?.topic_id)} onClick={go}>{busy ? 'Buscando guías y artículos' : 'Buscar'}</button>
      </div>
      <p className="tiny muted" style={{ marginTop: 8 }}>Busca guías vigentes, consensos y revisiones recientes, y verifica cada referencia en su fuente. Revisa antes de citar.</p>
      {msg && <p className="error">{msg}</p>}
      {res && (
        <div className="pick-list" style={{ marginTop: 12 }}>
          {res.map((r, i) => (
            <label key={i} className="check pick">
              <input type="checkbox" checked={pick.has(i)} onChange={() => setPick((s) => { const n = new Set(s); if (n.has(i)) n.delete(i); else n.add(i); return n })} />
              <span className="small"><span dangerouslySetInnerHTML={{ __html: formatRef(r.ref, 'vancouver') }} /><span className="muted"> {r.why}</span></span>
            </label>
          ))}
        </div>
      )}
    </Modal>
  )
}

function EditRef({ ref0, onClose, onSave }: { ref0: Ref | null; onClose: () => void; onSave: (r: RefInput) => void }) {
  const [r, setR] = useState<RefInput>(ref0 ?? { kind: 'articulo', title: '', authors: [] })
  const [authors, setAuthors] = useState((ref0?.authors ?? []).map((a) => `${a.family}, ${a.given}`).join('\n'))
  const set = (k: keyof RefInput, v: unknown) => setR((x) => ({ ...x, [k]: v === '' ? null : v }))
  const save = () => onSave({
    ...r,
    authors: authors.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const [family, given] = l.includes(',') ? l.split(',', 2) : [l.split(' ').pop() ?? l, l.split(' ').slice(0, -1).join(' ')]
      return { family: family.trim(), given: (given ?? '').trim() }
    }),
    year: r.year ? Number(r.year) : null,
  })
  const text = (k: keyof RefInput, label: string, full = false) => (
    <Field label={label} full={full}><input className="input" value={String(r[k] ?? '')} onChange={(e) => set(k, e.target.value)} /></Field>
  )
  return (
    <Modal title={ref0 ? 'Editar referencia' : 'Nueva referencia'} wide onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={!r.title?.trim()} onClick={save}>Guardar</button></>}>
      <div className="form-grid">
        <Field label="Tipo">
          <select className="select" value={r.kind} onChange={(e) => set('kind', e.target.value)}>{KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select>
        </Field>
        {text('year', 'Año')}
        {text('title', 'Título', true)}
        <Field label="Autores" hint="Uno por renglón: Apellido, Nombre" full><textarea className="textarea" rows={4} value={authors} onChange={(e) => setAuthors(e.target.value)} /></Field>
        {text('container', r.kind === 'capitulo' ? 'Libro' : 'Revista o fuente')}
        {text('container_abbr', 'Abreviatura (NLM)')}
        {text('volume', 'Volumen')}{text('issue', 'Número')}{text('pages', 'Páginas')}{text('doi', 'DOI')}
        {text('pmid', 'PMID')}{text('url', 'URL')}{text('publisher', 'Editorial u organización')}{text('place', 'Ciudad')}{text('edition', 'Edición')}
        <Field label="Consultado"><input type="date" className="input" value={r.accessed ?? ''} onChange={(e) => set('accessed', e.target.value)} /></Field>
      </div>
    </Modal>
  )
}
