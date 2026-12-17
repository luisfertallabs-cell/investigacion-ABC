import { useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { initials } from '../lib/format'
import type { Group, GroupMember, Profile } from '../lib/types'
import { Empty, Field, Modal, Skeleton, useToast } from './ui'
import { Icon } from './Icon'

// Grupos (generaciones, servicios, equipos de guardia): sus integrantes comparten un calendario.
export default function GroupsPanel({ people }: { people: Profile[] }) {
  const { specialtyName } = useAuth()
  const toast = useToast()
  const [groups, setGroups] = useState<Group[] | null>(null)
  const [members, setMembers] = useState<GroupMember[]>([])
  const [editing, setEditing] = useState<{ id?: string; name: string; description: string; members: string[] } | null>(null)
  const [query, setQuery] = useState('')

  async function load() {
    const [{ data: g }, { data: m }] = await Promise.all([
      supabase.from('groups').select('*').order('name'),
      supabase.from('group_members').select('group_id,user_id'),
    ])
    setGroups((g as Group[]) ?? [])
    setMembers((m as GroupMember[]) ?? [])
  }
  useEffect(() => { load() }, [])

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!editing?.name.trim()) return
    const payload = { name: editing.name.trim(), description: editing.description.trim() }
    let id = editing.id
    if (id) {
      const { error } = await supabase.from('groups').update(payload).eq('id', id)
      if (error) return toast(error.message)
    } else {
      const { data, error } = await supabase.from('groups').insert(payload).select().single()
      if (error) return toast(error.message)
      id = (data as Group).id
    }
    const before = members.filter((m) => m.group_id === id).map((m) => m.user_id)
    const add = editing.members.filter((u) => !before.includes(u))
    const drop = before.filter((u) => !editing.members.includes(u))
    if (add.length) await supabase.from('group_members').insert(add.map((user_id) => ({ group_id: id, user_id })))
    if (drop.length) await supabase.from('group_members').delete().eq('group_id', id!).in('user_id', drop)
    setEditing(null); toast('Grupo guardado'); load()
  }

  async function remove() {
    if (!editing?.id || !confirm('¿Eliminar grupo y sus eventos? Se puede restaurar en Eliminados durante 30 días.')) return
    await supabase.from('groups').delete().eq('id', editing.id)
    setEditing(null); load()
  }

  if (!groups) return <Skeleton h={80} n={2} />
  const name = (id: string) => people.find((p) => p.id === id)?.full_name ?? ''
  const filtered = people.filter((p) => p.full_name.toLowerCase().includes(query.toLowerCase()))

  return (
    <>
      <div className="row" style={{ marginBottom: 18 }}>
        <p className="small muted" style={{ flex: 1 }}>Los integrantes de cada grupo ven y publican eventos en su calendario compartido.</p>
        <button className="btn primary sm" onClick={() => setEditing({ name: '', description: '', members: [] })}><Icon name="plus" />Grupo</button>
      </div>
      {!groups.length ? <Empty icon="users">Crea un grupo, por ejemplo una generación o un servicio</Empty> : (
        <div className="grid auto stagger">
          {groups.map((g) => {
            const ms = members.filter((m) => m.group_id === g.id)
            return (
              <button key={g.id} className="card link" style={{ textAlign: 'left', cursor: 'pointer' }}
                onClick={() => setEditing({ id: g.id, name: g.name, description: g.description, members: ms.map((m) => m.user_id) })}>
                <h3>{g.name}</h3>
                {g.description && <div className="small muted" style={{ marginTop: 4 }}>{g.description}</div>}
                <div className="row" style={{ marginTop: 14, gap: 0 }}>
                  {ms.slice(0, 6).map((m) => <span key={m.user_id} className="avatar stacked" title={name(m.user_id)}>{initials(name(m.user_id))}</span>)}
                  <span className="small muted" style={{ marginLeft: 10 }}>{ms.length} integrantes</span>
                </div>
              </button>
            )
          })}
        </div>
      )}

      {editing && (
        <Modal title={editing.id ? 'Editar grupo' : 'Nuevo grupo'} onClose={() => setEditing(null)} footer={<>
          {editing.id && <button className="btn danger" onClick={remove} style={{ marginRight: 'auto' }}>Eliminar</button>}
          <button className="btn ghost" onClick={() => setEditing(null)}>Cancelar</button>
          <button className="btn primary" form="group-form" disabled={!editing.name.trim()}>Guardar</button>
        </>}>
          <form id="group-form" onSubmit={save} className="stack" style={{ gap: 16 }}>
            <Field label="Nombre" required><input className="input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="Residentes R2 Cirugía General" autoFocus /></Field>
            <Field label="Descripción"><input className="input" value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></Field>
            <div className="field">
              <span>Integrantes ({editing.members.length})</span>
              <input className="input" placeholder="Buscar" value={query} onChange={(e) => setQuery(e.target.value)} />
              <div className="stack" style={{ gap: 4, maxHeight: 300, overflow: 'auto', marginTop: 6 }}>
                {filtered.map((p) => {
                  const on = editing.members.includes(p.id)
                  return (
                    <label key={p.id} className="check" style={{ padding: '8px 10px', borderRadius: 10, background: on ? 'var(--brand-softer)' : undefined, transition: 'background .3s' }}>
                      <input type="checkbox" checked={on} onChange={() => setEditing({ ...editing, members: on ? editing.members.filter((x) => x !== p.id) : [...editing.members, p.id] })} />
                      <span style={{ flex: 1 }}><span className="strong">{p.full_name}</span><span className="small muted"> {p.residency_year ? `R${p.residency_year}, ` : ''}{specialtyName(p.specialty_id)}</span></span>
                    </label>
                  )
                })}
              </div>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
