import { useEffect, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { isMine, myMemberships, tasksFor, toggleTask } from '../lib/data'
import { AGENDA_CATEGORIES } from '../lib/catalog'
import { daysUntil, fmtDate, isoDate, today } from '../lib/format'
import type { AgendaCategory, AgendaItem, Task } from '../lib/types'
import { Deadline, Empty, Field, Modal, Skeleton, useToast } from '../components/ui'
import { Icon } from '../components/Icon'
import { useDirectory } from '../lib/directory'
import CalendarView from '../components/agenda/CalendarView'
import ScheduleImport, { type SchedulePerson } from '../components/ScheduleImport'
import { dueCards, studyItems, type StudyItem } from '../lib/studySchedule'
import { setProgress } from '../lib/progress'
import { addDays } from '../lib/format'
import CaptureTools, { appendText } from '../components/capture/CaptureTools'

type View = 'pendientes' | 'calendario'
type Filter = AgendaCategory | 'todas'

export default function Agenda() {
  const [params, setParams] = useSearchParams()
  const view = (params.get('v') as View) || 'pendientes'
  const { profile } = useAuth()
  const people = useDirectory()
  const [importing, setImporting] = useState<SchedulePerson[] | null>(null)
  const [reload, setReload] = useState(0)

  const openImport = async () => {
    const { data } = await supabase.rpc('teammates')
    const ids = new Set([profile!.id, ...((data as { id: string }[]) ?? []).map((x) => x.id)])
    setImporting(people.filter((p) => ids.has(p.id)).map((p) => ({ id: p.id, full_name: p.full_name })))
  }

  return (
    <>
      <div className="page-head">
        <h1>Agenda</h1>
        <button className="btn ghost" onClick={openImport}><Icon name="upload" />Importar guardias o clases</button>
      </div>
      {importing && <ScheduleImport people={importing} onClose={() => setImporting(null)} onDone={() => setReload((r) => r + 1)} />}
      <div className="tabs">
        <button className={view === 'pendientes' ? 'on' : ''} onClick={() => setParams({}, { replace: true })}>Pendientes</button>
        <button className={view === 'calendario' ? 'on' : ''} onClick={() => setParams({ v: 'calendario' }, { replace: true })}>Calendario</button>
      </div>
      <div className="page" key={view + reload}>{view === 'pendientes' ? <Pendientes /> : <CalendarView />}</div>
    </>
  )
}

function Pendientes() {
  const { profile } = useAuth()
  const toast = useToast()
  const [items, setItems] = useState<AgendaItem[] | null>(null)
  const [sent, setSent] = useState<AgendaItem[]>([])
  const [mates, setMates] = useState<string[]>([])
  const people = useDirectory()
  const personName = (id: string | null | undefined) => people.find((p) => p.id === id)?.full_name ?? ''
  const [tasks, setTasks] = useState<Task[]>([])
  const [filter, setFilter] = useState<Filter>('todas')
  const [quick, setQuick] = useState('')
  const [quickCat, setQuickCat] = useState<AgendaCategory>('dia')
  const [editing, setEditing] = useState<Partial<AgendaItem> | null>(null)
  const [showDone, setShowDone] = useState(false)
  const [study, setStudy] = useState<StudyItem[]>([])
  const [cards, setCards] = useState(0)

  async function load() {
    if (!profile) return
    const { data } = await supabase.from('agenda_items').select('*').order('due_date', { nullsFirst: false }).order('created_at')
    const all = (data as AgendaItem[]) ?? []
    setItems(all.filter((i) => i.user_id === profile.id))
    setSent(all.filter((i) => i.user_id !== profile.id))
    supabase.rpc('teammates').then(({ data: t }) => setMates(((t as { id: string }[]) ?? []).map((x) => x.id)))
    const ms = await myMemberships(profile.id)
    const ids = ms.filter((m) => m.status === 'aceptado').map((m) => m.project_id)
    const ts = await tasksFor(ids)
    setTasks(ts.filter((t) => !t.done_at && isMine(t, profile.id)))
    const t0 = today()
    const [si, dc] = await Promise.all([studyItems(isoDate(new Date(t0.getFullYear(), t0.getMonth(), 1)), isoDate(addDays(t0, 3))), dueCards()])
    setStudy(si.filter((x) => !x.done))
    setCards(dc)
  }

  async function onStudyDone(x: StudyItem) {
    setStudy((all) => all.filter((y) => y.key !== x.key))
    const err = await setProgress(x.topicId, 'dominado')
    if (err) { toast(err); load() } else toast('Tema dominado')
  }
  useEffect(() => { load() }, [profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  async function add(e: FormEvent) {
    e.preventDefault()
    const title = quick.trim()
    if (!title) return
    const category = filter === 'todas' ? quickCat : filter
    const { data, error } = await supabase.from('agenda_items').insert({ title, category, due_date: isoDate(today()) }).select().single()
    if (error) return toast(error.message)
    setItems((all) => [...(all ?? []), data as AgendaItem])
    setQuick('')
  }

  async function toggle(it: AgendaItem) {
    const done_at = it.done_at ? null : new Date().toISOString()
    setItems((all) => all!.map((x) => (x.id === it.id ? { ...x, done_at } : x)))
    const { error } = await supabase.from('agenda_items').update({ done_at }).eq('id', it.id)
    if (error) { toast('No se pudo guardar'); load() }
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!editing?.title?.trim()) return
    const payload: Partial<AgendaItem> = {
      title: editing.title.trim(), category: editing.category ?? 'dia', notes: editing.notes ?? '',
      due_date: editing.due_date || null, due_time: editing.due_time || null,
    }
    const forOther = !editing.id && editing.user_id && editing.user_id !== profile?.id
    const { error } = editing.id
      ? await supabase.from('agenda_items').update(payload).eq('id', editing.id)
      : await supabase.from('agenda_items').insert(forOther ? { ...payload, user_id: editing.user_id } : payload)
    if (error) return toast(error.message)
    if (forOther) toast(`Pendiente enviado a ${personName(editing.user_id)}`)
    setEditing(null); load()
  }

  async function removeSent(it: AgendaItem) {
    if (!confirm('¿Retirar este pendiente?')) return
    await supabase.from('agenda_items').delete().eq('id', it.id)
    load()
  }

  async function remove() {
    if (!editing?.id) return
    await supabase.from('agenda_items').delete().eq('id', editing.id)
    setEditing(null); load()
  }

  async function clearDone() {
    if (!confirm('¿Eliminar todos los pendientes completados de esta vista? Se pueden restaurar en Eliminados durante 30 días.')) return
    const ids = done.map((d) => d.id)
    await supabase.from('agenda_items').delete().in('id', ids)
    load()
  }

  async function onToggleTask(t: Task) {
    await toggleTask(t)
    setTasks((all) => all.filter((x) => x.id !== t.id))
    toast('Etapa completada')
  }

  if (!items) return <Skeleton h={56} n={5} />

  const scoped = items.filter((i) => filter === 'todas' || i.category === filter)
  const pending = scoped.filter((i) => !i.done_at)
  const done = scoped.filter((i) => i.done_at)
  const count = (c: Filter) => items.filter((i) => !i.done_at && (c === 'todas' || i.category === c)).length
  const showTasks = (filter === 'todas' || filter === 'investigacion') && tasks.length > 0
  const groups = [
    { label: 'Vencidos', items: pending.filter((i) => (daysUntil(i.due_date) ?? 0) < 0) },
    { label: 'Hoy', items: pending.filter((i) => daysUntil(i.due_date) === 0) },
    { label: 'Próximos', items: pending.filter((i) => (daysUntil(i.due_date) ?? -1) > 0) },
    { label: 'Sin fecha', items: pending.filter((i) => !i.due_date) },
  ]
  const hint = AGENDA_CATEGORIES.find((c) => c.value === (filter === 'todas' ? quickCat : filter))?.hint

  return (
    <>
      <div className="cat-filter">
        {([{ value: 'todas', label: 'Todas' }, ...AGENDA_CATEGORIES] as { value: Filter; label: string }[]).map((c) => (
          <button key={c.value} className={filter === c.value ? 'on' : ''} onClick={() => setFilter(c.value)}>
            {c.value !== 'todas' && <i className={`dot cat-${c.value}`} />}{c.label}
            {count(c.value) > 0 && <span className="count">{count(c.value)}</span>}
          </button>
        ))}
      </div>

      <form className="quick-add" onSubmit={add}>
        <Icon name="plus" />
        <input placeholder="Agregar pendiente para hoy" value={quick} onChange={(e) => setQuick(e.target.value)} aria-label="Nuevo pendiente" />
        {filter === 'todas' && (
          <select className="select" value={quickCat} onChange={(e) => setQuickCat(e.target.value as AgendaCategory)} aria-label="Categoría">
            {AGENDA_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
        )}
        <CaptureTools photo={false} onText={(t) => setQuick((p) => appendText(p, t))} />
        <button type="button" className="icon-btn" onClick={() => setEditing({ title: quick, category: filter === 'todas' ? quickCat : filter, due_date: isoDate(today()), notes: '' })} aria-label="Más detalles"><Icon name="edit" /></button>
      </form>
      {hint && <div className="tiny muted" style={{ margin: '-14px 0 22px 4px' }}>{hint}</div>}

      {showTasks && (
        <section className="section" style={{ marginTop: 0, marginBottom: 30 }}>
          <div className="section-head"><h2>Etapas de tus proyectos</h2><Link to="/tareas">Ver todas</Link></div>
          <div className="stack stagger">
            {tasks.slice(0, 4).map((t) => (
              <div key={t.id} className="agenda-item">
                <button className="task-check" onClick={() => onToggleTask(t)} aria-label="Marcar hecha" />
                <i className="dot cat-investigacion" />
                <Link to={`/proyectos/${t.project_id}`} className="agenda-title" style={{ color: 'inherit' }}>{t.title}</Link>
                <Deadline date={t.due_date} />
              </div>
            ))}
          </div>
        </section>
      )}

      {filter === 'todas' && (study.length > 0 || cards > 0) && (
        <section className="section" style={{ marginTop: 0, marginBottom: 30 }}>
          <div className="section-head"><h2>Estudio</h2><Link to="/estudio">Plan</Link></div>
          <div className="stack stagger">
            {cards > 0 && (
              <div className="agenda-item">
                <span className="task-check" aria-hidden />
                <i className="dot cat-estudio" />
                <Link to="/estudio/repaso" className="agenda-title" style={{ color: 'inherit' }}>Repasar {cards} {cards === 1 ? 'tarjeta' : 'tarjetas'}</Link>
                <span className="chip">Hoy</span>
              </div>
            )}
            {study.slice(0, 5).map((x) => (
              <div key={x.key} className="agenda-item">
                <button className="task-check" onClick={() => onStudyDone(x)} aria-label="Marcar como dominado" />
                <i className="dot cat-estudio" />
                <Link to={`/estudio/tema/${x.topicId}`} className="agenda-title" style={{ color: 'inherit' }}>
                  <span>{x.title}</span><span className="tiny muted agenda-sub">{x.plan}</span>
                </Link>
                <Deadline date={x.date} />
              </div>
            ))}
          </div>
        </section>
      )}

      {!pending.length && !showTasks && !study.length && !cards ? <Empty icon="check">{scoped.length ? 'Todo tachado' : 'Sin pendientes'}</Empty> : (
        groups.filter((g) => g.items.length).map((g) => (
          <section key={g.label} className="section" style={{ marginTop: 0, marginBottom: 28 }}>
            <div className="section-head"><h2>{g.label}</h2><span className="muted small">{g.items.length}</span></div>
            <div className="stack stagger">
              {g.items.map((it) => <Row key={it.id} item={it} onToggle={toggle} onEdit={setEditing} from={personName(it.assigned_by)} />)}
            </div>
          </section>
        ))
      )}

      {done.length > 0 && (
        <section className="section">
          <div className="row">
            <button className="btn quiet sm" onClick={() => setShowDone(!showDone)} style={{ marginLeft: -10 }}>
              {showDone ? 'Ocultar' : 'Ver'} tachados ({done.length})
            </button>
            <span className="spacer" />
            {showDone && <button className="btn danger sm" onClick={clearDone}>Limpiar</button>}
          </div>
          {showDone && <div className="stack stagger" style={{ marginTop: 12 }}>{done.map((it) => <Row key={it.id} item={it} onToggle={toggle} onEdit={setEditing} />)}</div>}
        </section>
      )}

      {sent.length > 0 && (
        <section className="section">
          <div className="section-head"><h2>Asignados a otros</h2><span className="muted small">{sent.filter((s) => !s.done_at).length} pendientes</span></div>
          <div className="stack stagger">
            {sent.map((it) => (
              <div key={it.id} className={`agenda-item${it.done_at ? ' done' : ''}`}>
                <span className={`task-check${it.done_at ? ' on' : ''}`} aria-hidden>{it.done_at && <Icon name="check" />}</span>
                <i className={`dot cat-${it.category}`} />
                <div className="agenda-title">
                  <span>{it.title}</span>
                  <span className="tiny muted agenda-sub">{[personName(it.user_id), it.done_at ? 'hecho' : ''].filter(Boolean).join(', ')}</span>
                </div>
                {it.due_date && !it.done_at && <Deadline date={it.due_date} />}
                {!it.done_at && <button className="icon-btn" onClick={() => removeSent(it)} aria-label="Retirar"><Icon name="x" /></button>}
              </div>
            ))}
          </div>
        </section>
      )}

      {editing && (
        <Modal title={editing.id ? 'Editar pendiente' : 'Nuevo pendiente'} onClose={() => setEditing(null)} footer={<>
          {editing.id && <button className="btn danger" onClick={remove} style={{ marginRight: 'auto' }}>Eliminar</button>}
          <button className="btn ghost" onClick={() => setEditing(null)}>Cancelar</button>
          <button className="btn primary" form="agenda-form" disabled={!editing.title?.trim()}>Guardar</button>
        </>}>
          <form id="agenda-form" onSubmit={save} className="form-grid">
            <Field label="Pendiente" required full><input className="input" value={editing.title ?? ''} onChange={(e) => setEditing({ ...editing, title: e.target.value })} autoFocus /></Field>
            {!editing.id && mates.length > 0 && (
              <Field label="Para" hint="Compañeros de tus proyectos y grupos" full>
                <select className="select" value={editing.user_id ?? ''} onChange={(e) => setEditing({ ...editing, user_id: e.target.value || undefined })}>
                  <option value="">Yo</option>
                  {people.filter((p) => mates.includes(p.id)).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                </select>
              </Field>
            )}
            {editing.id && editing.assigned_by && <div className="small muted full">Asignado por {personName(editing.assigned_by)}</div>}
            <Field label="Categoría" full group>
              <div className="segmented">
                {AGENDA_CATEGORIES.map((c) => (
                  <button type="button" key={c.value} className={editing.category === c.value ? 'on' : ''} onClick={() => setEditing({ ...editing, category: c.value })}>
                    <i className={`dot cat-${c.value}`} />{c.label}
                  </button>
                ))}
              </div>
            </Field>
            <Field label="Fecha"><input className="input" type="date" value={editing.due_date ?? ''} onChange={(e) => setEditing({ ...editing, due_date: e.target.value })} /></Field>
            <Field label="Hora"><input className="input" type="time" value={editing.due_time?.slice(0, 5) ?? ''} onChange={(e) => setEditing({ ...editing, due_time: e.target.value })} /></Field>
            <Field label="Notas" hint={editing.category === 'evolucion' ? 'Identifica al paciente solo con folio o cama' : undefined} full>
              <div className="field-capture"><textarea className="textarea" rows={4} value={editing.notes ?? ''} onChange={(e) => setEditing({ ...editing, notes: e.target.value })} /><CaptureTools onText={(t) => setEditing((x) => (x ? { ...x, notes: appendText(x.notes ?? '', t) } : x))} /></div>
            </Field>
          </form>
        </Modal>
      )}
    </>
  )
}

function Row({ item, onToggle, onEdit, from }: { item: AgendaItem; onToggle: (i: AgendaItem) => void; onEdit: (i: AgendaItem) => void; from?: string }) {
  const done = !!item.done_at
  const cat = AGENDA_CATEGORIES.find((c) => c.value === item.category)
  return (
    <div className={`agenda-item${done ? ' done' : ''}`}>
      <button className={`task-check${done ? ' on' : ''}`} onClick={() => onToggle(item)} aria-label={done ? 'Marcar pendiente' : 'Tachar'}>
        {done && <Icon name="check" />}
      </button>
      <i className={`dot cat-${item.category}`} title={cat?.label ?? 'Notas'} />
      <div className="agenda-title" onClick={() => onEdit(item)}>
        <span>{item.title}</span>
        {(item.notes || item.due_time || from) && (
          <span className="tiny muted agenda-sub">{[from ? `De ${from}` : '', item.due_time?.slice(0, 5), item.notes.split('\n')[0]].filter(Boolean).join(', ')}</span>
        )}
      </div>
      {item.due_date && !done && daysUntil(item.due_date) !== 0 ? <Deadline date={item.due_date} /> : item.due_date && done ? <span className="tiny muted">{fmtDate(item.due_date)}</span> : null}
      <button className="icon-btn" onClick={() => onEdit(item)} aria-label="Editar"><Icon name="edit" /></button>
    </div>
  )
}
