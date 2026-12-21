import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { proposeIdea } from '../lib/advisor'
import { useDirectory } from '../lib/directory'
import { studyType } from '../lib/roadmap'
import { fmtShort } from '../lib/format'
import { IDEA_KINDS, IDEA_STUDY_KINDS, IDEA_TOPICS, ideaLabel } from '../lib/catalog'
import type { Idea, IdeaMember } from '../lib/types'
import { Empty, Field, Modal, Segmented, Skeleton, useToast } from './ui'
import { Icon } from './Icon'
import ProposalView from './ProposalView'
import CaptureTools, { appendText } from './capture/CaptureTools'

const STATUS: Record<Idea['status'], { label: string; chip: string }> = {
  nueva: { label: 'Nueva', chip: 'outline' },
  evaluando: { label: 'Con propuesta', chip: 'brand' },
  convertida: { label: 'Ya es proyecto', chip: 'ok' },
  descartada: { label: 'Descartada', chip: 'outline' },
}

type Draft = Partial<Idea> & { lead?: 'yo' | 'busco' }
type View = 'banco' | 'mias'

export default function IdeasPanel() {
  const { profile, specialtyName } = useAuth()
  const people = useDirectory()
  const toast = useToast()
  const nav = useNavigate()
  const [params] = useSearchParams()
  const [ideas, setIdeas] = useState<Idea[] | null>(null)
  const [members, setMembers] = useState<IdeaMember[]>([])
  const [editing, setEditing] = useState<Draft | null>(null)
  const [asking, setAsking] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [team, setTeam] = useState<string | null>(null)
  const [joining, setJoining] = useState<{ idea: Idea; note: string } | null>(null)
  const [view, setView] = useState<View>('banco')
  const [kind, setKind] = useState<string>('')
  const [topic, setTopic] = useState('')
  const [sk, setSk] = useState('')
  const [q, setQ] = useState('')

  async function load() {
    const [i, m] = await Promise.all([
      supabase.from('ideas').select('*').order('created_at', { ascending: false }),
      supabase.from('idea_members').select('*'),
    ])
    setIdeas((i.data as Idea[]) ?? [])
    setMembers((m.data as IdeaMember[]) ?? [])
  }
  useEffect(() => { load() }, [])

  // Llegar desde un aviso: abrir la idea (y su equipo si hay solicitudes por revisar).
  const focus = params.get('idea')
  useEffect(() => {
    if (!focus || !ideas || !profile) return
    const i = ideas.find((x) => x.id === focus)
    if (!i) return
    if (i.user_id === profile.id && members.some((m) => m.idea_id === i.id && m.status === 'solicitado')) setTeam(i.id)
    else if (i.user_id === profile.id || members.some((m) => m.idea_id === i.id && m.user_id === profile.id)) setView('mias')
    setTimeout(() => document.getElementById(`idea-${focus}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 200)
  }, [focus, ideas === null]) // eslint-disable-line react-hooks/exhaustive-deps

  const who = (id: string) => people.find((p) => p.id === id)?.full_name ?? (id === profile?.id ? profile.full_name : 'Residente')
  const authorsOf = (id: string) => members.filter((m) => m.idea_id === id && m.status === 'aceptado')
    .sort((a, b) => (a.author_order ?? 99) - (b.author_order ?? 99))
  const myRow = (id: string) => members.find((m) => m.idea_id === id && m.user_id === profile?.id)

  const list = useMemo(() => {
    if (!ideas || !profile) return []
    const s = q.trim().toLowerCase()
    return ideas.filter((i) => {
      const mine = i.user_id === profile.id || members.some((m) => m.idea_id === i.id && m.user_id === profile.id && m.status === 'aceptado')
      if (view === 'mias' ? !mine : !i.shared || i.status === 'descartada') return false
      if (kind && i.kind !== kind) return false
      if (topic && i.topic !== topic) return false
      if (sk && i.study_kind !== sk) return false
      return !s || `${i.title} ${i.description}`.toLowerCase().includes(s)
    })
  }, [ideas, members, profile, view, kind, topic, sk, q])

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!editing) return
    const payload = {
      title: editing.title?.trim() ?? '', description: editing.description?.trim() ?? '', shared: !!editing.shared,
      kind: editing.kind ?? 'idea', topic: editing.topic || null, study_kind: editing.study_kind || null,
    }
    if (editing.id) {
      const { error } = await supabase.from('ideas').update(payload).eq('id', editing.id)
      if (error) return toast(error.message)
    } else {
      const { data, error } = await supabase.from('ideas').insert(payload).select('id').single()
      if (error || !data) return toast(error?.message ?? 'No se pudo guardar')
      if (editing.lead === 'busco' && profile) {
        await supabase.from('idea_members').update({ author_order: 2, role: 'Coautor' }).eq('idea_id', data.id).eq('user_id', profile.id)
      }
    }
    setEditing(null); toast(payload.shared ? 'Publicada en el banco' : 'Idea guardada'); load()
  }

  async function remove() {
    if (!editing?.id || !confirm('¿Eliminar esta idea? Se puede restaurar en Eliminados durante 30 días.')) return
    await supabase.from('ideas').delete().eq('id', editing.id)
    setEditing(null); load()
  }

  async function ask(i: Idea) {
    setAsking(i.id)
    const r = await proposeIdea({ title: i.title, description: i.description, area: specialtyName(profile?.subspecialty_id ?? profile?.specialty_id) })
    setAsking(null)
    if (r.error || !r.proposal) return toast(r.error ?? 'Sin respuesta')
    const { error } = await supabase.from('ideas').update({ proposal: r.proposal, status: i.status === 'nueva' ? 'evaluando' : i.status }).eq('id', i.id)
    if (error) return toast(error.message)
    setOpenId(i.id); toast('Propuesta lista'); load()
  }

  async function setStatus(i: Idea, status: Idea['status']) {
    await supabase.from('ideas').update({ status }).eq('id', i.id)
    load()
  }

  async function join() {
    if (!joining) return
    const { error } = await supabase.from('idea_members').insert({ idea_id: joining.idea.id, note: joining.note.trim() })
    if (error) return toast(error.message)
    setJoining(null); toast('Solicitud enviada'); load()
  }

  async function leave(i: Idea, pending: boolean) {
    if (!pending && !confirm('¿Dejar de ser coautor de esta idea?')) return
    await supabase.from('idea_members').delete().eq('idea_id', i.id).eq('user_id', profile!.id)
    toast(pending ? 'Solicitud retirada' : 'Saliste de la idea'); load()
  }

  if (!ideas || !profile) return <Skeleton h={110} n={3} />

  const card = (i: Idea) => {
    const own = i.user_id === profile.id
    const s = studyType(i.proposal?.study_type)
    const authors = authorsOf(i.id)
    const pending = members.filter((m) => m.idea_id === i.id && m.status === 'solicitado')
    const me = myRow(i.id)
    const open = i.shared && i.status !== 'convertida' && i.status !== 'descartada'
    const lead = authors.find((a) => a.author_order === 1)
    return (
      <div key={i.id} id={`idea-${i.id}`} className={`card idea${i.status === 'descartada' ? ' dim' : ''}${focus === i.id ? ' focus' : ''}`}>
        <div className="row wrap" style={{ gap: 6 }}>
          <span className="chip brand">{ideaLabel(IDEA_KINDS, i.kind)}</span>
          {i.topic && <span className="chip outline">{ideaLabel(IDEA_TOPICS, i.topic)}</span>}
          {i.study_kind ? <span className="chip outline">{ideaLabel(IDEA_STUDY_KINDS, i.study_kind)}</span> : s && <span className="chip outline">{s.name}</span>}
          {(own || i.status !== 'nueva') && <span className={`chip ${STATUS[i.status].chip}`}>{STATUS[i.status].label}</span>}
          {own && !i.shared && <span className="chip outline">Privada</span>}
          <span className="spacer" />
          {own && <button className="icon-btn" onClick={() => setEditing(i)} aria-label="Editar"><Icon name="edit" /></button>}
        </div>
        <h3 style={{ marginTop: 10 }}>{i.title}</h3>
        {i.description && <p className="small muted clamp3" style={{ marginTop: 4 }}>{i.description}</p>}
        <div className="idea-authors">
          {authors.map((a) => (
            <span key={a.user_id} className={a.user_id === profile.id ? 'me' : ''}>
              {a.author_order && <b>{a.author_order}</b>}{who(a.user_id)}{a.role && a.author_order !== 1 ? <small>, {a.role}</small> : null}
            </span>
          ))}
          {!lead && open && <span className="seek">Busca autor principal</span>}
        </div>
        <div className="tiny muted" style={{ marginTop: 6 }}>{fmtShort(i.created_at.slice(0, 10))}{own && pending.length > 0 ? `, ${pending.length} ${pending.length === 1 ? 'solicitud' : 'solicitudes'} por revisar` : ''}</div>
        {i.proposal && (own || me?.status === 'aceptado') && (
          <>
            <button className="btn quiet sm" style={{ marginLeft: -10, marginTop: 6 }} onClick={() => setOpenId(openId === i.id ? null : i.id)}>
              <Icon name={openId === i.id ? 'up' : 'down'} size={14} />{openId === i.id ? 'Ocultar propuesta' : 'Ver propuesta'}
            </button>
            {openId === i.id && <ProposalView p={i.proposal} />}
          </>
        )}
        <div className="row wrap" style={{ gap: 8, marginTop: 12 }}>
          {own ? (
            <>
              {i.status === 'convertida' && i.project_id
                ? <Link className="btn ghost sm" to={`/proyectos/${i.project_id}`}>Abrir proyecto</Link>
                : i.status !== 'descartada' && <button className="btn primary sm" onClick={() => nav(`/proyectos/nuevo?idea=${i.id}`)}>Convertir en proyecto</button>}
              <button className={`btn ${pending.length ? 'primary' : 'ghost'} sm`} onClick={() => setTeam(i.id)}><Icon name="users" />{pending.length ? `Revisar solicitudes (${pending.length})` : 'Autores'}</button>
              {i.status !== 'convertida' && (
                <button className="btn ghost sm" onClick={() => ask(i)} disabled={asking === i.id}><Icon name="spark" />{asking === i.id ? 'Pensando' : i.proposal ? 'Volver a proponer' : 'Pedir propuesta'}</button>
              )}
              {i.status !== 'convertida' && (
                <button className="btn quiet sm" onClick={() => setStatus(i, i.status === 'descartada' ? 'nueva' : 'descartada')}>{i.status === 'descartada' ? 'Recuperar' : 'Descartar'}</button>
              )}
            </>
          ) : me?.status === 'aceptado' ? (
            <>
              <span className="chip ok">Eres coautor</span>
              {i.status === 'convertida' && i.project_id && <Link className="btn ghost sm" to={`/proyectos/${i.project_id}`}>Abrir proyecto</Link>}
              {i.status !== 'convertida' && <button className="btn quiet sm" onClick={() => leave(i, false)}>Salir</button>}
            </>
          ) : me ? (
            <>
              <span className="chip outline">Solicitud enviada</span>
              <button className="btn quiet sm" onClick={() => leave(i, true)}>Retirar</button>
            </>
          ) : open ? (
            <button className="btn primary sm" onClick={() => setJoining({ idea: i, note: '' })}><Icon name="plus" />Me sumo como coautor</button>
          ) : null}
        </div>
      </div>
    )
  }

  const filtered = kind || topic || sk || q
  return (
    <>
      <div className="row wrap" style={{ marginBottom: 14, gap: 10 }}>
        <Segmented value={view} onChange={setView} options={[{ value: 'banco', label: 'Banco' }, { value: 'mias', label: 'Mis ideas' }]} />
        <span className="spacer" />
        <button className="btn primary sm" onClick={() => setEditing({ title: '', description: '', shared: true, kind: 'idea', lead: 'yo' })}><Icon name="plus" />Publicar</button>
      </div>
      <p className="small muted" style={{ marginBottom: 14 }}>
        {view === 'banco'
          ? 'Ideas, casos interesantes y preguntas clínicas de los residentes. Súmate como coautor; quien publica acomoda el orden de autoría desde el inicio.'
          : 'Lo que publicaste o guardaste y las ideas en las que ya eres coautor. El asesor convierte una idea en pregunta, diseño y ruta.'}
      </p>
      <div className="toolbar idea-filters">
        <div className="chips">
          <button className={`chip${!kind ? ' on' : ''}`} onClick={() => setKind('')}>Todo</button>
          {IDEA_KINDS.map((k) => <button key={k.value} className={`chip${kind === k.value ? ' on' : ''}`} onClick={() => setKind(kind === k.value ? '' : k.value)}>{k.label}</button>)}
        </div>
        <select className="select sm" value={topic} onChange={(e) => setTopic(e.target.value)} aria-label="Tema">
          <option value="">Todos los temas</option>
          {IDEA_TOPICS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
        <select className="select sm" value={sk} onChange={(e) => setSk(e.target.value)} aria-label="Tipo de estudio">
          <option value="">Todos los tipos</option>
          {IDEA_STUDY_KINDS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
        <input className="input sm" style={{ flex: 1, minWidth: 160 }} placeholder="Buscar" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {list.length ? <div className="grid auto stagger" key={view}>{list.map(card)}</div> : (
        <Empty icon="bulb">{filtered ? 'Nada con esos filtros' : view === 'banco' ? 'Aún no hay ideas en el banco. Publica la primera.' : 'Aún no tienes ideas guardadas'}</Empty>
      )}

      {editing && (
        <Modal title={editing.id ? 'Editar idea' : 'Publicar'} onClose={() => setEditing(null)} footer={<>
          {editing.id && <button className="btn danger" onClick={remove} style={{ marginRight: 'auto' }}>Eliminar</button>}
          <button className="btn ghost" onClick={() => setEditing(null)}>Cancelar</button>
          <button className="btn primary" form="idea-form" disabled={!editing.title?.trim()}>Guardar</button>
        </>}>
          <form id="idea-form" onSubmit={save} className="stack" style={{ gap: 16 }}>
            <Field label="Qué compartes" group><Segmented value={editing.kind ?? 'idea'} onChange={(v) => setEditing({ ...editing, kind: v })} options={IDEA_KINDS.map((k) => ({ value: k.value, label: k.label }))} /></Field>
            <Field label={editing.kind === 'pregunta' ? 'Pregunta' : editing.kind === 'caso' ? 'Caso' : 'Idea'} required><input className="input" value={editing.title ?? ''} onChange={(e) => setEditing({ ...editing, title: e.target.value })} autoFocus /></Field>
            <Field label="Detalles" hint="Qué observaste y qué quieres saber. Nunca nombres ni expedientes, solo folio si hace falta."><div className="field-capture"><textarea className="textarea" rows={4} value={editing.description ?? ''} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /><CaptureTools onText={(t) => setEditing((x) => (x ? { ...x, description: appendText(x.description ?? '', t) } : x))} /></div></Field>
            <div className="grid two" style={{ gap: 12 }}>
              <Field label="Tema">
                <select className="select" value={editing.topic ?? ''} onChange={(e) => setEditing({ ...editing, topic: e.target.value || null })}>
                  <option value="">Sin tema</option>
                  {IDEA_TOPICS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </Field>
              <Field label="Tipo de estudio">
                <select className="select" value={editing.study_kind ?? ''} onChange={(e) => setEditing({ ...editing, study_kind: e.target.value || null })}>
                  <option value="">Por definir</option>
                  {IDEA_STUDY_KINDS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </Field>
            </div>
            {!editing.id && (
              <Field label="Autoría" hint="Puedes cambiar el orden después, en Autores." group>
                <Segmented value={editing.lead ?? 'yo'} onChange={(v) => setEditing({ ...editing, lead: v })} options={[{ value: 'yo', label: 'Yo seré autor principal' }, { value: 'busco', label: 'Busco quien lo encabece' }]} />
              </Field>
            )}
            <label className="check"><input type="checkbox" checked={!!editing.shared} onChange={(e) => setEditing({ ...editing, shared: e.target.checked })} /><span>Publicar en el banco para que otros residentes se sumen</span></label>
          </form>
        </Modal>
      )}

      {joining && (
        <Modal title="Sumarme como coautor" onClose={() => setJoining(null)} footer={<>
          <button className="btn ghost" onClick={() => setJoining(null)}>Cancelar</button>
          <button className="btn primary" onClick={join}>Enviar solicitud</button>
        </>}>
          <p className="small" style={{ marginBottom: 12 }}>{who(joining.idea.user_id)} recibe tu solicitud y te asigna un lugar en la autoría.</p>
          <Field label="Mensaje (opcional)" hint="Qué puedes aportar: casos, tiempo, estadística, redacción.">
            <textarea className="textarea" rows={3} maxLength={300} value={joining.note} onChange={(e) => setJoining({ ...joining, note: e.target.value })} />
          </Field>
        </Modal>
      )}

      {team && (
        <AuthorsModal
          idea={ideas.find((i) => i.id === team)!}
          rows={members.filter((m) => m.idea_id === team)}
          who={who}
          onClose={() => setTeam(null)}
          onChange={load}
        />
      )}
    </>
  )
}

function AuthorsModal({ idea, rows, who, onClose, onChange }: {
  idea: Idea; rows: IdeaMember[]; who: (id: string) => string; onClose: () => void; onChange: () => Promise<void> | void
}) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const accepted = rows.filter((r) => r.status === 'aceptado').sort((a, b) => (a.author_order ?? 99) - (b.author_order ?? 99))
  const pending = rows.filter((r) => r.status === 'solicitado')
  const vacant = !accepted.some((a) => a.author_order === 1)

  // Escribe el orden deseado: libera primero los lugares que cambian para no chocar con el índice único.
  async function apply(order: string[], leadFree: boolean) {
    setBusy(true)
    const want = new Map(order.map((u, k) => [u, k + 1 + (leadFree ? 1 : 0)]))
    const changed = accepted.filter((a) => a.author_order !== want.get(a.user_id))
    for (const a of changed) await supabase.from('idea_members').update({ author_order: null }).eq('idea_id', idea.id).eq('user_id', a.user_id)
    for (const a of changed) {
      const { error } = await supabase.from('idea_members').update({ author_order: want.get(a.user_id) }).eq('idea_id', idea.id).eq('user_id', a.user_id)
      if (error) toast(error.message)
    }
    setBusy(false); await onChange()
  }
  const ids = accepted.map((a) => a.user_id)
  const move = (k: number, d: -1 | 1) => {
    const next = [...ids]
    ;[next[k], next[k + d]] = [next[k + d], next[k]]
    apply(next, vacant)
  }

  async function accept(r: IdeaMember) {
    setBusy(true)
    const used = new Set(accepted.map((a) => a.author_order))
    let n = 2
    while (used.has(n)) n++
    const { error } = await supabase.from('idea_members').update({ status: 'aceptado', author_order: n, role: 'Coautor' }).eq('idea_id', idea.id).eq('user_id', r.user_id)
    setBusy(false)
    if (error) return toast(error.message)
    toast(`${who(r.user_id)} ahora es coautor`); onChange()
  }
  async function drop(r: IdeaMember) {
    if (r.status === 'aceptado' && !confirm(`¿Quitar a ${who(r.user_id)} de la autoría?`)) return
    await supabase.from('idea_members').delete().eq('idea_id', idea.id).eq('user_id', r.user_id)
    onChange()
  }
  async function role(r: IdeaMember, v: string) {
    if ((r.role ?? '') === v.trim()) return
    await supabase.from('idea_members').update({ role: v.trim() || null }).eq('idea_id', idea.id).eq('user_id', r.user_id)
    onChange()
  }

  return (
    <Modal title="Autores" onClose={onClose} footer={<button className="btn primary" onClick={onClose}>Listo</button>}>
      <p className="small muted" style={{ marginBottom: 12 }}>«{idea.title}». El orden pasa tal cual al proyecto cuando lo conviertas.</p>
      {pending.length > 0 && (
        <section style={{ marginBottom: 18 }}>
          <div className="eyebrow" style={{ marginBottom: 8 }}>Solicitudes</div>
          {pending.map((r) => (
            <div key={r.user_id} className="author-row">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="strong">{who(r.user_id)}</div>
                {r.note && <div className="small muted">{r.note}</div>}
              </div>
              <button className="btn primary sm" disabled={busy} onClick={() => accept(r)}>Aceptar</button>
              <button className="btn quiet sm" disabled={busy} onClick={() => drop(r)}>Ahora no</button>
            </div>
          ))}
        </section>
      )}
      <div className="eyebrow" style={{ marginBottom: 8 }}>Orden de autoría</div>
      {vacant && <div className="author-row seek"><b className="author-n">1</b><span className="small">Lugar libre para quien encabece el trabajo</span></div>}
      {accepted.map((a, k) => (
        <div key={a.user_id} className="author-row">
          <b className="author-n">{a.author_order ?? ''}</b>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div className="strong">{who(a.user_id)}{a.user_id === idea.user_id ? <small className="muted">, publicó la idea</small> : null}</div>
            <input className="input sm" style={{ marginTop: 4 }} defaultValue={a.role ?? ''} placeholder="Rol (recolección, estadística, redacción)" maxLength={80} onBlur={(e) => role(a, e.target.value)} />
          </div>
          <button className="icon-btn" disabled={busy || k === 0} onClick={() => move(k, -1)} aria-label="Subir"><Icon name="up" /></button>
          <button className="icon-btn" disabled={busy || k === accepted.length - 1} onClick={() => move(k, 1)} aria-label="Bajar"><Icon name="down" /></button>
          {a.user_id !== idea.user_id && <button className="icon-btn" disabled={busy} onClick={() => drop(a)} aria-label="Quitar"><Icon name="x" /></button>}
        </div>
      ))}
      <label className="check" style={{ marginTop: 12 }}>
        <input type="checkbox" checked={vacant} disabled={busy} onChange={(e) => apply(ids, e.target.checked)} />
        <span>Dejar libre el lugar de autor principal</span>
      </label>
    </Modal>
  )
}
