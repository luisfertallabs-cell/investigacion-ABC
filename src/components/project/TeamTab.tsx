import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../../lib/auth'
import { supabase } from '../../lib/supabase'
import { departmentOf, matchesUser } from '../../lib/data'
import { useDirectory } from '../../lib/directory'
import { MEMBER_ROLES, MEMBER_STATUS } from '../../lib/catalog'
import { initials } from '../../lib/format'
import type { ExternalAuthor, Member, Project } from '../../lib/types'
import { Empty, Field, Modal, Skeleton, useToast } from '../ui'
import { Icon } from '../Icon'

interface Author { key: string; name: string; sub: string; role: string | null; order: number | null; member?: Member; external?: ExternalAuthor }
interface Editing { member?: Member; external?: Partial<ExternalAuthor>; role: string; order: string; full_name: string; affiliation: string; phone: string }

export default function TeamTab({ project, manage, rev = 0, onChanged }: { project: Project; manage: boolean; rev?: number; onChanged?: () => void }) {
  const { profile, specialties, specialtyName } = useAuth()
  const toast = useToast()
  const people = useDirectory()
  const [members, setMembers] = useState<Member[] | null>(null)
  const [externals, setExternals] = useState<ExternalAuthor[]>([])
  const [inviting, setInviting] = useState(false)
  const [picked, setPicked] = useState<string[]>([])
  const [query, setQuery] = useState('')
  const [sameDept, setSameDept] = useState(true)
  const [editing, setEditing] = useState<Editing | null>(null)

  async function load() {
    const [{ data }, { data: ext }] = await Promise.all([
      supabase.from('project_members').select('*').eq('project_id', project.id).order('created_at'),
      supabase.from('project_external_authors').select('*').eq('project_id', project.id),
    ])
    setMembers((data as Member[]) ?? [])
    setExternals((ext as ExternalAuthor[]) ?? [])
  }
  useEffect(() => { load() }, [project.id, rev]) // eslint-disable-line react-hooks/exhaustive-deps

  const person = (id: string) => people.find((p) => p.id === id)

  async function setStatus(m: Member, status: Member['status']) {
    const { error } = await supabase.from('project_members').update({ status }).eq('project_id', m.project_id).eq('user_id', m.user_id)
    if (error) return toast(error.message)
    load()
  }

  async function removeMember(m: Member) {
    if (!confirm('¿Quitar del proyecto?')) return
    await supabase.from('project_members').delete().eq('project_id', m.project_id).eq('user_id', m.user_id)
    load()
  }

  async function invite() {
    const { error } = await supabase.from('project_members').insert(picked.map((user_id) => ({ project_id: project.id, user_id, status: 'invitado' })))
    if (error) return toast(error.message)
    toast(picked.length === 1 ? 'Invitación enviada' : `${picked.length} invitaciones enviadas`)
    setInviting(false); setPicked([]); load()
  }

  async function saveAuthor(e: FormEvent) {
    e.preventDefault()
    if (!editing) return
    const role = editing.role.trim() || null
    const author_order = Number(editing.order) || null
    let error
    if (editing.member) {
      ({ error } = await supabase.from('project_members').update({ role, author_order }).eq('project_id', project.id).eq('user_id', editing.member.user_id))
    } else {
      const payload = { project_id: project.id, full_name: editing.full_name.trim(), affiliation: editing.affiliation.trim() || null, phone: editing.phone.trim() || null, role, author_order }
      ;({ error } = editing.external?.id
        ? await supabase.from('project_external_authors').update(payload).eq('id', editing.external.id)
        : await supabase.from('project_external_authors').insert(payload))
    }
    if (error) return toast(error.message)
    setEditing(null); toast('Autoría actualizada'); load()
  }

  /** Primer autor, coautor (siguiente número) o no firma. Solo un primer autor: el anterior pasa a coautor. */
  async function setAuthorship(a: Author, kind: 'primer' | 'coautor' | 'no') {
    const all = authorsList()
    const used = all.filter((x) => x.key !== a.key && x.order).map((x) => x.order as number)
    const next = Math.max(1, ...used) + 1
    if (a.member?.user_id === profile?.id && a.order === 1 && kind !== 'primer' && project.created_by !== profile?.id
        && !confirm('Al dejar de ser primer autor ya no podrás invitar ni administrar el proyecto. ¿Continuar?')) return
    const order = kind === 'primer' ? 1 : kind === 'no' ? null : (a.order && a.order > 1 ? a.order : next)
    const role = kind === 'primer' ? 'Primer autor' : kind === 'coautor' ? (a.role && a.role !== 'Primer autor' ? a.role : 'Coautor') : a.role
    const write = (x: Author, author_order: number | null, r: string | null) => x.member
      ? supabase.from('project_members').update({ author_order, role: r }).eq('project_id', project.id).eq('user_id', x.member.user_id)
      : supabase.from('project_external_authors').update({ author_order, role: r }).eq('id', x.external!.id)
    if (kind === 'primer') {
      const prev = all.find((x) => x.key !== a.key && x.order === 1)
      if (prev) {
        const { error } = await write(prev, next, prev.role === 'Primer autor' ? 'Coautor' : prev.role)
        if (error) return toast(error.message)
      }
    }
    const { error } = await write(a, order, role)
    if (error) return toast(error.message)
    toast(kind === 'primer' ? `${a.name.split(' ')[0]} es primer autor` : kind === 'coautor' ? 'Coautor asignado' : 'Ya no firma el trabajo')
    load(); onChanged?.()
  }

  async function quickRemoveExternal(x: ExternalAuthor) {
    if (!confirm(`¿Quitar a ${x.full_name} como coautor?`)) return
    await supabase.from('project_external_authors').delete().eq('id', x.id)
    load()
  }

  async function removeExternal() {
    if (!editing?.external?.id || !confirm('¿Quitar coautor?')) return
    await supabase.from('project_external_authors').delete().eq('id', editing.external.id)
    setEditing(null); load()
  }

  if (!members) return <Skeleton h={60} n={3} />

  const accepted = members.filter((m) => m.status === 'aceptado')
  const pending = members.filter((m) => m.status !== 'aceptado')
  const authors: Author[] = authorsList()
  function authorsList(): Author[] { return [
    ...accepted.map((m) => {
      const p = person(m.user_id)
      return {
        key: m.user_id, name: p?.full_name ?? '', role: m.role, order: m.author_order, member: m,
        sub: [p?.residency_year ? `R${p.residency_year}` : '', specialtyName(p?.subspecialty_id) || specialtyName(p?.specialty_id)].filter(Boolean).join(', '),
      }
    }),
    ...externals.map((x) => ({ key: x.id, name: x.full_name, role: x.role, order: x.author_order, external: x, sub: x.affiliation ?? 'Coautor externo' })),
  ].sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || a.name.localeCompare(b.name)) }
  const byline = authors.filter((a) => a.order).map((a) => a.name).join(', ')
  const unassigned = authors.filter((a) => !a.role).length

  const linked = new Set(members.map((m) => m.user_id))
  const myDept = departmentOf(profile?.specialty_id, specialties)
  const candidates = people
    .filter((p) => p.role === 'residente' && p.id !== profile?.id && !linked.has(p.id) && p.full_name.toLowerCase().includes(query.toLowerCase()))
    .map((p) => ({
      ...p,
      dept: myDept !== null && departmentOf(p.specialty_id, specialties) === myDept,
      match: matchesUser(project.specialty_id, p.specialty_id, p.subspecialty_id, specialties),
    }))
    .filter((p) => !sameDept || myDept === null || p.dept)
    .sort((a, b) => Number(b.dept) - Number(a.dept) || Number(b.match) - Number(a.match) || a.full_name.localeCompare(b.full_name))
  const order: Member['status'][] = ['solicitado', 'invitado', 'rechazado']

  const edit = (a: Author) => manage && setEditing({
    member: a.member, external: a.external, role: a.role ?? '', order: a.order ? String(a.order) : '',
    full_name: a.external?.full_name ?? '', affiliation: a.external?.affiliation ?? '', phone: a.external?.phone ?? '',
  })

  async function copyByline() {
    try { await navigator.clipboard.writeText(byline); toast('Autores copiados') } catch { toast(byline) }
  }

  return (
    <>
      <div className="section-head">
        <h2>Autores y roles</h2>
        {manage && (
          <div className="row" style={{ gap: 8 }}>
            <button className="btn ghost sm" onClick={() => setEditing({ external: {}, role: 'Coautor', order: '', full_name: '', affiliation: '', phone: '' })}><Icon name="plus" />Coautor externo</button>
            <button className="btn primary sm" onClick={() => setInviting(true)}><Icon name="plus" />Invitar</button>
          </div>
        )}
      </div>

      {byline && (
        <div className="note row" style={{ marginBottom: 16 }}>
          <span style={{ flex: 1 }}><span className="muted">Orden de autoría: </span>{byline}</span>
          <button className="btn quiet sm" onClick={copyByline}>Copiar</button>
        </div>
      )}
      <p className="small muted" style={{ marginBottom: 14 }}>
        {manage ? 'El primer autor y quien creó el proyecto invitan, aceptan solicitudes, asignan autoría y crean pendientes. Elige en cada persona si es primer autor, coautor o no firma.'
          : 'El primer autor y quien creó el proyecto administran el equipo y los pendientes.'}
      </p>
      {manage && unassigned > 0 && <div className="small" style={{ color: 'var(--soon)', marginBottom: 14 }}>{unassigned === 1 ? '1 integrante sin rol asignado' : `${unassigned} integrantes sin rol asignado`}</div>}

      {authors.length === 0 ? <Empty icon="users">Sin integrantes</Empty> : (
        <div className="stack stagger">
          {authors.map((a) => (
            <div key={a.key} className={`card row wrap author${manage ? ' editable' : ''}`} style={{ padding: 16 }} onClick={() => edit(a)}>
              <span className="author-order">{a.order ?? ''}</span>
              <span className={`avatar${a.external ? ' ext' : ''}`}>{initials(a.name)}</span>
              <div style={{ flex: 1, minWidth: 180 }}>
                <div className="strong">{a.name}</div>
                <div className="small muted">{a.sub}</div>
              </div>
              {a.role ? <span className="chip brand">{a.role}</span> : <span className="chip outline">Sin rol</span>}
              {a.external && <span className="chip outline">Externo</span>}
              {a.member?.user_id === profile?.id && <span className="chip outline">Tú</span>}
              {manage && (
                <select className="select sm authorship" value={a.order === 1 ? 'primer' : a.order ? 'coautor' : 'no'}
                  onClick={(e) => e.stopPropagation()} onChange={(e) => setAuthorship(a, e.target.value as 'primer' | 'coautor' | 'no')}
                  aria-label={`Autoría de ${a.name}`}>
                  <option value="primer">Primer autor</option>
                  <option value="coautor">Coautor</option>
                  <option value="no">No firma</option>
                </select>
              )}
              {manage && a.member && a.member.user_id !== profile?.id && (
                <button className="icon-btn" onClick={(e) => { e.stopPropagation(); removeMember(a.member!) }} aria-label="Quitar del proyecto" title="Quitar del proyecto"><Icon name="x" /></button>
              )}
              {manage && a.external && (
                <button className="icon-btn" onClick={(e) => { e.stopPropagation(); quickRemoveExternal(a.external!) }} aria-label="Quitar coautor" title="Quitar coautor"><Icon name="x" /></button>
              )}
            </div>
          ))}
        </div>
      )}

      {manage && pending.length > 0 && (
        <section className="section">
          <div className="section-head"><h2>Invitaciones y solicitudes</h2></div>
          <div className="stack stagger">
            {[...pending].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status)).map((m) => {
              const p = person(m.user_id)
              return (
                <div key={m.user_id} className="card row wrap" style={{ padding: 16 }}>
                  <span className="avatar">{initials(p?.full_name ?? '')}</span>
                  <div style={{ flex: 1, minWidth: 180 }}>
                    <div className="strong">{p?.full_name}</div>
                    <div className="small muted">{[p?.residency_year ? `R${p.residency_year}` : '', specialtyName(p?.subspecialty_id) || specialtyName(p?.specialty_id)].filter(Boolean).join(', ')}</div>
                  </div>
                  <span className={`chip ${m.status === 'solicitado' ? 'brand' : m.status === 'rechazado' ? 'late' : 'soon'}`}>{MEMBER_STATUS[m.status]}</span>
                  {m.status === 'solicitado' ? <>
                    <button className="btn ghost sm" onClick={() => setStatus(m, 'rechazado')}>Rechazar</button>
                    <button className="btn primary sm" onClick={() => setStatus(m, 'aceptado')}>Aceptar</button>
                  </> : <button className="icon-btn" onClick={() => removeMember(m)} aria-label="Quitar"><Icon name="x" /></button>}
                </div>
              )
            })}
          </div>
        </section>
      )}

      {editing && (
        <Modal
          title={editing.member ? person(editing.member.user_id)?.full_name ?? 'Integrante' : editing.external?.id ? 'Editar coautor' : 'Nuevo coautor externo'}
          onClose={() => setEditing(null)}
          footer={<>
            {editing.external?.id && <button className="btn danger" onClick={removeExternal} style={{ marginRight: 'auto' }}>Quitar</button>}
            <button className="btn ghost" onClick={() => setEditing(null)}>Cancelar</button>
            <button className="btn primary" form="author-form" disabled={!editing.member && !editing.full_name.trim()}>Guardar</button>
          </>}
        >
          <form id="author-form" onSubmit={saveAuthor} className="form-grid">
            {!editing.member && <>
              <Field label="Nombre completo" required full><input className="input" value={editing.full_name} onChange={(e) => setEditing({ ...editing, full_name: e.target.value })} autoFocus placeholder="Dr. Nombre Apellido" /></Field>
              <Field label="Adscripción" full><input className="input" value={editing.affiliation} onChange={(e) => setEditing({ ...editing, affiliation: e.target.value })} placeholder="Departamento de Cirugía, Centro Médico ABC" /></Field>
              <Field label="Celular" hint="Para escribirle por WhatsApp desde Seguimiento" full><input className="input" type="tel" value={editing.phone} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} /></Field>
            </>}
            <Field label="Rol en el proyecto">
              <input className="input" list="roles" value={editing.role} onChange={(e) => setEditing({ ...editing, role: e.target.value })} autoFocus={!!editing.member} />
              <datalist id="roles">{MEMBER_ROLES.map((r) => <option key={r} value={r} />)}</datalist>
            </Field>
            <Field label="Orden de autoría" hint="1 es primer autor; vacío si no firma">
              <input className="input" type="number" min={1} max={99} value={editing.order} onChange={(e) => setEditing({ ...editing, order: e.target.value })} />
            </Field>
          </form>
        </Modal>
      )}

      {inviting && (
        <Modal title="Invitar residentes" onClose={() => setInviting(false)} footer={<>
          <button className="btn ghost" onClick={() => setInviting(false)}>Cancelar</button>
          <button className="btn primary" disabled={!picked.length} onClick={invite}>Invitar {picked.length || ''}</button>
        </>}>
          <input className="input" placeholder="Buscar" value={query} onChange={(e) => setQuery(e.target.value)} style={{ marginBottom: 10 }} autoFocus />
          {myDept !== null && (
            <label className="check small" style={{ marginBottom: 12 }}>
              <input type="checkbox" checked={sameDept} onChange={(e) => setSameDept(e.target.checked)} />
              <span>Solo {specialtyName(myDept)}</span>
            </label>
          )}
          <div className="stack" style={{ gap: 6, maxHeight: 380, overflow: 'auto' }}>
            {candidates.length === 0 && <div className="muted small">Sin residentes disponibles</div>}
            {candidates.map((p) => (
              <label key={p.id} className="check" style={{ padding: '10px 12px', borderRadius: 12, background: picked.includes(p.id) ? 'var(--brand-softer)' : undefined, transition: 'background .3s' }}>
                <input type="checkbox" checked={picked.includes(p.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((x) => x !== p.id))} />
                <span style={{ flex: 1 }}>
                  <span className="strong">{p.full_name}</span>
                  <span className="small muted"> R{p.residency_year}, {specialtyName(p.subspecialty_id) || specialtyName(p.specialty_id)}</span>
                </span>
                {p.match && <span className="chip brand">Afín</span>}
              </label>
            ))}
          </div>
        </Modal>
      )}
    </>
  )
}
