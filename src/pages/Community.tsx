import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { useDirectory } from '../lib/directory'
import { usePresence } from '../lib/presence'
import { usePrograms, useProgramAdmins, type MyProgram } from '../lib/programs'
import { fmtDate, initials } from '../lib/format'
import { Empty, Field, Modal, Skeleton, useToast } from '../components/ui'
import { Icon } from '../components/Icon'

type Tab = 'programas' | 'personas'

/** Programas de residencia e investigación y directorio de personas registradas. */
export default function Community() {
  const [params, setParams] = useSearchParams()
  const tab = (params.get('tab') as Tab) || 'programas'
  return (
    <>
      <div className="page-head">
        <div><div className="eyebrow">Comunidad</div><h1>Programas y personas</h1></div>
      </div>
      <div className="tabs">
        <button className={tab === 'programas' ? 'on' : ''} onClick={() => setParams({ tab: 'programas' })}>Programas</button>
        <button className={tab === 'personas' ? 'on' : ''} onClick={() => setParams({ tab: 'personas' })}>Personas</button>
      </div>
      <div className="rise" key={tab}>{tab === 'programas' ? <Programs /> : <People />}</div>
    </>
  )
}

function Programs() {
  const { profile, isCoordinator, specialties } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const { items, reload } = usePrograms(profile?.id)
  const { admins } = useProgramAdmins()
  const [creating, setCreating] = useState(false)
  const [joining, setJoining] = useState<MyProgram | null>(null)
  const asksClasses = profile?.residency_year === 3 || profile?.residency_year === 4

  const join = async (p: MyProgram, wants: boolean | null = null) => {
    const { error } = await supabase.from('program_members').insert({ program_id: p.id, user_id: profile!.id, wants_classes: wants })
    if (error) toast(error.message); else { toast(p.open ? `Te diste de alta en ${p.name}` : 'Solicitud enviada a quien administra el programa'); setJoining(null); reload() }
  }
  const leave = async (p: MyProgram) => {
    if (!confirm(`¿Salir de ${p.name}?`)) return
    await supabase.from('program_members').delete().eq('program_id', p.id).eq('user_id', profile!.id)
    reload()
  }

  if (!items) return <Skeleton n={3} h={80} />
  const mine = items.filter((p) => p.my)
  const others = items.filter((p) => !p.my)
  const card = (p: MyProgram) => (
    <div key={p.id} className="card program">
      <div style={{ minWidth: 0, flex: 1 }}>
        <div className="row" style={{ gap: 8 }}>
          {p.my ? <Link to={`/comunidad/${p.id}`} className="strong">{p.name}</Link> : <span className="strong">{p.name}</span>}
          {p.my?.status === 'solicitado' && <span className="chip">Solicitud enviada</span>}
          {p.my?.role === 'admin' && <span className="chip brand">Administras</span>}
          {!p.open && <span className="chip">Con aprobación</span>}
        </div>
        <div className="small muted" style={{ marginTop: 4 }}>
          {[specialties.find((s) => s.id === p.specialty_id)?.name, p.start_date ? `${fmtDate(p.start_date, { month: 'short', year: 'numeric' })} al ${fmtDate(p.end_date, { month: 'short', year: 'numeric' })}` : ''].filter(Boolean).join(', ')}
        </div>
        {p.description && <p className="small" style={{ marginTop: 6 }}>{p.description}</p>}
        <p className="tiny muted" style={{ marginTop: 6 }}>{admins.get(p.id)?.length ? `Administran: ${admins.get(p.id)!.map((a) => a.full_name).join(', ')}` : 'Sin administrador'}</p>
      </div>
      <div className="row">
        {!p.my && <button className="btn primary sm" onClick={() => (asksClasses ? setJoining(p) : join(p))}>{p.open ? 'Darme de alta' : 'Solicitar'}</button>}
        {p.my?.status === 'aceptado' && <Link className="btn ghost sm" to={`/comunidad/${p.id}`}>Abrir</Link>}
        {p.my && <button className="btn quiet sm" onClick={() => leave(p)}>{p.my.status === 'solicitado' ? 'Retirar' : 'Salir'}</button>}
      </div>
    </div>
  )

  return (
    <div className="stack" style={{ gap: 24 }}>
      <div className="row wrap">
        <p className="small muted" style={{ flex: 1 }}>Un programa reúne a una generación o servicio (por ejemplo, Cirugía General ABC 2027 a 2028): ven sus integrantes, se escriben, comparten plan de estudio, documentos y guardias.</p>
        <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" />Nuevo programa</button>
      </div>
      <section>
        <div className="section-head"><h2>Mis programas</h2></div>
        {mine.length ? <div className="stack">{mine.map(card)}</div> : <p className="small muted">Aún no perteneces a ningún programa.</p>}
      </section>
      {others.length > 0 && (
        <section>
          <div className="section-head"><h2>Disponibles</h2></div>
          <div className="stack">{others.map(card)}</div>
        </section>
      )}
      {joining && (
        <Modal title={joining.name} onClose={() => setJoining(null)}
          footer={<><button className="btn ghost" onClick={() => join(joining, false)}>No por ahora</button><button className="btn primary" onClick={() => join(joining, true)}>Sí, quiero dar clases</button></>}>
          <p className="small">En el programa los R1 y R2 se reparten las clases por igual. Como R{profile?.residency_year} es opcional: ¿quieres que SARA también te incluya en el reparto? Puedes cambiarlo después en la pestaña Clases del programa.</p>
        </Modal>
      )}
      {creating && <NewProgram onClose={() => setCreating(false)} onCreated={(id) => { reload(); nav(`/comunidad/${id}`) }} isCoordinator={isCoordinator} />}
    </div>
  )
}

function NewProgram({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void; isCoordinator: boolean }) {
  const { profile, specialties } = useAuth()
  const toast = useToast()
  const y = new Date().getFullYear()
  const [f, setF] = useState({ name: '', description: '', specialty_id: profile?.specialty_id ?? null as number | null, start_date: `${y + 1}-03-01`, end_date: `${y + 2}-02-28`, open: true })
  const save = async () => {
    const { data, error } = await supabase.from('programs').insert({ ...f, name: f.name.trim() }).select('id').single()
    if (error) toast(error.message); else onCreated(data.id)
  }
  return (
    <Modal title="Nuevo programa" onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={f.name.trim().length < 3} onClick={save}>Crear</button></>}>
      <div className="form-grid">
        <Field label="Nombre" full><input className="input" autoFocus value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Investigación Cirugía General ABC 2027 a 2028" /></Field>
        <Field label="Descripción" full><textarea className="textarea" rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Field label="Especialidad">
          <select className="select" value={f.specialty_id ?? ''} onChange={(e) => setF({ ...f, specialty_id: e.target.value ? Number(e.target.value) : null })}>
            <option value="">Todas</option>
            {specialties.filter((s) => !s.parent_id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="Alta">
          <select className="select" value={f.open ? '1' : '0'} onChange={(e) => setF({ ...f, open: e.target.value === '1' })}>
            <option value="1">Libre al registrarse</option>
            <option value="0">Con mi aprobación</option>
          </select>
        </Field>
        <Field label="Inicio"><input type="date" className="input" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} /></Field>
        <Field label="Fin"><input type="date" className="input" value={f.end_date} onChange={(e) => setF({ ...f, end_date: e.target.value })} /></Field>
      </div>
      <p className="tiny muted" style={{ marginTop: 10 }}>Quedas como integrante; para administrarlo pide el código de autorización desde el programa. Quien se registre podrá elegir este programa en su registro.</p>
    </Modal>
  )
}

function People() {
  const { profile, specialtyName } = useAuth()
  const people = useDirectory()
  const { statusOf, lastSeen, online } = usePresence()
  const [q, setQ] = useState('')
  const [only, setOnly] = useState(false)
  const list = useMemo(() => people
    .filter((p) => p.id !== profile?.id)
    .filter((p) => !q || p.full_name.toLowerCase().includes(q.toLowerCase()))
    .filter((p) => !only || online.has(p.id))
    .sort((a, b) => Number(online.has(b.id)) - Number(online.has(a.id)) || a.full_name.localeCompare(b.full_name)), [people, q, only, online, profile?.id])

  return (
    <div className="stack">
      <div className="row wrap">
        <input className="input" style={{ maxWidth: 280 }} placeholder="Buscar persona" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="check small"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} />Solo en línea</label>
        <span className="spacer" />
        <span className="small muted">{people.length} registrados, {online.size} en línea</span>
      </div>
      {!people.length ? <Skeleton n={4} h={52} /> : !list.length ? <Empty icon="users">Sin resultados</Empty> : (
        <div className="list">
          {list.map((p) => {
            const st = statusOf(p.id)
            const reachable = online.has(p.id) || lastSeen.has(p.id)
            return (
              <div key={p.id} className="list-row">
                <div className="row" style={{ gap: 12, minWidth: 0 }}>
                  <span className={`avatar presence${st.online ? ' on' : ''}`}>{initials(p.full_name)}</span>
                  <div style={{ minWidth: 0 }}>
                    <div className="strong">{p.full_name}</div>
                    <div className="tiny muted">{[p.role === 'coordinador' ? 'Coordinación' : specialtyName(p.subspecialty_id) || specialtyName(p.specialty_id), p.residency_year ? `R${p.residency_year}` : '', reachable ? st.label : ''].filter(Boolean).join(', ')}</div>
                  </div>
                </div>
                {reachable && <Link className="btn quiet sm" to={`/mensajes?con=${p.id}`}><Icon name="message" />Escribir</Link>}
              </div>
            )
          })}
        </div>
      )}
      <p className="tiny muted">Puedes escribir y ver la conexión de quienes comparten contigo un proyecto, grupo o programa, y de coordinación.</p>
    </div>
  )
}
