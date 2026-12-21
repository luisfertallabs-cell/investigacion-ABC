import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { useDirectory } from '../../lib/directory'
import { fmtDate } from '../../lib/format'
import type { PlanPreview, PlanShare, StudyPlan } from '../../lib/types'
import { Field, Modal, useToast } from '../ui'
import { Icon } from '../Icon'

/** Lista de personas con búsqueda; varias o una sola. */
function PeoplePicker({ picked, onChange, single }: { picked: string[]; onChange: (ids: string[]) => void; single?: boolean }) {
  const { profile, specialtyName } = useAuth()
  const people = useDirectory()
  const [query, setQuery] = useState('')
  const q = query.trim().toLowerCase()
  const list = people
    .filter((p) => p.id !== profile?.id && (!q || p.full_name.toLowerCase().includes(q)))
    .sort((a, b) => a.full_name.localeCompare(b.full_name))
    .slice(0, 60)
  const toggle = (id: string) => onChange(single ? [id] : picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id])
  return (
    <>
      <input className="input" placeholder="Buscar por nombre" value={query} onChange={(e) => setQuery(e.target.value)} style={{ marginBottom: 10 }} autoFocus />
      <div className="stack" style={{ gap: 6, maxHeight: 300, overflow: 'auto' }}>
        {!list.length && <div className="muted small">Sin resultados</div>}
        {list.map((p) => (
          <label key={p.id} className="check" style={{ padding: '10px 12px', borderRadius: 12, background: picked.includes(p.id) ? 'var(--brand-softer)' : undefined, transition: 'background .3s' }}>
            <input type={single ? 'radio' : 'checkbox'} name="persona" checked={picked.includes(p.id)} onChange={() => toggle(p.id)} />
            <span style={{ flex: 1 }}>
              <span className="strong">{p.full_name}</span>
              <span className="small muted">
                {p.residency_year ? ` R${p.residency_year}` : ''}{specialtyName(p.subspecialty_id) || specialtyName(p.specialty_id) ? `, ${specialtyName(p.subspecialty_id) || specialtyName(p.specialty_id)}` : ''}
              </span>
            </span>
          </label>
        ))}
      </div>
    </>
  )
}

/** Enviar un plan propio a una o varias personas. */
export function SendPlanModal({ plan, onClose }: { plan: Pick<StudyPlan, 'id' | 'title'>; onClose: () => void }) {
  const toast = useToast()
  const [picked, setPicked] = useState<string[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true)
    const { error } = await supabase.from('plan_shares').insert(picked.map((to) => ({ kind: 'envio', plan_id: plan.id, to_user: to, message: message.trim() })))
    setBusy(false)
    if (error) { toast(error.code === '23505' ? 'Ya tiene un envío pendiente de este plan' : error.message); return }
    toast(picked.length === 1 ? 'Plan enviado' : `Plan enviado a ${picked.length} personas`)
    onClose()
  }
  return (
    <Modal title="Compartir plan" onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancelar</button>
      <button className="btn primary" disabled={!picked.length || busy} onClick={send}><Icon name="send" />Enviar{picked.length > 1 ? ` a ${picked.length}` : ''}</button>
    </>}>
      <p className="small muted" style={{ marginBottom: 12 }}>
        Quien lo acepte recibe una copia de {plan.title} con temas, subtemas, guías y referencias, que empieza el día en que la acepta. Cada quien cambia su copia sin afectar la del otro.
      </p>
      <PeoplePicker picked={picked} onChange={setPicked} />
      <Field label="Mensaje (opcional)" full>
        <input className="input" maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Por ejemplo: es el que usé para el examen de R2" />
      </Field>
    </Modal>
  )
}

/** Pedirle a alguien que comparta uno de sus planes. */
export function RequestPlanModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const [picked, setPicked] = useState<string[]>([])
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const send = async () => {
    setBusy(true)
    const { error } = await supabase.from('plan_shares').insert({ kind: 'solicitud', to_user: picked[0], message: message.trim() })
    setBusy(false)
    if (error) { toast(error.code === '23505' ? 'Ya le pediste un plan y está pendiente' : error.message); return }
    toast('Solicitud enviada')
    onDone()
    onClose()
  }
  return (
    <Modal title="Pedir un plan de estudio" onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancelar</button>
      <button className="btn primary" disabled={!picked.length || busy} onClick={send}><Icon name="send" />Pedir</button>
    </>}>
      <p className="small muted" style={{ marginBottom: 12 }}>La persona elige cuál de sus planes compartir. Recibirás una copia tuya que empieza el día en que te la comparta.</p>
      <PeoplePicker picked={picked} onChange={setPicked} single />
      <Field label="¿Qué plan buscas? (opcional)" full>
        <input className="input" maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Por ejemplo: tu plan de colorrectal" />
      </Field>
    </Modal>
  )
}

/** Envíos y solicitudes: los que llegan para responder y los propios pendientes. */
export function SharesPanel({ plans, reloadKey, onChange }: { plans: StudyPlan[]; reloadKey: number; onChange: () => void }) {
  const { profile } = useAuth()
  const people = useDirectory()
  const toast = useToast()
  const nav = useNavigate()
  const [rows, setRows] = useState<PlanShare[]>([])
  const [previews, setPreviews] = useState<Record<string, PlanPreview | null>>({})
  const [choice, setChoice] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState('')
  const name = (id: string) => people.find((p) => p.id === id)?.full_name ?? 'Alguien'
  const mine = plans.filter((p) => p.user_id === profile?.id)

  const load = async () => {
    const since = new Date(Date.now() - 14 * 864e5).toISOString()
    const { data } = await supabase.from('plan_shares').select('*').or(`status.eq.pendiente,answered_at.gte.${since}`).order('created_at', { ascending: false }).limit(100)
    const list = (data as PlanShare[]) ?? []
    setRows(list)
    const need = list.filter((r) => r.kind === 'envio' && r.status === 'pendiente' && r.to_user === profile?.id)
    const got = await Promise.all(need.map(async (r) => [r.id, ((await supabase.rpc('plan_share_preview', { s: r.id })).data as PlanPreview | null) ?? null] as const))
    setPreviews(Object.fromEntries(got))
  }
  useEffect(() => { if (profile) load() }, [profile?.id, reloadKey]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!profile) return
    const ch = supabase.channel(`plan_shares:${profile.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'plan_shares' }, () => load())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const answer = async (r: PlanShare, accept: boolean) => {
    const plan = r.kind === 'solicitud' && accept ? (choice[r.id] || mine[0]?.id) : null
    if (r.kind === 'solicitud' && accept && !plan) { toast('Primero crea un plan para compartir'); return }
    setBusy(r.id)
    const { data, error } = await supabase.rpc('answer_plan_share', { s: r.id, accept, p_plan: plan })
    setBusy('')
    if (error) { toast(error.message); return }
    if (!accept) { toast('Listo'); load(); return }
    onChange()
    if (r.kind === 'envio') { toast('El plan ya es tuyo'); nav(`/estudio/plan/${data}`) }
    else { toast(`Compartiste tu plan con ${name(r.from_user)}`); load() }
  }
  const remove = async (r: PlanShare) => {
    await supabase.from('plan_shares').delete().eq('id', r.id)
    setRows((x) => x.filter((y) => y.id !== r.id))
  }

  const incoming = rows.filter((r) => r.to_user === profile?.id && r.status === 'pendiente')
  const outgoing = rows.filter((r) => r.from_user === profile?.id)
  if (!incoming.length && !outgoing.length) return null
  const planTitle = (id: string | null) => plans.find((p) => p.id === id)?.title ?? 'tu plan'

  return (
    <section className="section">
      <div className="section-head"><h2>Planes compartidos</h2></div>
      <div className="stack stagger" style={{ gap: 12 }}>
        {incoming.map((r) => {
          const pv = previews[r.id]
          return (
            <div key={r.id} className="card share-card">
              <div className="eyebrow">{r.kind === 'envio' ? 'Te enviaron un plan' : 'Te piden un plan'}</div>
              {r.kind === 'envio' ? (
                <>
                  <h3>{pv?.title ?? 'Plan de estudio'}</h3>
                  <p className="small muted">
                    De {name(r.from_user)}, {fmtDate(r.created_at)}
                    {pv ? `. ${pv.topics} ${pv.topics === 1 ? 'tema' : 'temas'}${pv.subtopics ? ` y ${pv.subtopics} subtemas` : ''}${pv.months ? ` en ${pv.months} ${pv.months === 1 ? 'mes' : 'meses'}` : ''}` : ''}
                  </p>
                  {r.message && <p className="share-msg">{r.message}</p>}
                  {pv && pv.sample.length > 0 && <p className="small" style={{ marginTop: 8 }}>{pv.sample.join(', ')}{pv.topics > pv.sample.length ? ' y más' : ''}</p>}
                  <p className="tiny muted" style={{ marginTop: 8 }}>
                    Si lo aceptas empieza hoy{pv?.start_date && pv.end_date ? ` y dura lo mismo que el original (${fmtDate(pv.start_date, { month: 'short', year: 'numeric' })} al ${fmtDate(pv.end_date, { month: 'short', year: 'numeric' })})` : ''}. Las fuentes, tarjetas y avance no se copian.
                  </p>
                </>
              ) : (
                <>
                  <h3>{name(r.from_user)} te pide uno de tus planes</h3>
                  {r.message && <p className="share-msg">{r.message}</p>}
                  {mine.length ? (
                    <Field label="Plan que compartes" full>
                      <select className="input" value={choice[r.id] ?? mine[0].id} onChange={(e) => setChoice({ ...choice, [r.id]: e.target.value })}>
                        {mine.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
                      </select>
                    </Field>
                  ) : <p className="small muted" style={{ marginTop: 8 }}>Aún no tienes planes propios para compartir.</p>}
                  <p className="tiny muted" style={{ marginTop: 8 }}>Recibe una copia independiente que empieza el día de hoy. Tu plan no cambia.</p>
                </>
              )}
              <div className="row" style={{ gap: 8, marginTop: 12 }}>
                <button className="btn primary sm" disabled={busy === r.id || (r.kind === 'solicitud' && !mine.length)} onClick={() => answer(r, true)}>
                  <Icon name="check" />{r.kind === 'envio' ? 'Aceptar' : 'Compartir'}
                </button>
                <button className="btn ghost sm" disabled={busy === r.id} onClick={() => answer(r, false)}>{r.kind === 'envio' ? 'Rechazar' : 'No por ahora'}</button>
              </div>
            </div>
          )
        })}
        {outgoing.length > 0 && (
          <ul className="share-out">
            {outgoing.map((r) => (
              <li key={r.id}>
                <span>
                  {r.kind === 'envio'
                    ? r.status === 'pendiente' ? `Enviaste ${planTitle(r.plan_id)} a ${name(r.to_user)}, sin responder`
                      : r.status === 'aceptada' ? `${name(r.to_user)} aceptó ${planTitle(r.plan_id)}` : `${name(r.to_user)} no aceptó ${planTitle(r.plan_id)}`
                    : r.status === 'pendiente' ? `Le pediste un plan a ${name(r.to_user)}, sin responder`
                      : r.status === 'aceptada' ? `${name(r.to_user)} te compartió un plan` : `${name(r.to_user)} no compartió un plan por ahora`}
                </span>
                {r.kind === 'solicitud' && r.status === 'aceptada' && r.copy_plan_id && (
                  <button className="btn quiet sm" onClick={() => nav(`/estudio/plan/${r.copy_plan_id}`)}>Abrir</button>
                )}
                <button className="btn quiet sm" onClick={() => remove(r)}>{r.status === 'pendiente' ? 'Retirar' : 'Quitar'}</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
