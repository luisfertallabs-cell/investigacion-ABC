import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { usePrograms } from '../lib/programs'
import { allCongresses } from '../lib/data'
import { ALL_STAGES, stageLabel } from '../lib/stages'
import { fmtDate } from '../lib/format'
import type { Congress, OverviewRow, ProjectPhase, ResearchCall, ResearchTemplate } from '../lib/types'
import { CallModal, DatesView } from '../components/congress/Dates'
import { Deadline, Empty, Field, Modal, Progress, Skeleton, useToast } from '../components/ui'
import { Icon } from '../components/Icon'

type Tab = 'proyectos' | 'plantillas' | 'fechas'
type Filter = 'todos' | 'detenidos' | 'bloqueo' | 'vencidas'
const WEEK = 7 * 86400000

const weeksSince = (iso: string | null) => (iso ? Math.floor((Date.now() - new Date(iso).getTime()) / WEEK) : null)
const isStalled = (r: OverviewRow) => {
  if (r.phase === 'publicado' || r.status === 'cerrado') return false
  const w = weeksSince(r.last_activity_at ?? r.created_at)
  return w !== null && w >= (r.stall_weeks ?? 3)
}
const sinceText = (iso: string | null) => {
  const w = weeksSince(iso)
  if (w === null) return 'Sin movimiento registrado'
  if (w === 0) return 'Movimiento esta semana'
  return `Último movimiento hace ${w} ${w === 1 ? 'semana' : 'semanas'}`
}

/** Panel de investigación: para administradores de programa y coordinación. Acompañar, no vigilar. */
export default function ResearchPanel() {
  const { profile, isCoordinator } = useAuth()
  const { items: programs } = usePrograms(profile?.id)
  const adminOf = useMemo(() => (programs ?? []).filter((p) => p.my?.role === 'admin' && p.my.status === 'aceptado'), [programs])
  const [tab, setTab] = useState<Tab>('proyectos')
  const [prog, setProg] = useState('')

  if (!profile || programs === null) return <Skeleton />
  if (!isCoordinator && !adminOf.length) return <Navigate to="/proyectos" replace />
  const scope = isCoordinator ? (programs ?? []) : adminOf

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Investigación</div>
          <h1>Panel de investigación</h1>
          <p className="muted">Cómo van los proyectos de tus residentes, sin rankings. Para acompañar a quien se detuvo.</p>
        </div>
        {scope.length > 0 && (
          <select className="select" value={prog} onChange={(e) => setProg(e.target.value)} aria-label="Programa">
            {isCoordinator ? <option value="">Todos los proyectos</option> : <option value="">Todos mis programas</option>}
            {scope.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
      </div>
      <div className="tabs">
        {([['proyectos', 'Proyectos'], ['plantillas', 'Plantillas'], ['fechas', 'Fechas y convocatorias']] as [Tab, string][])
          .map(([id, label]) => <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      {tab === 'proyectos' && <Overview prog={prog} />}
      {tab === 'plantillas' && <Templates prog={prog} />}
      {tab === 'fechas' && <Dates />}
    </>
  )
}

function Overview({ prog }: { prog: string }) {
  const { profile, isCoordinator } = useAuth()
  const toast = useToast()
  const [rows, setRows] = useState<OverviewRow[] | null>(null)
  const [filter, setFilter] = useState<Filter>('todos')
  const [stage, setStage] = useState<ProjectPhase | ''>('')
  const [q, setQ] = useState('')
  const [nudge, setNudge] = useState<{ row: OverviewRow; text: string } | null>(null)

  const load = () => supabase.rpc('research_overview', { prog: prog || null }).then(({ data, error }) => {
    if (error) toast(error.message.includes('research_overview') ? 'Falta aplicar la migración del panel de investigación' : error.message)
    setRows((data as OverviewRow[] | null) ?? [])
  })
  useEffect(() => { setRows(null); load() }, [prog]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!rows) return <Skeleton />
  const active = rows.filter((r) => r.status !== 'cerrado' && r.phase !== 'publicado')
  const counts = {
    detenidos: rows.filter(isStalled).length,
    bloqueo: rows.filter((r) => !!r.blocker).length,
    vencidas: rows.filter((r) => r.tasks_overdue > 0).length,
  }
  const byStage = ALL_STAGES.map((s) => ({ s, n: rows.filter((r) => r.phase === s.key).length })).filter((x) => x.n)
  const term = q.trim().toLowerCase()
  const list = rows.filter((r) =>
    (filter === 'todos' || (filter === 'detenidos' && isStalled(r)) || (filter === 'bloqueo' && !!r.blocker) || (filter === 'vencidas' && r.tasks_overdue > 0))
    && (!stage || r.phase === stage)
    && (!term || r.title.toLowerCase().includes(term) || r.team.some((m) => m.name.toLowerCase().includes(term))))
    .sort((a, b) => Number(isStalled(b)) - Number(isStalled(a)))

  const send = async () => {
    if (!nudge) return
    const { data, error } = await supabase.rpc('nudge_project', { p: nudge.row.id, msg: nudge.text })
    if (error) { toast(error.message); return }
    toast(data === 'reciente' ? 'Ya les escribiste esta semana' : 'Mensaje enviado al equipo')
    setNudge(null)
    load()
  }
  const canOpen = (r: OverviewRow) => isCoordinator || r.team.some((m) => m.id === profile?.id)

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="activity-stats">
        <div className="card stat"><b>{active.length}</b><span className="muted small">en curso</span></div>
        <div className="card stat"><b>{counts.detenidos}</b><span className="muted small">sin movimiento</span></div>
        <div className="card stat"><b>{counts.bloqueo}</b><span className="muted small">con bloqueo</span></div>
        <div className="card stat"><b>{rows.filter((r) => r.phase === 'publicado').length}</b><span className="muted small">publicados o presentados</span></div>
      </div>

      {byStage.length > 0 && (
        <div className="card flat">
          <div className="tiny muted" style={{ marginBottom: 10 }}>Por etapa</div>
          <div className="pill-row" style={{ flexWrap: 'wrap' }}>
            <button className={`pill${!stage ? ' on' : ''}`} onClick={() => setStage('')}>Todas <span className="n">{rows.length}</span></button>
            {byStage.map(({ s, n }) => (
              <button key={s.key} className={`pill${stage === s.key ? ' on' : ''}`} onClick={() => setStage(stage === s.key ? '' : s.key)}>{s.label} <span className="n">{n}</span></button>
            ))}
          </div>
        </div>
      )}

      <div className="toolbar">
        <div className="chips">
          {([['todos', 'Todos'], ['detenidos', `Sin movimiento (${counts.detenidos})`], ['bloqueo', `Con bloqueo (${counts.bloqueo})`], ['vencidas', `Con tareas vencidas (${counts.vencidas})`]] as [Filter, string][])
            .map(([id, label]) => <button key={id} className={`chip${filter === id ? ' on' : ''}`} onClick={() => setFilter(id)}>{label}</button>)}
        </div>
        <input className="input sm" style={{ flex: 1, minWidth: 160 }} placeholder="Buscar proyecto o residente" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {!list.length ? (
        <Empty icon="folder">{rows.length ? 'Nada con esos filtros' : 'Aún no hay proyectos de los integrantes de tus programas'}</Empty>
      ) : (
        <div className="stack stagger" style={{ gap: 12 }}>
          {list.map((r) => {
            const stalled = isStalled(r)
            const pct = r.tasks_total ? Math.round((r.tasks_done / r.tasks_total) * 100) : 0
            const nudgedRecently = !!r.admin_nudged_at && Date.now() - new Date(r.admin_nudged_at).getTime() < WEEK
            return (
              <div key={r.id} className={`card panel-row${stalled ? ' stalled' : ''}`}>
                <div className="panel-main">
                  <div className="row" style={{ gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                    <span className="dates-dot" style={r.color ? { background: r.color } : undefined} />
                    {canOpen(r) ? <Link className="strong" to={`/proyectos/${r.id}`}>{r.title}</Link> : <span className="strong">{r.title}</span>}
                    <span className="chip brand">{stageLabel(r.phase)}</span>
                    {stalled && <span className="chip soon">Sin movimiento</span>}
                  </div>
                  <div className="small muted">{r.team.map((m) => m.name).join(', ') || 'Sin integrantes'}</div>
                  {r.blocker && <div className="small" style={{ color: 'var(--late)' }}>Bloqueo: {r.blocker}</div>}
                  <div className="panel-meta tiny muted">
                    <span className={stalled ? 'soon-text' : ''}>{sinceText(r.last_activity_at)}</span>
                    {r.tasks_total > 0 && <span>{r.tasks_done} de {r.tasks_total} tareas</span>}
                    {r.tasks_overdue > 0 && <span style={{ color: 'var(--late)' }}>{r.tasks_overdue} vencidas</span>}
                    {r.records > 0 && <span>{r.records} registros</span>}
                    {r.submission && <span>{r.submission}</span>}
                  </div>
                  {r.tasks_total > 0 && <div style={{ maxWidth: 320 }}><Progress value={pct} /></div>}
                </div>
                <div className="panel-side">
                  {r.target_date && <Deadline date={r.target_date} />}
                  {nudgedRecently
                    ? <span className="tiny muted">Les escribiste el {fmtDate(r.admin_nudged_at!.slice(0, 10), { day: 'numeric', month: 'short' })}</span>
                    : <button className="btn ghost sm" onClick={() => setNudge({ row: r, text: `Solo para saber cómo van con ${stageLabel(r.phase)}. Si algo los detiene, cuéntenme o pregúntenle a la asesora.` })}><Icon name="chat" />Preguntar cómo va</button>}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {nudge && (
        <Modal title="Preguntar cómo va" onClose={() => setNudge(null)}
          footer={<button className="btn primary" onClick={send} disabled={!nudge.text.trim()}>Enviar al equipo</button>}>
          <p className="small muted" style={{ marginBottom: 12 }}>Le llega como aviso a todo el equipo de «{nudge.row.title}». Un mensaje por semana como máximo.</p>
          <Field label="Mensaje" full>
            <textarea rows={4} maxLength={400} value={nudge.text} onChange={(e) => setNudge({ ...nudge, text: e.target.value })} />
          </Field>
        </Modal>
      )}
    </div>
  )
}

function Templates({ prog }: { prog: string }) {
  const { profile, isCoordinator } = useAuth()
  const { items: programs } = usePrograms(profile?.id)
  const toast = useToast()
  const [items, setItems] = useState<ResearchTemplate[] | null>(null)
  const [edit, setEdit] = useState<Partial<ResearchTemplate> | null>(null)
  const adminOf = (programs ?? []).filter((p) => isCoordinator || (p.my?.role === 'admin' && p.my.status === 'aceptado'))
  const load = () => supabase.from('research_templates').select('*').order('title').then(({ data, error }) => {
    if (error) toast(error.message.includes('research_templates') ? 'Falta aplicar la migración del panel de investigación' : error.message)
    setItems((data as ResearchTemplate[] | null) ?? [])
  })
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (!items) return <Skeleton />
  const shown = items.filter((t) => !prog || !t.program_id || t.program_id === prog)
  const canEdit = (t: ResearchTemplate) => isCoordinator || t.created_by === profile?.id || (!!t.program_id && adminOf.some((p) => p.id === t.program_id))
  const progName = (id: string | null) => (id ? (programs ?? []).find((p) => p.id === id)?.name ?? 'Programa' : 'Para todos')

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row" style={{ justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <p className="muted small" style={{ maxWidth: 620 }}>Formatos del hospital o del programa (protocolo del comité, consentimiento, hoja de recolección). Aparecen en la etapa que elijas, junto a las plantillas de SARA. Se comparten como enlace de Google Drive o Docs.</p>
        <button className="btn primary" onClick={() => setEdit({ stage: 'protocolo', program_id: prog || adminOf[0]?.id || null })}><Icon name="plus" />Plantilla</button>
      </div>
      {!shown.length ? <Empty icon="doc">Aún no hay plantillas propias</Empty> : (
        <div className="card flush">
          {ALL_STAGES.filter((s) => shown.some((t) => t.stage === s.key)).map((s) => (
            <div key={s.key}>
              <div className="dates-title tiny muted" style={{ padding: '14px 20px 0', fontSize: 12 }}>{s.label}</div>
              {shown.filter((t) => t.stage === s.key).map((t) => (
                <div key={t.id} className="dates-row">
                  <span className="doc-icon"><Icon name="doc" /></span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="strong">{t.title}</div>
                    <div className="tiny muted">{[progName(t.program_id), t.notes].filter(Boolean).join(', ')}</div>
                  </div>
                  <a className="icon-btn" href={t.url} target="_blank" rel="noreferrer" aria-label="Abrir"><Icon name="link" /></a>
                  {canEdit(t) && <button className="icon-btn" aria-label="Editar" onClick={() => setEdit(t)}><Icon name="edit" /></button>}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      {edit && <TemplateModal item={edit} programs={adminOf.map((p) => ({ id: p.id, name: p.name }))} isCoordinator={isCoordinator} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load() }} />}
    </div>
  )
}

function TemplateModal({ item, programs, isCoordinator, onClose, onSaved }: {
  item: Partial<ResearchTemplate>; programs: { id: string; name: string }[]; isCoordinator: boolean; onClose: () => void; onSaved: () => void
}) {
  const toast = useToast()
  const [d, setD] = useState(item)
  const [busy, setBusy] = useState(false)
  const save = async (e: FormEvent) => {
    e.preventDefault()
    if (!/^https:\/\//.test(d.url ?? '')) { toast('El enlace debe empezar con https://'); return }
    setBusy(true)
    const row = { title: (d.title ?? '').trim(), url: (d.url ?? '').trim(), stage: d.stage ?? null, notes: (d.notes ?? '').trim(), program_id: d.program_id || null }
    const { error } = d.id ? await supabase.from('research_templates').update(row).eq('id', d.id) : await supabase.from('research_templates').insert(row)
    setBusy(false)
    if (error) { toast(error.message); return }
    onSaved()
  }
  const remove = async () => {
    if (!d.id || !confirm('¿Eliminar la plantilla? Podrás restaurarla desde Eliminados durante 30 días.')) return
    await supabase.from('research_templates').delete().eq('id', d.id)
    onSaved()
  }
  return (
    <Modal title={d.id ? 'Editar plantilla' : 'Nueva plantilla'} onClose={onClose}
      footer={<>
        {d.id && <button type="button" className="btn danger" onClick={remove}>Eliminar</button>}
        <button className="btn primary" form="tpl-form" disabled={busy || !(d.title ?? '').trim() || !(d.url ?? '').trim()}>Guardar</button>
      </>}>
      <form id="tpl-form" onSubmit={save} className="form-grid">
        <Field label="Nombre" required full><input value={d.title ?? ''} onChange={(e) => setD({ ...d, title: e.target.value })} maxLength={200} placeholder="Formato de protocolo del comité" /></Field>
        <Field label="Enlace" required hint="Google Drive o Docs con permiso de lectura" full><input value={d.url ?? ''} onChange={(e) => setD({ ...d, url: e.target.value })} placeholder="https://" /></Field>
        <Field label="Etapa">
          <select value={d.stage ?? ''} onChange={(e) => setD({ ...d, stage: e.target.value as ProjectPhase })}>
            {ALL_STAGES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </Field>
        <Field label="Para">
          <select value={d.program_id ?? ''} onChange={(e) => setD({ ...d, program_id: e.target.value || null })}>
            {(isCoordinator || programs.length) && <option value="">Todos</option>}
            {programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
        <Field label="Nota" hint="Opcional, por ejemplo la versión o quién lo pide" full><input value={d.notes ?? ''} onChange={(e) => setD({ ...d, notes: e.target.value })} maxLength={600} /></Field>
      </form>
    </Modal>
  )
}

function Dates() {
  const { profile, isCoordinator } = useAuth()
  const { items: programs } = usePrograms(profile?.id)
  const [congresses, setCongresses] = useState<Congress[]>([])
  const [calls, setCalls] = useState<ResearchCall[]>([])
  const [call, setCall] = useState<Partial<ResearchCall> | null>(null)
  const adminOf = (programs ?? []).filter((p) => p.my?.role === 'admin' && p.my.status === 'aceptado')
  const loadCalls = () => supabase.from('research_calls').select('*').order('deadline').then(({ data }) => setCalls((data as ResearchCall[] | null) ?? []))
  useEffect(() => { allCongresses().then(setCongresses); loadCalls() }, [])
  const canEditCall = (k: ResearchCall) => isCoordinator || k.created_by === profile?.id || (!!k.program_id && adminOf.some((p) => p.id === k.program_id))
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <button className="btn primary" onClick={() => setCall({ kind: 'convocatoria', program_id: adminOf[0]?.id ?? null })}><Icon name="plus" />Convocatoria</button>
        <Link className="btn ghost" to="/congresos?tab=fechas"><Icon name="calendar" />Agregar o editar congresos</Link>
      </div>
      <DatesView congresses={congresses} calls={calls} canEditCall={canEditCall} onEditCall={(k) => setCall(k)} />
      {call && <CallModal call={call} programs={programs ?? []} isCoordinator={isCoordinator} onClose={() => setCall(null)} onSaved={() => { setCall(null); loadCalls() }} />}
    </div>
  )
}
