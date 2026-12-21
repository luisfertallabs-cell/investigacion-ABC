import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { allCongresses, congressVisible, matchesUser } from '../lib/data'
import { daysUntil, fmtDate, fmtRange } from '../lib/format'
import type { Congress, CongressPlan, ResearchCall } from '../lib/types'
import { usePrograms } from '../lib/programs'
import { CallModal, DatesView } from '../components/congress/Dates'
import { milestones } from '../lib/roadmap'
import { DateBox, Deadline, Empty, Field, Modal, Skeleton, useToast } from '../components/ui'
import { Icon } from '../components/Icon'

type View = 'plan' | 'fechas' | 'convocatorias' | 'proximos' | 'pasados'
const VIEWS: { id: View; label: string }[] = [
  { id: 'plan', label: 'Mi plan' },
  { id: 'fechas', label: 'Calendario de fechas' },
  { id: 'convocatorias', label: 'Convocatorias abiertas' },
  { id: 'proximos', label: 'Próximos' },
  { id: 'pasados', label: 'Pasados' },
]

export default function Congresses() {
  const { profile, isCoordinator, specialties, specialtyName, refreshProfile } = useAuth()
  const toast = useToast()
  const [items, setItems] = useState<Congress[] | null>(null)
  const [params] = useSearchParams()
  const [view, setView] = useState<View>(() => (VIEWS.some((v) => v.id === params.get('tab')) ? params.get('tab') as View : 'convocatorias'))
  const { items: programs } = usePrograms(profile?.id)
  const [calls, setCalls] = useState<ResearchCall[]>([])
  const [call, setCall] = useState<Partial<ResearchCall> | null>(null)
  const [mine, setMine] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [editing, setEditing] = useState<Partial<Congress> | null>(null)
  const [prefs, setPrefs] = useState<number[] | null>(null)

  const [plans, setPlans] = useState<CongressPlan[]>([])
  const load = () => allCongresses().then(setItems)
  const loadCalls = () => supabase.from('research_calls').select('*').order('deadline').then((r) => setCalls((r.data as ResearchCall[]) ?? []))
  const loadPlans = () => supabase.from('congress_plans').select('*').then((r) => setPlans((r.data as CongressPlan[]) ?? []))
  useEffect(() => { load(); loadPlans(); loadCalls() }, [])
  useEffect(() => { if (plans.length && view === 'convocatorias' && !params.get('tab') && !sessionStorage.getItem('cong-view')) setView('plan') }, [plans.length]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!profile) return null
  // Coordinación y quien administra un programa cargan congresos y convocatorias; cada quien edita lo suyo.
  const adminOf = (programs ?? []).filter((p) => p.my?.role === 'admin' && p.my.status === 'aceptado')
  const canAdd = isCoordinator || adminOf.length > 0
  const canEdit = (c: Congress) => isCoordinator || (!!c.created_by && c.created_by === profile.id)
  const canEditCall = (k: ResearchCall) => isCoordinator || k.created_by === profile.id || (!!k.program_id && adminOf.some((p) => p.id === k.program_id))
  const openCalls = calls.filter((k) => (daysUntil(k.deadline) ?? -1) >= 0)
  const forMe = (c: Congress) => matchesUser(c.specialty_id, profile.specialty_id, profile.subspecialty_id, specialties) || !c.specialty_id
  const ends = (c: Congress) => daysUntil(c.end_date ?? c.start_date)

  const followed = profile.congress_subspecialties ?? []
  const planned = (items ?? []).filter((c) => plans.some((p) => p.congress_id === c.id) && (daysUntil(c.abstract_deadline) ?? (ends(c) ?? -1)) >= -1)
    .sort((a, b) => (a.abstract_deadline ?? a.start_date ?? '9').localeCompare(b.abstract_deadline ?? b.start_date ?? '9'))
  const list = view === 'plan' ? planned : (items ?? []).filter((c) => {
    if (!showAll && !congressVisible(c, followed, specialties)) return false
    if (mine && !forMe(c)) return false
    if (view === 'convocatorias') return (daysUntil(c.abstract_deadline) ?? -1) >= 0
    if (view === 'proximos') return (ends(c) ?? 1) >= 0
    return (ends(c) ?? 1) < 0
  }).sort((a, b) => {
    if (view === 'convocatorias') return (a.abstract_deadline ?? '9').localeCompare(b.abstract_deadline ?? '9')
    if (view === 'pasados') return (b.start_date ?? '').localeCompare(a.start_date ?? '')
    return (a.start_date ?? '9').localeCompare(b.start_date ?? '9')
  })

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!editing?.name) return
    const { id, ...rest } = editing
    const payload = {
      name: rest.name, acronym: rest.acronym || null, society: rest.society || null, specialty_id: rest.specialty_id || null,
      city: rest.city || null, country: rest.country || null, start_date: rest.start_date || null, end_date: rest.end_date || null,
      abstract_deadline: rest.abstract_deadline || null, url: rest.url || null, confirmed: rest.confirmed ?? true,
    }
    const { error } = id ? await supabase.from('congresses').update(payload).eq('id', id) : await supabase.from('congresses').insert(payload)
    if (error) return toast(error.message)
    setEditing(null); toast('Congreso guardado'); load()
  }

  async function remove() {
    if (!editing?.id || !confirm('¿Eliminar congreso? Se puede restaurar en Eliminados durante 30 días.')) return
    await supabase.from('congresses').delete().eq('id', editing.id)
    setEditing(null); load()
  }

  const planOf = (id: string) => plans.find((p) => p.congress_id === id)
  async function toggleStar(c: Congress) {
    const p = planOf(c.id)
    const { error } = p
      ? await supabase.from('congress_plans').delete().eq('user_id', profile!.id).eq('congress_id', c.id)
      : await supabase.from('congress_plans').insert({ congress_id: c.id })
    if (error) return toast(error.message)
    toast(p ? 'Quitado de tu plan' : 'Agregado a tu plan, con hitos internos')
    loadPlans()
  }
  async function decide(c: Congress, decision: CongressPlan['decision']) {
    await supabase.from('congress_plans').update({ decision }).eq('user_id', profile!.id).eq('congress_id', c.id)
    loadPlans()
  }

  async function savePrefs() {
    const { error } = await supabase.from('profiles').update({ congress_subspecialties: prefs ?? [] }).eq('id', profile!.id)
    if (error) return toast(error.message)
    await refreshProfile()
    setPrefs(null); toast('Preferencias guardadas')
  }

  const set = (p: Partial<Congress>) => setEditing((e) => ({ ...e, ...p }))
  const roots = specialties.filter((s) => !s.parent_id)

  return (
    <>
      <div className="page-head">
        <h1>Congresos</h1>
        <div className="row wrap">
          <label className="check small"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />Mi área</label>
          {isCoordinator && <label className="check small"><input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />Ver todos</label>}
          <button className="btn ghost sm" onClick={() => setPrefs(followed)}>Subespecialidades{followed.length ? ` (${followed.length})` : ''}</button>
          {canAdd && <button className="btn ghost" onClick={() => setCall({ kind: 'convocatoria' })}><Icon name="plus" />Convocatoria</button>}
          {canAdd && <button className="btn primary" onClick={() => setEditing({ confirmed: true })}><Icon name="plus" />Congreso</button>}
        </div>
      </div>

      <div className="tabs">
        {VIEWS.map((v) => <button key={v.id} className={view === v.id ? 'on' : ''} onClick={() => { sessionStorage.setItem('cong-view', v.id); setView(v.id) }}>{v.label}{v.id === 'plan' && planned.length ? ` (${planned.length})` : ''}</button>)}
      </div>

      {view === 'convocatorias' && openCalls.length > 0 && (
        <section className="calls-strip">
          <div className="eyebrow" style={{ marginBottom: 8 }}>Becas, premios y concursos</div>
          <div className="stack" style={{ gap: 8 }}>
            {openCalls.slice(0, 6).map((k) => (
              <div key={k.id} className="call-row">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="strong">{k.title}</div>
                  <div className="tiny muted">{[k.organizer, `cierra el ${fmtDate(k.deadline)}`].filter(Boolean).join(', ')}</div>
                </div>
                <Deadline date={k.deadline} />
                {k.url && <a className="icon-btn" href={k.url} target="_blank" rel="noreferrer" aria-label="Sitio oficial"><Icon name="link" /></a>}
                {canEditCall(k) && <button className="icon-btn" onClick={() => setCall(k)} aria-label="Editar"><Icon name="edit" /></button>}
              </div>
            ))}
          </div>
        </section>
      )}
      {view === 'plan' && <p className="small muted" style={{ marginBottom: 16 }}>Marca con estrella los congresos a los que quieres mandar trabajos. La plataforma calcula hitos internos desde el cierre (planear 90 días antes, borrador 30, revisión 14, envío 3) y te avisa en Seguimiento.</p>}
      {view === 'fechas' ? (!items ? <Skeleton h={100} n={4} /> : (
        <>
          <p className="small muted" style={{ marginBottom: 16 }}>Cierres de envío, congresos, becas, premios y concursos de los próximos 12 meses. {canAdd ? 'Como administrador puedes agregar convocatorias y congresos.' : 'Los administradores de cada programa las mantienen al día.'}</p>
          <DatesView congresses={(items ?? []).filter((c) => showAll || congressVisible(c, followed, specialties) || plans.some((p) => p.congress_id === c.id)).filter((c) => !mine || forMe(c))} calls={calls} canEditCall={canEditCall} onEditCall={(k) => setCall(k)} />
        </>
      )) : !items ? <Skeleton h={100} n={4} /> : !list.length ? <Empty icon="calendar">{view === 'plan' ? 'Aún no marcas congresos con estrella' : 'Sin congresos en esta vista'}</Empty> : (
        <div className="stack stagger" key={view + String(mine) + String(showAll)}>
          {list.map((c) => {
            const callOpen = (daysUntil(c.abstract_deadline) ?? -1) >= 0
            return (
              <div key={c.id} className="card row" style={{ alignItems: 'flex-start', gap: 18 }}>
                <DateBox date={c.start_date} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="row wrap" style={{ gap: 8 }}>
                    <h3>{c.acronym ?? c.name}</h3>
                    {forMe(c) && c.specialty_id && <span className="chip brand">Tu área</span>}
                    {!c.confirmed && <span className="chip outline">Por confirmar</span>}
                  </div>
                  <div className="muted small" style={{ marginTop: 2 }}>{c.acronym ? c.name : c.society}</div>
                  <div className="row wrap small" style={{ gap: 18, marginTop: 12, color: 'var(--ink-2)' }}>
                    <span className="row" style={{ gap: 6 }}><Icon name="calendar" size={15} />{fmtRange(c.start_date, c.end_date)}</span>
                    {(c.city || c.country) && <span className="row" style={{ gap: 6 }}><Icon name="pin" size={15} />{[c.city, c.country].filter(Boolean).join(', ')}</span>}
                    {c.specialty_id && <span className="muted">{specialtyName(c.specialty_id)}</span>}
                  </div>
                  {c.abstract_deadline && (
                    <div className="row wrap small" style={{ gap: 8, marginTop: 10 }}>
                      <span className="muted">Envío de trabajos</span>
                      <span className="strong">{fmtDate(c.abstract_deadline)}</span>
                      {callOpen ? <Deadline date={c.abstract_deadline} /> : <span className="chip">Cerrado</span>}
                    </div>
                  )}
                  {planOf(c.id) && c.abstract_deadline && callOpen && (() => {
                    const ms = milestones(c.abstract_deadline)
                    const next = ms.find((m) => (daysUntil(m.date) ?? -1) >= 0)
                    return (
                      <>
                        <div className="milestones">
                          {ms.map((m) => {
                            const past = (daysUntil(m.date) ?? 0) < 0
                            return (
                              <div key={m.key} className={`ms${past ? ' past' : ''}${next?.key === m.key ? ' next' : ''}`} title={m.hint}>
                                <b>{m.label}</b><span>{fmtDate(m.date, { day: 'numeric', month: 'short' })}</span>
                              </div>
                            )
                          })}
                        </div>
                        <div className="row wrap small" style={{ gap: 8, marginTop: 10 }}>
                          <span className="muted">¿Mandamos trabajo?</span>
                          <select className="select sm" value={planOf(c.id)!.decision} onChange={(e) => decide(c, e.target.value as CongressPlan['decision'])} style={{ width: 'auto' }}>
                            <option value="por_decidir">Por decidir</option><option value="si">Sí mandamos</option><option value="no">No esta vez</option>
                          </select>
                        </div>
                      </>
                    )
                  })()}
                </div>
                <div className="row" style={{ gap: 2 }}>
                  <button className={`icon-btn star${planOf(c.id) ? ' on' : ''}`} onClick={() => toggleStar(c)} aria-label={planOf(c.id) ? 'Quitar de mi plan' : 'Agregar a mi plan'} aria-pressed={!!planOf(c.id)}><Icon name="star" /></button>
                  {c.url && <a className="icon-btn" href={c.url} target="_blank" rel="noreferrer" aria-label="Sitio oficial"><Icon name="link" /></a>}
                  {canEdit(c) && <button className="icon-btn" onClick={() => setEditing(c)} aria-label="Editar"><Icon name="edit" /></button>}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <p className="tiny muted" style={{ marginTop: 22 }}>Se muestran congresos de cirugía general y especialidades quirúrgicas. Los de subespecialidad aparecen solo si los activas.</p>

      {prefs && (
        <Modal title="Congresos de subespecialidad" onClose={() => setPrefs(null)} footer={<>
          <button className="btn ghost" onClick={() => setPrefs(null)}>Cancelar</button>
          <button className="btn primary" onClick={savePrefs}>Guardar</button>
        </>}>
          <p className="small muted" style={{ marginBottom: 16 }}>Activa las subespecialidades cuyos congresos quieres ver además de los generales.</p>
          <div className="stack" style={{ gap: 18 }}>
            {roots.filter((r) => specialties.some((s) => s.parent_id === r.id)).map((r) => (
              <div key={r.id}>
                <div className="tiny muted strong" style={{ marginBottom: 8 }}>{r.name}</div>
                <div className="segmented">
                  {specialties.filter((s) => s.parent_id === r.id).map((s) => {
                    const on = prefs.includes(s.id)
                    const n = (items ?? []).filter((c) => c.specialty_id === s.id && (ends(c) ?? 1) >= 0).length
                    return (
                      <button type="button" key={s.id} className={on ? 'on' : ''} aria-pressed={on} onClick={() => setPrefs(on ? prefs.filter((x) => x !== s.id) : [...prefs, s.id])}>
                        {s.name}{n ? ` (${n})` : ''}
                      </button>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        </Modal>
      )}

      {call && <CallModal call={call} programs={programs ?? []} isCoordinator={isCoordinator} onClose={() => setCall(null)} onSaved={() => { setCall(null); loadCalls() }} />}

      {editing && (
        <Modal wide title={editing.id ? 'Editar congreso' : 'Nuevo congreso'} onClose={() => setEditing(null)} footer={<>
          {editing.id && <button className="btn danger" onClick={remove} style={{ marginRight: 'auto' }}>Eliminar</button>}
          <button className="btn ghost" onClick={() => setEditing(null)}>Cancelar</button>
          <button className="btn primary" form="congress-form" disabled={!editing.name?.trim()}>Guardar</button>
        </>}>
          <form id="congress-form" onSubmit={save} className="form-grid">
            <Field label="Nombre" required full><input className="input" value={editing.name ?? ''} onChange={(e) => set({ name: e.target.value })} autoFocus /></Field>
            <Field label="Siglas"><input className="input" value={editing.acronym ?? ''} onChange={(e) => set({ acronym: e.target.value })} placeholder="SAGES 2027" /></Field>
            <Field label="Sociedad"><input className="input" value={editing.society ?? ''} onChange={(e) => set({ society: e.target.value })} /></Field>
            <Field label="Área">
              <select className="select" value={editing.specialty_id ?? ''} onChange={(e) => set({ specialty_id: Number(e.target.value) || null })}>
                <option value="">General</option>
                {roots.map((r) => (
                  <optgroup key={r.id} label={r.name}>
                    <option value={r.id}>{r.name}</option>
                    {specialties.filter((s) => s.parent_id === r.id).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </optgroup>
                ))}
              </select>
            </Field>
            <Field label="Sitio oficial"><input className="input" type="url" value={editing.url ?? ''} onChange={(e) => set({ url: e.target.value })} placeholder="https://" /></Field>
            <Field label="Ciudad"><input className="input" value={editing.city ?? ''} onChange={(e) => set({ city: e.target.value })} /></Field>
            <Field label="País"><input className="input" value={editing.country ?? ''} onChange={(e) => set({ country: e.target.value })} /></Field>
            <Field label="Inicio"><input className="input" type="date" value={editing.start_date ?? ''} onChange={(e) => set({ start_date: e.target.value })} /></Field>
            <Field label="Fin"><input className="input" type="date" value={editing.end_date ?? ''} min={editing.start_date ?? undefined} onChange={(e) => set({ end_date: e.target.value })} /></Field>
            <Field label="Fecha límite de envío"><input className="input" type="date" value={editing.abstract_deadline ?? ''} onChange={(e) => set({ abstract_deadline: e.target.value })} /></Field>
            <label className="check" style={{ alignSelf: 'end', height: 44 }}>
              <input type="checkbox" checked={editing.confirmed ?? true} onChange={(e) => set({ confirmed: e.target.checked })} />
              <span>Fechas confirmadas</span>
            </label>
          </form>
        </Modal>
      )}
    </>
  )
}
