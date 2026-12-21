import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { proposeIdea } from '../lib/advisor'
import { useDirectory } from '../lib/directory'
import { studyType } from '../lib/roadmap'
import { fmtShort } from '../lib/format'
import type { Idea } from '../lib/types'
import { Empty, Field, Modal, Skeleton, useToast } from './ui'
import { Icon } from './Icon'
import ProposalView from './ProposalView'
import CaptureTools, { appendText } from './capture/CaptureTools'

const STATUS: Record<Idea['status'], { label: string; chip: string }> = {
  nueva: { label: 'Nueva', chip: 'outline' },
  evaluando: { label: 'Con propuesta', chip: 'brand' },
  convertida: { label: 'Ya es proyecto', chip: 'ok' },
  descartada: { label: 'Descartada', chip: 'outline' },
}

export default function IdeasPanel() {
  const { profile, specialtyName } = useAuth()
  const people = useDirectory()
  const toast = useToast()
  const nav = useNavigate()
  const [ideas, setIdeas] = useState<Idea[] | null>(null)
  const [editing, setEditing] = useState<Partial<Idea> | null>(null)
  const [asking, setAsking] = useState<string | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)

  async function load() {
    const { data } = await supabase.from('ideas').select('*').order('created_at', { ascending: false })
    setIdeas((data as Idea[]) ?? [])
  }
  useEffect(() => { load() }, [])

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!editing) return
    const payload = { title: editing.title?.trim() ?? '', description: editing.description?.trim() ?? '', shared: !!editing.shared }
    const { error } = editing.id ? await supabase.from('ideas').update(payload).eq('id', editing.id) : await supabase.from('ideas').insert(payload)
    if (error) return toast(error.message)
    setEditing(null); toast('Idea guardada'); load()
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

  if (!ideas || !profile) return <Skeleton h={110} n={3} />
  const mine = ideas.filter((i) => i.user_id === profile.id)
  const shared = ideas.filter((i) => i.user_id !== profile.id)
  const who = (id: string) => people.find((p) => p.id === id)?.full_name ?? ''

  const card = (i: Idea) => {
    const own = i.user_id === profile.id
    const s = studyType(i.proposal?.study_type)
    return (
      <div key={i.id} className={`card idea${i.status === 'descartada' ? ' dim' : ''}`}>
        <div className="row wrap" style={{ gap: 6 }}>
          <span className={`chip ${STATUS[i.status].chip}`}>{STATUS[i.status].label}</span>
          {s && <span className="chip outline">{s.name}</span>}
          {i.shared && own && <span className="chip outline">Compartida</span>}
          <span className="spacer" />
          {own && <button className="icon-btn" onClick={() => setEditing(i)} aria-label="Editar"><Icon name="edit" /></button>}
        </div>
        <h3 style={{ marginTop: 10 }}>{i.title}</h3>
        {i.description && <p className="small muted clamp3" style={{ marginTop: 4 }}>{i.description}</p>}
        <div className="tiny muted" style={{ marginTop: 6 }}>{own ? '' : `${who(i.user_id)}, `}{fmtShort(i.created_at.slice(0, 10))}</div>
        {i.proposal && (
          <>
            <button className="btn quiet sm" style={{ marginLeft: -10, marginTop: 6 }} onClick={() => setOpenId(openId === i.id ? null : i.id)}>
              <Icon name={openId === i.id ? 'up' : 'down'} size={14} />{openId === i.id ? 'Ocultar propuesta' : 'Ver propuesta'}
            </button>
            {openId === i.id && <ProposalView p={i.proposal} />}
          </>
        )}
        <div className="row wrap" style={{ gap: 8, marginTop: 12 }}>
          {own && i.status !== 'convertida' && (
            <button className="btn ghost sm" onClick={() => ask(i)} disabled={asking === i.id}><Icon name="spark" />{asking === i.id ? 'Pensando' : i.proposal ? 'Volver a proponer' : 'Pedir propuesta'}</button>
          )}
          {i.status === 'convertida' && i.project_id
            ? <Link className="btn ghost sm" to={`/proyectos/${i.project_id}`}>Abrir proyecto</Link>
            : i.status !== 'descartada' && <button className="btn primary sm" onClick={() => nav(`/proyectos/nuevo?idea=${i.id}`)}>Convertir en proyecto</button>}
          {own && i.status !== 'convertida' && (
            <button className="btn quiet sm" onClick={() => setStatus(i, i.status === 'descartada' ? 'nueva' : 'descartada')}>{i.status === 'descartada' ? 'Recuperar' : 'Descartar'}</button>
          )}
        </div>
      </div>
    )
  }

  return (
    <>
      <div className="row wrap" style={{ marginBottom: 18 }}>
        <p className="small muted" style={{ flex: 1, minWidth: 220 }}>Anota ideas al vuelo. El asesor las convierte en pregunta, diseño y ruta; con un clic se vuelven proyecto.</p>
        <button className="btn ghost sm" onClick={() => setEditing({ title: '', description: '', shared: false })}><Icon name="plus" />Idea</button>
      </div>
      {mine.length ? <div className="grid auto stagger">{mine.map(card)}</div> : <Empty icon="bulb">Aún no tienes ideas guardadas</Empty>}
      {shared.length > 0 && (
        <section className="section">
          <div className="section-head"><h2>Compartidas por otros residentes</h2></div>
          <div className="grid auto stagger">{shared.map(card)}</div>
        </section>
      )}

      {editing && (
        <Modal title={editing.id ? 'Editar idea' : 'Nueva idea'} onClose={() => setEditing(null)} footer={<>
          {editing.id && <button className="btn danger" onClick={remove} style={{ marginRight: 'auto' }}>Eliminar</button>}
          <button className="btn ghost" onClick={() => setEditing(null)}>Cancelar</button>
          <button className="btn primary" form="idea-form" disabled={!editing.title?.trim()}>Guardar</button>
        </>}>
          <form id="idea-form" onSubmit={save} className="stack" style={{ gap: 16 }}>
            <Field label="Idea" required><input className="input" value={editing.title ?? ''} onChange={(e) => setEditing({ ...editing, title: e.target.value })} autoFocus /></Field>
            <Field label="Detalles" hint="Qué observaste y qué quieres saber. Nunca nombres ni expedientes."><div className="field-capture"><textarea className="textarea" rows={5} value={editing.description ?? ''} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /><CaptureTools onText={(t) => setEditing((x) => (x ? { ...x, description: appendText(x.description ?? '', t) } : x))} /></div></Field>
            <label className="check"><input type="checkbox" checked={!!editing.shared} onChange={(e) => setEditing({ ...editing, shared: e.target.checked })} /><span>Compartir con otros residentes para buscar equipo</span></label>
          </form>
        </Modal>
      )}
    </>
  )
}
