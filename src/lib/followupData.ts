import { supabase } from './supabase'
import { tasksFor } from './data'
import { peopleOf, type Person } from './followup'
import { addDays, isoDate, today } from './format'
import type { Contact, ExternalAuthor, Nudge, Project, Submission, Task } from './types'

export interface FollowData {
  tasks: Task[]
  submissions: Submission[]
  nudges: Nudge[]
  people: Map<string, Map<string, Person>>
}

/** Todo lo que necesita el seguimiento de un conjunto de proyectos. */
export async function loadFollowData(projects: Project[], me: { id: string; residency_year: number | null }): Promise<FollowData> {
  const ids = projects.map((p) => p.id)
  if (!ids.length) return { tasks: [], submissions: [], nudges: [], people: new Map() }
  const since = isoDate(addDays(today(), -90))
  const [tasks, subs, nudges, ext, contacts] = await Promise.all([
    tasksFor(ids),
    supabase.from('submissions').select('*').in('project_id', ids).then((r) => (r.data as Submission[]) ?? []),
    supabase.from('project_nudges').select('*').in('project_id', ids).gte('sent_at', since).then((r) => (r.data as Nudge[]) ?? []),
    supabase.from('project_external_authors').select('*').in('project_id', ids).then((r) => (r.data as ExternalAuthor[]) ?? []),
    Promise.all(ids.map((p) => Promise.resolve(supabase.rpc('project_contacts', { p })).then((r) => [p, (r.data as Contact[]) ?? []] as const))),
  ])
  const people = new Map<string, Map<string, Person>>()
  for (const [pid, cs] of contacts) people.set(pid, peopleOf(cs, ext.filter((e) => e.project_id === pid), me))
  return { tasks, submissions: subs, nudges, people }
}

export async function recordNudge(projectId: string, person: Person, tone: string) {
  const { data, error } = await supabase.from('project_nudges')
    .insert({ project_id: projectId, to_user: person.userId, to_external: person.externalId, tone })
    .select().single()
  return { nudge: data as Nudge | null, error }
}
