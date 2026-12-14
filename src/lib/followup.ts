// Seguimiento del equipo: a quién escribirle hoy, por qué y con qué mensaje.
import type { Congress, CongressPlan, Contact, ExternalAuthor, Nudge, Project, Submission, Task } from './types'
import { daysUntil, fmtDate, isoDate, parseDate, today } from './format'
import { milestones } from './roadmap'
import { appUrl } from './supabase'

export type Tone = 'escalar' | 'urgente' | 'presionar' | 'destrabar' | 'reenviar' | 'editorial' | 'recordar' | 'registrar' | 'congreso' | 'avance' | 'checkin' | 'arrancar' | 'propio'

export const TONES: Record<Tone, { label: string; order: number; chip: string }> = {
  escalar: { label: 'Escalar', order: 0, chip: 'late' },
  urgente: { label: 'Urgente', order: 1, chip: 'late' },
  presionar: { label: 'Pedir fecha', order: 2, chip: 'late' },
  destrabar: { label: 'Destrabar', order: 3, chip: 'outline' },
  reenviar: { label: 'Reenviar', order: 4, chip: 'soon' },
  editorial: { label: 'Revisar con la revista', order: 5, chip: 'brand' },
  recordar: { label: 'Recordar', order: 6, chip: 'soon' },
  propio: { label: 'Te toca', order: 6.5, chip: 'brand' },
  registrar: { label: 'Completar datos', order: 7, chip: 'outline' },
  congreso: { label: 'Congreso', order: 7.5, chip: 'brand' },
  avance: { label: 'Pedir avance', order: 8, chip: 'ok' },
  checkin: { label: 'Preguntar cómo va', order: 8.5, chip: 'ok' },
  arrancar: { label: 'Arrancar', order: 9, chip: 'ok' },
}

export const EDITORIAL_STATES = ['Por enviar', 'Enviado', 'En revisión editorial', 'En revisión por pares', 'Cambios mayores', 'Cambios menores', 'Aceptado', 'Rechazado', 'Publicado'] as const
export const CONGRESS_STATES = ['Por enviar', 'Enviado', 'Aceptado', 'Rechazado', 'Presentado'] as const
const IN_REVIEW = ['Enviado', 'En revisión editorial', 'En revisión por pares']

export interface Person {
  key: string
  userId: string | null
  externalId: string | null
  name: string
  phone: string | null
  formal: boolean
}

export interface FollowItem {
  key: string
  tone: Tone
  project: Project
  person: Person | null
  why: string
  tasks: Task[]
  ctx: MsgCtx
  sentAt: string | null
  sent: boolean
}

interface MsgCtx {
  project: string
  tasks?: string
  due?: string
  late?: number
  blocker?: string
  venue?: string
  status?: string
  weeks?: number
  alternatives?: string
  link?: string
}

const iso = () => isoDate(today())
const between = (a: string, b: string) => Math.round((parseDate(b).getTime() - parseDate(a).getTime()) / 86400000)
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

/** "Revisar expedientes (día 2 de 5)" se lee mejor sin el contador dentro de un mensaje. */
const bare = (t: string) => t.replace(/\s*\((día|semana) \d+ de \d+\)$/, '')

export function taskList(ts: Task[]) {
  const names = [...new Set(ts.map((t) => lower(bare(t.title))))]
  const n = names.slice(0, 3)
  if (!n.length) return ''
  const more = names.length > 3 ? ` (y ${names.length - 3} más)` : ''
  return (n.length === 1 ? n[0] : n.slice(0, -1).join(', ') + ' y ' + n[n.length - 1]) + more
}

export function dayName(d: string) {
  const n = daysUntil(d)
  if (n === 0) return 'hoy'
  if (n === 1) return 'mañana'
  return 'el ' + parseDate(d).toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' })
}

export function shortName(full: string, formal: boolean) {
  const p = full.trim().split(/\s+/)
  if (/^dra?\.?$/i.test(p[0]) && p[1]) return `${p[0]} ${p.length >= 4 ? p[p.length - 2] : p[1]}`
  if (formal && p.length >= 2) return `${p[0]} ${p.length >= 4 ? p[p.length - 2] : p[1]}`
  return p[0] ?? ''
}

/** Tú o usted: externos, coordinación, Dr. o Dra. y residentes de mayor año van de usted. */
export function defaultFormal(name: string, opts: { external?: boolean; coordinator?: boolean; year?: number | null; myYear?: number | null }) {
  if (opts.external || opts.coordinator) return true
  if (/^dra?\.?\s/i.test(name.trim())) return true
  if (opts.year && opts.myYear && opts.year > opts.myYear) return true
  return false
}

export function message(tone: Tone, name: string, formal: boolean, c: MsgCtx) {
  const N = shortName(name, formal)
  const P = c.project
  const T = c.tasks ?? ''
  const due = c.due ? fmtDate(c.due) : ''
  const link = c.link ? `\n\n${c.link}` : ''
  const f = formal
  let m = ''
  switch (tone) {
    case 'arrancar':
      m = f ? `Buen día, ${N}. Hoy arrancamos ${T} de ${P}. La meta es tenerlo para el ${due}. En la plataforma está la guía paso a paso. Quedo atento a cualquier comentario.`
        : `Hola ${N}. Hoy arrancamos ${T} de ${P}. La meta es tenerlo para el ${due}. En la plataforma está la guía paso a paso. Cualquier duda me dices.`
      break
    case 'avance':
      m = f ? `Buen día, ${N}. Vamos a la mitad de ${T} de ${P} (cierra el ${due}). Si gusta, me comparte lo que lleve para revisarlo.`
        : `Hola ${N}, vamos a la mitad de ${T} de ${P} (cierra el ${due}). ¿Cómo vas? Mándame lo que lleves para revisarlo.`
      break
    case 'recordar':
      m = f ? `Buen día, ${N}. Le recuerdo que ${c.due ? dayName(c.due) : 'pronto'} vence ${T} de ${P}. ¿Hay algo en lo que le pueda apoyar?`
        : `Hola ${N}, te recuerdo que ${c.due ? dayName(c.due) : 'pronto'} vence ${T} de ${P}. ¿Vamos bien o necesitas apoyo con algo?`
      break
    case 'presionar':
      m = f ? `Buen día, ${N}. En ${P} quedó pendiente ${T}, programado para el ${due}. ¿Me podría indicar para cuándo lo podríamos tener, para reacomodar el cronograma?`
        : `${N}, en ${P} quedó pendiente ${T}, que vencía el ${due}. ¿Me dices hoy para cuándo lo tienes? Así reacomodamos el cronograma.`
      break
    case 'escalar':
      m = f ? `Buen día, ${N}. ${P} lleva ${c.late} días de retraso en ${T}. ¿Podríamos vernos 15 minutos esta semana para revisarlo? Dígame qué día le acomoda.`
        : `${N}, ${P} lleva ${c.late} días de retraso en ${T}. Veámonos 15 minutos esta semana para destrabarlo; dime qué día puedes. Si ahora no hay forma de avanzar, lo reasignamos para no detener al resto del equipo.`
      break
    case 'destrabar':
      m = f ? `Buen día, ${N}. Para seguir con ${P} necesitamos resolver esto: ${lower(c.blocker ?? '')}. ¿Me podría apoyar con ello esta semana?`
        : `Hola ${N}, para seguir con ${P} necesitamos destrabar esto: ${lower(c.blocker ?? '')}. ¿Me ayudas a resolverlo esta semana?`
      break
    case 'editorial':
      m = f ? `Buen día, ${N}. ${P} lleva ${c.weeks} semanas en «${lower(c.status ?? '')}» en ${c.venue}. ¿Le parece si escribimos al editor esta semana?`
        : `Hola ${N}, ${P} lleva ${c.weeks} semanas en «${lower(c.status ?? '')}» en ${c.venue}. ¿Puedes revisar el portal? Si no hay movimiento, esta semana escribimos al editor.`
      break
    case 'urgente':
      m = f ? `Buen día, ${N}. La respuesta a los revisores de ${P} vence el ${due}. ¿Cómo vamos con los cambios? Necesitamos unos 3 días para que los coautores la revisen.`
        : `${N}, la respuesta a los revisores de ${P} vence el ${due}. ¿Cómo vas con los cambios? Necesitamos al menos 3 días para que los coautores la revisen.`
      break
    case 'reenviar':
      m = f ? `Buen día, ${N}. ${P} no fue aceptado en ${c.venue}. Propongo adaptarlo y enviarlo ${c.alternatives ? 'a ' + c.alternatives : 'a otra revista'}. ¿Qué le parece?`
        : `Hola ${N}, ${P} fue rechazado en ${c.venue}. Toca adaptarlo y reenviarlo${c.alternatives ? ' a ' + c.alternatives : ''}. ¿Lo vemos esta semana?`
      break
    case 'checkin':
      m = f ? `Buen día, ${N}. ¿Cómo va ${P}? Quedo atento por si necesita algo de mi parte.`
        : `Hola ${N}, ¿cómo va ${P}? ¿En qué etapa está y en qué te puedo ayudar?`
      break
    default:
      return ''
  }
  return m + link
}

export function weeklyMessage(name: string, formal: boolean, items: { project: string; tasks: Task[] }[]) {
  const N = shortName(name, formal)
  const lines = items.map((it) => {
    const late = it.tasks.some((t) => (daysUntil(t.due_date) ?? 0) < 0)
    const last = it.tasks.reduce((a, t) => (t.due_date > a ? t.due_date : a), '')
    return `\n${it.project}: ${taskList(it.tasks)}${late ? ' (hay pendientes atrasados)' : last ? ` (cierra el ${fmtDate(last)})` : ''}.`
  }).join('')
  return formal
    ? `Buen día, ${N}. Le comparto lo que sigue esta semana:\n${lines}\n\nQuedo atento a cualquier comentario.`
    : `Hola ${N}, esto es lo que toca esta semana:\n${lines}\n\nSi algo se complica, avísame antes del jueves para reacomodar.`
}

export function waLink(phone: string | null, text: string) {
  let d = (phone ?? '').replace(/\D/g, '')
  if (d.length === 10) d = '52' + d
  return `https://wa.me/${d.length >= 11 ? d : ''}?text=${encodeURIComponent(text)}`
}

export function projectLink(projectId: string, tab = 'seguimiento') {
  return `${appUrl()}#/proyectos/${projectId}?tab=${tab}`
}

// Personas ---------------------------------------------------------------------------

export function peopleOf(contacts: Contact[], externals: ExternalAuthor[], me: { id: string; residency_year: number | null }) {
  const map = new Map<string, Person>()
  for (const c of contacts) {
    map.set(c.user_id, {
      key: c.user_id, userId: c.user_id, externalId: null, name: c.full_name, phone: c.phone,
      formal: defaultFormal(c.full_name, { coordinator: c.role === 'coordinador', year: c.residency_year, myYear: me.residency_year }),
    })
  }
  for (const e of externals) {
    map.set('ext:' + e.id, { key: 'ext:' + e.id, userId: null, externalId: e.id, name: e.full_name, phone: e.phone ?? null, formal: true })
  }
  return map
}

// Cálculo ------------------------------------------------------------------------------

interface Input {
  me: string
  projects: Project[]
  tasks: Task[]
  submissions: Submission[]
  people: Map<string, Map<string, Person>>
  nudges: Nudge[]
  congresses?: Congress[]
  plans?: CongressPlan[]
}

function lastSent(nudges: Nudge[], projectId: string, person: Person) {
  const n = nudges
    .filter((x) => x.project_id === projectId && ((person.userId && x.to_user === person.userId) || (person.externalId && x.to_external === person.externalId)))
    .sort((a, b) => b.sent_at.localeCompare(a.sent_at))[0]
  return n?.sent_at ?? null
}

export function computeFollowUp({ me, projects, tasks, submissions, people, nudges, congresses = [], plans = [] }: Input): FollowItem[] {
  const out: FollowItem[] = []
  const now = iso()
  const push = (p: Project, tone: Tone, person: Person | null, why: string, ts: Task[], ctx: Partial<MsgCtx>) => {
    const sentAt = person ? lastSent(nudges, p.id, person) : null
    const wait = tone === 'escalar' || tone === 'presionar' || tone === 'urgente' ? 1 : 2
    const sent = !!sentAt && between(sentAt.slice(0, 10), now) < wait
    out.push({ key: `${p.id}:${tone}:${person?.key ?? 'yo'}:${ts[0]?.id ?? ''}`, tone, project: p, person, why, tasks: ts, sentAt, sent, ctx: { project: p.title, link: projectLink(p.id), ...ctx } })
  }

  for (const p of projects) {
    if (p.status === 'cerrado') continue
    const team = people.get(p.id) ?? new Map<string, Person>()
    const lead = p.created_by ? team.get(p.created_by) ?? null : null
    const pt = tasks.filter((t) => t.project_id === p.id && !t.done_at)

    if (p.follow_up_weeks) {
      if (lead && lead.userId !== me) {
        const base = lastSent(nudges, p.id, lead)?.slice(0, 10) ?? p.start_date ?? p.created_at.slice(0, 10)
        if (between(base, now) >= p.follow_up_weeks * 7) {
          push(p, 'checkin', lead, `Lo lleva ${lead.name}; toca preguntar cómo va (cada ${p.follow_up_weeks} ${p.follow_up_weeks === 1 ? 'semana' : 'semanas'}).`, [], {})
        }
      }
      continue
    }

    if (p.blocker) {
      const first = [...pt].sort((a, b) => a.due_date.localeCompare(b.due_date))[0]
      const who = (first?.assignee_id && team.get(first.assignee_id)) || lead
      if (who && who.userId !== me) push(p, 'destrabar', who, `El proyecto está bloqueado: ${p.blocker}.`, first ? [first] : [], { blocker: p.blocker })
      else push(p, 'propio', null, `El proyecto está bloqueado: ${p.blocker}. Resuélvelo o cámbialo en Editar.`, [], {})
    }

    const byPerson = new Map<string, Task[]>()
    for (const t of pt) {
      const k = t.assignee_id ?? (p.created_by ?? '')
      if (!k) continue
      byPerson.set(k, [...(byPerson.get(k) ?? []), t])
    }

    for (const [uid, ts] of byPerson) {
      const overdue = ts.filter((t) => (daysUntil(t.due_date) ?? 0) < 0).sort((a, b) => a.due_date.localeCompare(b.due_date))
      const soon = ts.filter((t) => { const d = daysUntil(t.due_date) ?? 99; return d >= 0 && d <= 2 }).sort((a, b) => a.due_date.localeCompare(b.due_date))
      if (uid === me) {
        if (overdue.length) push(p, 'propio', null, `Tienes ${overdue.length} ${overdue.length === 1 ? 'pendiente atrasado' : 'pendientes atrasados'}: ${taskList(overdue)}.`, overdue, {})
        else if (soon.some((t) => daysUntil(t.due_date) === 0)) {
          const hoy = soon.filter((t) => daysUntil(t.due_date) === 0)
          push(p, 'propio', null, `Hoy te toca ${taskList(hoy)}.`, hoy, {})
        }
        continue
      }
      const person = team.get(uid)
      if (!person) continue
      if (overdue.length) {
        const late = -(daysUntil(overdue[0].due_date) ?? 0)
        push(p, late >= 7 ? 'escalar' : 'presionar', person,
          `${overdue.length === 1 ? 'Una tarea vencida' : `${overdue.length} tareas vencidas`}; la más antigua hace ${late} ${late === 1 ? 'día' : 'días'}.`,
          overdue, { tasks: taskList(overdue), due: overdue[0].due_date, late })
        continue
      }
      if (soon.length) {
        push(p, 'recordar', person, `Vence ${dayName(soon[0].due_date)}${soon.length > 1 ? ` junto con ${soon.length - 1} más` : ''}.`, soon, { tasks: taskList(soon), due: soon[0].due_date })
        continue
      }
      const long = ts.find((t) => t.start_date && between(t.start_date, t.due_date) >= 3)
      if (long?.start_date) {
        const sinceStart = between(long.start_date, now)
        const mid = Math.floor(between(long.start_date, long.due_date) / 2)
        if (sinceStart >= 0 && sinceStart <= 1) push(p, 'arrancar', person, `Empieza ${dayName(long.start_date)} y dura hasta el ${fmtDate(long.due_date)}.`, [long], { tasks: lower(bare(long.title)), due: long.due_date })
        else if (mid >= 3 && sinceStart >= mid && sinceStart <= mid + 1) push(p, 'avance', person, 'Va a la mitad; buen momento para revisar avance.', [long], { tasks: lower(bare(long.title)), due: long.due_date })
      }
    }

    for (const s of submissions.filter((x) => x.project_id === p.id)) {
      const who = lead && lead.userId !== me ? lead : null
      const since = s.status_date ?? s.submitted_on
      if (s.kind === 'revista') {
        if (s.status !== 'Por enviar' && !s.submitted_on) push(p, 'registrar', null, `Falta la fecha de envío a ${s.venue}. Sin ella no se puede dar seguimiento.`, [], {})
        else if ((s.status === 'Cambios mayores' || s.status === 'Cambios menores') && s.response_due && (daysUntil(s.response_due) ?? 99) <= 10) {
          if (who) push(p, 'urgente', who, `La respuesta a revisores vence ${dayName(s.response_due)}.`, [], { due: s.response_due })
          else push(p, 'propio', null, `La respuesta a revisores de ${s.venue} vence ${dayName(s.response_due)}.`, [], {})
        } else if (IN_REVIEW.includes(s.status) && since) {
          const weeks = Math.floor(between(since, now) / 7)
          if (weeks >= 8) {
            if (who) push(p, 'editorial', who, `Lleva ${weeks} semanas sin cambio de estado; lo habitual es tener respuesta en 6 a 8.`, [], { venue: s.venue, status: s.status, weeks })
            else push(p, 'propio', null, `Lleva ${weeks} semanas en «${lower(s.status)}» en ${s.venue}; revisa el portal o escribe al editor.`, [], {})
          }
        } else if (s.status === 'Rechazado') {
          if (who) push(p, 'reenviar', who, `Lo rechazaron${s.alternatives ? `; siguiente opción: ${s.alternatives}` : '; falta definir la siguiente revista'}.`, [], { venue: s.venue, alternatives: s.alternatives ?? '' })
          else push(p, 'propio', null, `Rechazado en ${s.venue}${s.alternatives ? `; siguiente opción: ${s.alternatives}` : '; define la siguiente revista'}.`, [], {})
        }
      } else {
        if (s.status === 'Enviado' && since && between(since, now) >= 14) push(p, 'congreso', null, `Revisa si ya hay respuesta del resumen en ${s.venue}${s.external_id ? ` (${s.external_id})` : ''}.`, [], {})
        if (s.status === 'Aceptado' && s.event_date) {
          const d = daysUntil(s.event_date) ?? -1
          if (d >= 0 && d <= 21) push(p, 'congreso', null, `Se presenta ${dayName(s.event_date)} en ${s.venue}: confirma quién presenta y ten listo ${s.format === 'Cartel' ? 'el cartel' : s.format === 'Oral' ? 'la presentación' : 'el material'}.`, [], {})
        }
      }
    }
  }

  for (const plan of plans) {
    if (plan.decision === 'no') continue
    const c = congresses.find((x) => x.id === plan.congress_id)
    if (!c) continue
    const next = milestones(c.abstract_deadline).find((m) => (daysUntil(m.date) ?? -1) >= 0)
    if (!next || (daysUntil(next.date) ?? 99) > 7) continue
    const fake = { id: 'c:' + c.id, title: c.acronym ?? c.name, status: 'abierto', created_at: now, created_by: null } as unknown as Project
    out.push({
      key: 'c:' + c.id, tone: 'congreso', project: fake, person: null, tasks: [], sentAt: null, sent: false,
      why: `${next.label} ${dayName(next.date)}${next.hint ? `: ${lower(next.hint)}` : ''}. Cierre ${fmtDate(c.abstract_deadline)}.${plan.decision === 'si' ? '' : ' Aún no decides qué mandar.'}`,
      ctx: { project: c.acronym ?? c.name },
    })
  }

  return out.sort((a, b) => Number(a.sent) - Number(b.sent) || TONES[a.tone].order - TONES[b.tone].order || (a.person?.name ?? '').localeCompare(b.person?.name ?? ''))
}

/** Tareas de esta semana (lunes a domingo) por persona, para el mensaje semanal. */
export function weekPlan(tasks: Task[]) {
  const t = today()
  const monday = new Date(t); monday.setDate(t.getDate() - ((t.getDay() + 6) % 7))
  const sunday = new Date(monday); sunday.setDate(monday.getDate() + 6)
  const end = isoDate(sunday)
  const map = new Map<string, Task[]>()
  for (const x of tasks) {
    if (x.done_at || !x.assignee_id) continue
    const starts = x.start_date ?? x.due_date
    if (starts > end) continue
    map.set(x.assignee_id, [...(map.get(x.assignee_id) ?? []), x])
  }
  return { monday: isoDate(monday), sunday: end, byPerson: map }
}

/** Cumplimiento por integrante: hechas, a tiempo, vencidas y de hoy. */
export function compliance(tasks: Task[], uid: string) {
  const mine = tasks.filter((t) => t.assignee_id === uid)
  const done = mine.filter((t) => t.done_at)
  const onTime = done.filter((t) => t.done_at!.slice(0, 10) <= t.due_date)
  const overdue = mine.filter((t) => !t.done_at && (daysUntil(t.due_date) ?? 0) < 0)
  const todayList = mine.filter((t) => !t.done_at && daysUntil(t.due_date) === 0)
  const due = mine.filter((t) => (daysUntil(t.due_date) ?? 1) <= 0)
  const rate = due.length ? Math.round((due.filter((t) => t.done_at).length / due.length) * 100) : null
  return { total: mine.length, done: done.length, onTime: onTime.length, overdue, today: todayList, rate }
}
