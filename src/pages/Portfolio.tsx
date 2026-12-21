import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { loadDirectory, type Person } from '../lib/directory'
import { downloadHtmlAsDocx } from '../lib/htmlDocx'
import { fmtDate, isoDate, today } from '../lib/format'
import { stageLabel } from '../lib/stages'
import type { ExternalAuthor, PortfolioItem, ProgramClass, Project, Submission } from '../lib/types'
import { Empty, Field, Modal, Skeleton, useToast } from '../components/ui'
import { Icon } from '../components/Icon'

const KINDS: { value: PortfolioItem['kind']; label: string }[] = [
  { value: 'publicacion', label: 'Publicación' },
  { value: 'presentacion', label: 'Presentación' },
  { value: 'capitulo', label: 'Capítulo de libro' },
  { value: 'premio', label: 'Premio o reconocimiento' },
  { value: 'curso', label: 'Curso o certificación' },
  { value: 'otro', label: 'Otro' },
]

interface Member { project_id: string; user_id: string; role: string | null; author_order: number | null; status: string }
interface Entry { key: string; authors: { name: string; me: boolean }[]; title: string; venue: string; detail: string; year: number | null; url: string | null; projectId?: string; item?: PortfolioItem }
interface Section { id: string; title: string; entries: Entry[] }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const yearOf = (d: string | null | undefined) => (d ? Number(d.slice(0, 4)) : null)
const manualAuthors = (s: string, me: string) => s.split(',').map((x) => x.trim()).filter(Boolean)
  .map((name) => ({ name, me: !!me && name.toLowerCase() === me.toLowerCase() }))

/** Portafolio personal: lo que ya logró en investigación y docencia, listo para su currículum. */
export default function Portfolio() {
  const { profile, specialtyName } = useAuth()
  const toast = useToast()
  const [loading, setLoading] = useState(true)
  const [projects, setProjects] = useState<Project[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [externals, setExternals] = useState<ExternalAuthor[]>([])
  const [subs, setSubs] = useState<Submission[]>([])
  const [classes, setClasses] = useState<ProgramClass[]>([])
  const [items, setItems] = useState<PortfolioItem[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [editing, setEditing] = useState<Partial<PortfolioItem> | null>(null)

  const load = async () => {
    if (!profile) return
    const { data: mine } = await supabase.from('project_members').select('project_id').eq('user_id', profile.id).eq('status', 'aceptado')
    const ids = [...new Set((mine ?? []).map((m: { project_id: string }) => m.project_id))]
    const none = ['00000000-0000-0000-0000-000000000000']
    const pids = ids.length ? ids : none
    const [p, m, e, s, c, i, dir] = await Promise.all([
      supabase.from('projects').select('*').in('id', pids),
      supabase.from('project_members').select('project_id, user_id, role, author_order, status').in('project_id', pids).eq('status', 'aceptado'),
      supabase.from('project_external_authors').select('*').in('project_id', pids),
      supabase.from('submissions').select('*').in('project_id', pids),
      supabase.from('program_classes').select('*').eq('presenter_id', profile.id).lte('class_date', isoDate(today())).order('class_date', { ascending: false }),
      supabase.from('portfolio_items').select('*').order('year', { ascending: false, nullsFirst: false }),
      loadDirectory(),
    ])
    setProjects((p.data as Project[]) ?? [])
    setMembers((m.data as Member[]) ?? [])
    setExternals((e.data as ExternalAuthor[]) ?? [])
    setSubs((s.data as Submission[]) ?? [])
    setClasses((c.data as ProgramClass[]) ?? [])
    setItems((i.data as PortfolioItem[]) ?? [])
    setPeople(dir)
    setLoading(false)
  }
  useEffect(() => { load() }, [profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const sections = useMemo<Section[]>(() => {
    if (!profile) return []
    const name = (id: string) => people.find((x) => x.id === id)?.full_name ?? (id === profile.id ? profile.full_name : 'Integrante')
    const authorsOf = (pid: string) => {
      const list = [
        ...members.filter((m) => m.project_id === pid).map((m) => ({ order: m.author_order ?? 99, name: name(m.user_id), me: m.user_id === profile.id })),
        ...externals.filter((x) => x.project_id === pid).map((x) => ({ order: x.author_order ?? 99, name: x.full_name, me: false })),
      ]
      return list.sort((a, b) => a.order - b.order).map(({ name, me }) => ({ name, me }))
    }
    const title = (pid: string) => projects.find((p) => p.id === pid)?.title ?? 'Proyecto'
    const fromSub = (s: Submission, detail: string): Entry => ({
      key: s.id, authors: authorsOf(s.project_id), title: title(s.project_id), venue: s.venue, detail,
      year: yearOf(s.status_date ?? s.event_date ?? s.submitted_on), url: s.url, projectId: s.project_id,
    })
    const fromItem = (it: PortfolioItem): Entry => ({
      key: it.id, authors: manualAuthors(it.authors, profile.full_name), title: it.title, venue: it.venue,
      detail: it.notes, year: it.year, url: it.url ?? (it.doi ? `https://doi.org/${it.doi}` : null), item: it,
    })
    const byYear = (a: Entry, b: Entry) => (b.year ?? 0) - (a.year ?? 0)

    const pubs = [
      ...subs.filter((s) => s.kind === 'revista' && (s.status === 'Aceptado' || s.status === 'Publicado'))
        .map((s) => fromSub(s, s.status === 'Aceptado' ? 'Aceptado, en prensa' : '')),
      ...items.filter((i) => i.kind === 'publicacion' || i.kind === 'capitulo').map(fromItem),
    ].sort(byYear)
    const talks = [
      ...subs.filter((s) => s.kind === 'congreso' && (s.status === 'Aceptado' || s.status === 'Presentado'))
        .map((s) => fromSub(s, [s.format, s.status === 'Aceptado' ? 'aceptado' : ''].filter(Boolean).join(', '))),
      ...items.filter((i) => i.kind === 'presentacion').map(fromItem),
    ].sort(byYear)
    const done = new Set(subs.filter((s) => ['Aceptado', 'Publicado', 'Presentado'].includes(s.status)).map((s) => s.project_id))
    const ongoing = projects.filter((p) => !done.has(p.id) && p.status !== 'cerrado').map((p): Entry => {
      const me = members.find((m) => m.project_id === p.id && m.user_id === profile.id)
      return {
        key: p.id, authors: authorsOf(p.id), title: p.title, venue: '',
        detail: [stageLabel(p.phase), me?.role].filter(Boolean).join(', '), year: yearOf(p.created_at), url: null, projectId: p.id,
      }
    })
    const taught = classes.map((c): Entry => ({
      key: c.id, authors: [], title: c.title, venue: '', detail: [fmtDate(c.class_date), c.doctor ? `con ${c.doctor}` : ''].filter(Boolean).join(', '),
      year: yearOf(c.class_date), url: null,
    }))
    const other = items.filter((i) => i.kind === 'premio' || i.kind === 'curso' || i.kind === 'otro').map(fromItem).sort(byYear)
    return [
      { id: 'pub', title: 'Publicaciones', entries: pubs },
      { id: 'pres', title: 'Presentaciones en congresos', entries: talks },
      { id: 'curso', title: 'Trabajos en curso', entries: ongoing },
      { id: 'clases', title: 'Clases impartidas', entries: taught },
      { id: 'otros', title: 'Premios, cursos y otros', entries: other },
    ]
  }, [profile, people, members, externals, projects, subs, classes, items])

  if (!profile) return null

  const html = () => {
    const line = (e: Entry) => {
      const a = e.authors.map((x) => (x.me ? `<b>${esc(x.name)}</b>` : esc(x.name))).join(', ')
      const parts = [a && `${a}.`, `${esc(e.title)}.`, e.venue && `<i>${esc(e.venue)}</i>.`, e.year && `${e.year}.`, e.detail && `${esc(e.detail)}.`, e.url && esc(e.url)]
      return `<li>${parts.filter(Boolean).join(' ')}</li>`
    }
    const head = `<h1>${esc(profile.full_name)}</h1><p>${esc([specialtyName(profile.specialty_id), profile.residency_year ? `R${profile.residency_year}` : '', 'Centro Médico ABC'].filter(Boolean).join(', '))}</p>`
    return head + sections.filter((s) => s.entries.length).map((s) => `<h2>${s.title}</h2><ol>${s.entries.map(line).join('')}</ol>`).join('')
  }
  const copy = async () => {
    const h = html()
    const text = new DOMParser().parseFromString(h.replace(/<\/(h1|h2|p|li)>/g, '\n'), 'text/html').body.textContent ?? ''
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([h], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })])
    } catch { await navigator.clipboard.writeText(text) }
    toast('Copiado con formato')
  }

  const total = sections.reduce((n, s) => n + s.entries.length, 0)
  const counts = [
    { n: sections[0]?.entries.length ?? 0, label: 'publicaciones' },
    { n: sections[1]?.entries.length ?? 0, label: 'presentaciones' },
    { n: sections[2]?.entries.length ?? 0, label: 'en curso' },
    { n: sections[3]?.entries.length ?? 0, label: 'clases impartidas' },
  ]

  return (
    <>
      <div className="page-head no-print">
        <div>
          <div className="eyebrow">Investigación</div>
          <h1>Mi portafolio</h1>
          <p className="muted">Lo que llevas hecho, ordenado para tu currículum. Se llena solo con tus proyectos y clases.</p>
        </div>
        <div className="row no-print" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn ghost" onClick={() => setEditing({ kind: 'publicacion', year: new Date().getFullYear() })}><Icon name="plus" />Agregar</button>
          <button className="btn ghost" onClick={copy} disabled={!total}><Icon name="copy" />Copiar</button>
          <button className="btn ghost" onClick={() => downloadHtmlAsDocx(html(), `Portafolio ${profile.full_name}`)} disabled={!total}><Icon name="download" />Word</button>
          <button className="btn primary" onClick={() => window.print()} disabled={!total}><Icon name="print" />PDF</button>
        </div>
      </div>

      {loading ? <Skeleton /> : (
        <div className="portfolio stagger">
          <div className="portfolio-print-head">
            <h1>{profile.full_name}</h1>
            <p>{[specialtyName(profile.specialty_id), profile.residency_year ? `R${profile.residency_year}` : '', 'Centro Médico ABC'].filter(Boolean).join(', ')}</p>
          </div>
          <div className="activity-stats no-print">
            {counts.map((c) => <div key={c.label} className="card stat"><b>{c.n}</b><span className="muted small">{c.label}</span></div>)}
          </div>
          {!total && <Empty icon="star">Aún no hay nada aquí. Cuando un trabajo sea aceptado aparecerá solo; también puedes agregar lo que hiciste antes de SARA.</Empty>}
          {sections.filter((s) => s.entries.length).map((s) => (
            <section key={s.id} className="card portfolio-section">
              <h2>{s.title}</h2>
              <ol className="portfolio-list">
                {s.entries.map((e) => (
                  <li key={e.key}>
                    <div>
                      {e.authors.length > 0 && <>{e.authors.map((a, i) => <span key={i}>{i ? ', ' : ''}{a.me ? <b>{a.name}</b> : a.name}</span>)}. </>}
                      <span className="portfolio-title">{e.title}.</span>
                      {e.venue && <> <i>{e.venue}</i>.</>}
                      {e.year && <> {e.year}.</>}
                      {e.detail && <span className="muted"> {e.detail}.</span>}
                      {e.url && <> <a href={e.url} target="_blank" rel="noreferrer" className="small">{e.url.replace(/^https:\/\//, '')}</a></>}
                    </div>
                    <div className="no-print portfolio-actions">
                      {e.projectId && <Link className="small" to={`/proyectos/${e.projectId}`}>Ver proyecto</Link>}
                      {e.item && <button className="icon-btn" aria-label="Editar" onClick={() => setEditing(e.item!)}><Icon name="edit" /></button>}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}

      {editing && <ItemModal item={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load() }} />}
    </>
  )
}

function ItemModal({ item, onClose, onSaved }: { item: Partial<PortfolioItem>; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const [d, setD] = useState(item)
  const [busy, setBusy] = useState(false)
  const set = (k: keyof PortfolioItem, v: unknown) => setD((x) => ({ ...x, [k]: v }))
  const save = async (ev: FormEvent) => {
    ev.preventDefault()
    if (d.url && !/^https:\/\//.test(d.url)) { toast('El enlace debe empezar con https://'); return }
    setBusy(true)
    const row = {
      kind: d.kind ?? 'otro', title: (d.title ?? '').trim(), authors: (d.authors ?? '').trim(), venue: (d.venue ?? '').trim(),
      year: d.year || null, doi: d.doi?.trim() || null, url: d.url?.trim() || null, notes: (d.notes ?? '').trim(),
    }
    const { error } = d.id ? await supabase.from('portfolio_items').update(row).eq('id', d.id) : await supabase.from('portfolio_items').insert(row)
    setBusy(false)
    if (error) { toast(error.message.includes('portfolio_items') ? 'Falta aplicar la migración del portafolio' : error.message); return }
    onSaved()
  }
  const remove = async () => {
    if (!d.id || !confirm('¿Quitar del portafolio? Podrás restaurarlo desde Eliminados durante 30 días.')) return
    await supabase.from('portfolio_items').delete().eq('id', d.id)
    onSaved()
  }
  return (
    <Modal title={d.id ? 'Editar' : 'Agregar a mi portafolio'} onClose={onClose}
      footer={<>
        {d.id && <button type="button" className="btn danger" onClick={remove}>Quitar</button>}
        <button className="btn primary" form="pf-form" disabled={busy || !(d.title ?? '').trim()}>Guardar</button>
      </>}>
      <form id="pf-form" onSubmit={save} className="form-grid">
        <Field label="Tipo" full>
          <select value={d.kind} onChange={(e) => set('kind', e.target.value)}>{KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select>
        </Field>
        <Field label="Título" required full><input value={d.title ?? ''} onChange={(e) => set('title', e.target.value)} maxLength={300} /></Field>
        <Field label="Autores" hint="En orden, separados por comas" full><input value={d.authors ?? ''} onChange={(e) => set('authors', e.target.value)} /></Field>
        <Field label="Revista, congreso o institución"><input value={d.venue ?? ''} onChange={(e) => set('venue', e.target.value)} /></Field>
        <Field label="Año"><input type="number" min={1950} max={2100} value={d.year ?? ''} onChange={(e) => set('year', e.target.value ? Number(e.target.value) : null)} /></Field>
        <Field label="DOI"><input value={d.doi ?? ''} onChange={(e) => set('doi', e.target.value)} placeholder="10.xxxx/xxxxx" /></Field>
        <Field label="Enlace"><input value={d.url ?? ''} onChange={(e) => set('url', e.target.value)} placeholder="https://" /></Field>
        <Field label="Notas" hint="Formato, lugar obtenido, horas, etc." full><input value={d.notes ?? ''} onChange={(e) => set('notes', e.target.value)} maxLength={600} /></Field>
      </form>
    </Modal>
  )
}
