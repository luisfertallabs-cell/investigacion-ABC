import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../lib/auth'
import { supabase } from '../../lib/supabase'
import { allCongresses, congressVisible, isMine, myMemberships, tasksFor } from '../../lib/data'
import { useDirectory } from '../../lib/directory'
import { EVENT_KINDS } from '../../lib/catalog'
import { addDays, fmtDate, isoDate, parseDate, today } from '../../lib/format'
import type { AgendaItem, CalendarEvent, Congress, Group, Project, ResearchCall, Task } from '../../lib/types'
import { Field, Modal, useToast } from '../ui'
import { Icon } from '../Icon'
import { studyItems, type StudyItem } from '../../lib/studySchedule'
import CaptureTools, { appendText } from '../capture/CaptureTools'

type Layer = 'eventos' | 'pendientes' | 'estudio' | 'proyectos' | 'congresos'
const LAYERS: { id: Layer; label: string }[] = [
  { id: 'eventos', label: 'Grupos' },
  { id: 'pendientes', label: 'Mis pendientes' },
  { id: 'estudio', label: 'Estudio' },
  { id: 'proyectos', label: 'Proyectos' },
  { id: 'congresos', label: 'Congresos' },
]
const WEEK = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']

interface Entry { key: string; date: string; layer: Layer; title: string; sub?: string; time?: string | null; to?: string; event?: CalendarEvent; done?: boolean }

export default function CalendarView() {
  const { profile, isCoordinator, specialties } = useAuth()
  const toast = useToast()
  const people = useDirectory()
  const [month, setMonth] = useState(() => { const t = today(); return new Date(t.getFullYear(), t.getMonth(), 1) })
  const [selected, setSelected] = useState(isoDate(today()))
  const [layers, setLayers] = useState<Layer[]>(['eventos', 'pendientes', 'estudio', 'proyectos', 'congresos'])
  const [groupFilter, setGroupFilter] = useState('')
  const [groups, setGroups] = useState<Group[]>([])
  const [myGroups, setMyGroups] = useState<string[]>([])
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [agenda, setAgenda] = useState<AgendaItem[]>([])
  const [tasks, setTasks] = useState<Task[]>([])
  const [projects, setProjects] = useState<Project[]>([])
  const [congresses, setCongresses] = useState<Congress[]>([])
  const [calls, setCalls] = useState<ResearchCall[]>([])
  const [editing, setEditing] = useState<Partial<CalendarEvent> | null>(null)
  const [study, setStudy] = useState<StudyItem[]>([])

  // Cuadrícula de lunes a domingo que cubre el mes.
  const start = addDays(month, -((month.getDay() + 6) % 7))
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i))
  const from = isoDate(days[0]), to = isoDate(days[41])

  async function loadStatic() {
    if (!profile) return
    const [{ data: g }, { data: gm }, ms, cs, { data: rc }] = await Promise.all([
      supabase.from('groups').select('*').order('name'),
      supabase.from('group_members').select('group_id').eq('user_id', profile.id),
      myMemberships(profile.id),
      allCongresses(),
      supabase.from('research_calls').select('*'),
    ])
    setCalls((rc as ResearchCall[] | null) ?? [])
    setGroups((g as Group[]) ?? [])
    setMyGroups(((gm as { group_id: string }[]) ?? []).map((x) => x.group_id))
    const ids = ms.filter((m) => m.status === 'aceptado').map((m) => m.project_id)
    const [ts, { data: ps }] = await Promise.all([tasksFor(ids), supabase.from('projects').select('*').in('id', ids.length ? ids : ['00000000-0000-0000-0000-000000000000'])])
    setTasks(ts.filter((t) => isMine(t, profile.id)))
    setProjects((ps as Project[]) ?? [])
    setCongresses(cs.filter((c) => congressVisible(c, profile.congress_subspecialties, specialties)))
  }

  async function loadRange() {
    const [{ data: ev }, { data: ag }] = await Promise.all([
      supabase.from('calendar_events').select('*').gte('event_date', from).lte('event_date', to).order('start_time', { nullsFirst: true }),
      supabase.from('agenda_items').select('*').eq('user_id', profile?.id ?? '').gte('due_date', from).lte('due_date', to),
    ])
    setEvents((ev as CalendarEvent[]) ?? [])
    setAgenda((ag as AgendaItem[]) ?? [])
    setStudy(await studyItems(from, to))
  }

  useEffect(() => { loadStatic() }, [profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { loadRange() }, [from, to]) // eslint-disable-line react-hooks/exhaustive-deps

  const groupName = (id: string | null) => (id ? groups.find((g) => g.id === id)?.name ?? 'Grupo' : 'Todos')

  const entries = useMemo(() => {
    const out: Entry[] = []
    if (layers.includes('eventos')) {
      events.filter((e) => !groupFilter || (groupFilter === 'todos' ? !e.group_id : e.group_id === groupFilter)).forEach((e) => out.push({
        key: `e${e.id}`, date: e.event_date, layer: 'eventos', title: e.title, time: e.start_time,
        sub: [groupName(e.group_id), EVENT_KINDS.find((k) => k.value === e.kind)?.label, e.location].filter(Boolean).join(', '), event: e,
      }))
    }
    if (layers.includes('pendientes')) {
      agenda.forEach((a) => a.due_date && out.push({ key: `a${a.id}`, date: a.due_date, layer: 'pendientes', title: a.title, time: a.due_time, done: !!a.done_at, to: '/agenda' }))
    }
    if (layers.includes('estudio')) {
      study.forEach((x) => out.push({ key: x.key, date: x.date, layer: 'estudio', title: `Estudiar: ${x.title}`, sub: x.plan, done: x.done, to: `/estudio/tema/${x.topicId}` }))
    }
    if (layers.includes('proyectos')) {
      tasks.forEach((t) => out.push({ key: `t${t.id}`, date: t.due_date, layer: 'proyectos', title: t.title, sub: projects.find((p) => p.id === t.project_id)?.title, done: !!t.done_at, to: `/proyectos/${t.project_id}` }))
    }
    if (layers.includes('congresos')) {
      congresses.forEach((c) => {
        const name = c.acronym ?? c.name
        if (c.abstract_deadline) out.push({ key: `d${c.id}`, date: c.abstract_deadline, layer: 'congresos', title: `Cierre de envío, ${name}`, to: '/congresos' })
        if (c.start_date) {
          const end = c.end_date ?? c.start_date
          for (let d = parseDate(c.start_date); isoDate(d) <= end; d = addDays(d, 1)) {
            out.push({ key: `c${c.id}${isoDate(d)}`, date: isoDate(d), layer: 'congresos', title: name, sub: [c.city, c.country].filter(Boolean).join(', '), to: '/congresos' })
          }
        }
      })
      calls.forEach((k) => out.push({ key: `k${k.id}`, date: k.deadline, layer: 'congresos', title: `Cierre: ${k.title}`, sub: k.organizer ?? undefined, to: '/congresos?tab=fechas' }))
    }
    return out.sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99'))
  }, [layers, events, agenda, study, tasks, projects, congresses, calls, groupFilter, groups]) // eslint-disable-line react-hooks/exhaustive-deps

  const byDay = useMemo(() => {
    const m = new Map<string, Entry[]>()
    entries.forEach((e) => m.set(e.date, [...(m.get(e.date) ?? []), e]))
    return m
  }, [entries])

  const canPost = isCoordinator || myGroups.length > 0
  const postable = isCoordinator ? groups : groups.filter((g) => myGroups.includes(g.id))
  const canEdit = (e: CalendarEvent) => isCoordinator || e.created_by === profile?.id

  function newEvent() {
    setEditing({ event_date: selected, kind: 'clase', group_id: isCoordinator && !postable.length ? null : postable[0]?.id ?? null, description: '' })
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!editing?.title?.trim() || !editing.event_date) return
    const payload = {
      title: editing.title.trim(), kind: editing.kind ?? 'otro', event_date: editing.event_date,
      start_time: editing.start_time || null, end_time: editing.end_time || null,
      location: editing.location || null, description: editing.description ?? '', group_id: editing.group_id || null,
    }
    const { error } = editing.id
      ? await supabase.from('calendar_events').update(payload).eq('id', editing.id)
      : await supabase.from('calendar_events').insert(payload)
    if (error) return toast(error.message.includes('row-level') ? 'Sin permiso para publicar en ese grupo' : error.message)
    setEditing(null); toast('Evento guardado'); loadRange()
  }

  async function remove() {
    if (!editing?.id || !confirm('¿Eliminar evento? Se puede restaurar en Eliminados durante 30 días.')) return
    await supabase.from('calendar_events').delete().eq('id', editing.id)
    setEditing(null); loadRange()
  }

  const toggleLayer = (l: Layer) => setLayers((ls) => (ls.includes(l) ? ls.filter((x) => x !== l) : [...ls, l]))
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1)
  const monthLabel = cap(month.toLocaleDateString('es-MX', { month: 'long', year: 'numeric' }))
  const todayIso = isoDate(today())
  const dayEntries = byDay.get(selected) ?? []
  const author = (id: string | null) => people.find((p) => p.id === id)?.full_name

  return (
    <>
      <div className="cal-toolbar">
        <div className="row" style={{ gap: 4 }}>
          <button className="icon-btn" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} aria-label="Mes anterior"><Icon name="back" /></button>
          <h2 className="cal-month">{monthLabel}</h2>
          <button className="icon-btn" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} aria-label="Mes siguiente"><Icon name="arrow" /></button>
          <button className="btn quiet sm" onClick={() => { const t = today(); setMonth(new Date(t.getFullYear(), t.getMonth(), 1)); setSelected(todayIso) }}>Hoy</button>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          {groups.length > 0 && (
            <select className="select" value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)} style={{ width: 190, height: 36 }} aria-label="Grupo">
              <option value="">Todos los grupos</option>
              <option value="todos">Solo generales</option>
              {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          )}
          {canPost && <button className="btn primary sm" onClick={newEvent}><Icon name="plus" />Evento</button>}
        </div>
      </div>

      <div className="layer-toggles">
        {LAYERS.map((l) => (
          <button key={l.id} className={layers.includes(l.id) ? 'on' : ''} onClick={() => toggleLayer(l.id)}>
            <i className={`dot layer-${l.id}`} />{l.label}
          </button>
        ))}
      </div>

      <div className="cal-wrap">
        <div className="cal">
          {WEEK.map((w) => <div key={w} className="cal-head">{w}</div>)}
          {days.map((d) => {
            const iso = isoDate(d)
            const list = byDay.get(iso) ?? []
            const out = d.getMonth() !== month.getMonth()
            return (
              <button key={iso} className={`cal-day${out ? ' out' : ''}${iso === todayIso ? ' today' : ''}${iso === selected ? ' sel' : ''}`} onClick={() => setSelected(iso)}>
                <span className="cal-num">{d.getDate()}</span>
                <span className="cal-chips">
                  {list.slice(0, 3).map((e) => <span key={e.key} className={`cal-chip layer-${e.layer}${e.done ? ' done' : ''}`}>{e.title}</span>)}
                  {list.length > 3 && <span className="tiny muted">{list.length - 3} más</span>}
                </span>
                <span className="cal-dots">{[...new Set(list.map((e) => e.layer))].map((l) => <i key={l} className={`dot layer-${l}`} />)}</span>
              </button>
            )
          })}
        </div>

        <aside className="cal-side card flat">
          <div className="row" style={{ marginBottom: 14 }}>
            <h3>{cap(fmtDate(selected, { weekday: 'long', day: 'numeric', month: 'long' }))}</h3>
            <span className="spacer" />
            {canPost && <button className="icon-btn" onClick={newEvent} aria-label="Nuevo evento"><Icon name="plus" /></button>}
          </div>
          {!dayEntries.length ? <div className="muted small">Sin actividades</div> : (
            <div className="stack stagger" key={selected} style={{ gap: 10 }}>
              {dayEntries.map((e) => {
                const body = (
                  <>
                    <i className={`dot layer-${e.layer}`} style={{ marginTop: 7 }} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className={`strong small${e.done ? ' struck' : ''}`}>{e.time ? `${e.time.slice(0, 5)} ` : ''}{e.title}</div>
                      {e.sub && <div className="tiny muted clamp">{e.sub}</div>}
                      {e.event?.description && <div className="tiny" style={{ color: 'var(--ink-2)', marginTop: 4, whiteSpace: 'pre-line' }}>{e.event.description}</div>}
                      {e.event && author(e.event.created_by) && <div className="tiny muted" style={{ marginTop: 2 }}>Publicó {author(e.event.created_by)}</div>}
                    </div>
                  </>
                )
                if (e.event) {
                  return (
                    <div key={e.key} className="day-entry">
                      {body}
                      {canEdit(e.event) && <button className="icon-btn" onClick={() => setEditing(e.event!)} aria-label="Editar"><Icon name="edit" size={15} /></button>}
                    </div>
                  )
                }
                return <Link key={e.key} to={e.to ?? '#'} className="day-entry link">{body}</Link>
              })}
            </div>
          )}
          {!canPost && <p className="tiny muted" style={{ marginTop: 18 }}>Coordinación te agrega a un grupo para compartir eventos en su calendario.</p>}
        </aside>
      </div>

      {editing && (
        <Modal title={editing.id ? 'Editar evento' : 'Nuevo evento'} onClose={() => setEditing(null)} footer={<>
          {editing.id && <button className="btn danger" onClick={remove} style={{ marginRight: 'auto' }}>Eliminar</button>}
          <button className="btn ghost" onClick={() => setEditing(null)}>Cancelar</button>
          <button className="btn primary" form="event-form" disabled={!editing.title?.trim() || !editing.event_date}>Guardar</button>
        </>}>
          <form id="event-form" onSubmit={save} className="form-grid">
            <Field label="Título" required full><input className="input" value={editing.title ?? ''} onChange={(e) => setEditing({ ...editing, title: e.target.value })} autoFocus /></Field>
            <Field label="Calendario">
              <select className="select" value={editing.group_id ?? ''} onChange={(e) => setEditing({ ...editing, group_id: e.target.value || null })}>
                {isCoordinator && <option value="">Todos los usuarios</option>}
                {postable.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </Field>
            <Field label="Tipo">
              <select className="select" value={editing.kind ?? 'otro'} onChange={(e) => setEditing({ ...editing, kind: e.target.value as CalendarEvent['kind'] })}>
                {EVENT_KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
              </select>
            </Field>
            <Field label="Fecha" required><input className="input" type="date" value={editing.event_date ?? ''} onChange={(e) => setEditing({ ...editing, event_date: e.target.value })} /></Field>
            <Field label="Lugar"><input className="input" value={editing.location ?? ''} onChange={(e) => setEditing({ ...editing, location: e.target.value })} placeholder="Auditorio, quirófano 3" /></Field>
            <Field label="Inicio"><input className="input" type="time" value={editing.start_time?.slice(0, 5) ?? ''} onChange={(e) => setEditing({ ...editing, start_time: e.target.value })} /></Field>
            <Field label="Fin"><input className="input" type="time" value={editing.end_time?.slice(0, 5) ?? ''} onChange={(e) => setEditing({ ...editing, end_time: e.target.value })} /></Field>
            <Field label="Descripción" full><div className="field-capture"><textarea className="textarea" rows={3} value={editing.description ?? ''} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /><CaptureTools onText={(t) => setEditing((x) => (x ? { ...x, description: appendText(x.description ?? '', t) } : x))} /></div></Field>
          </form>
        </Modal>
      )}
    </>
  )
}
