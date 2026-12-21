import { supabase } from './supabase'
import { addDays, isoDate, today } from './format'

/** Días activos, racha, minutos de la semana y logros, a partir de 90 días de actividad propia. */
export interface Motivation {
  streak: number
  best: number
  week: { day: string; minutes: number; active: boolean }[]
  goalDays: number
  hours: number
  reviews: number
  mastered: number
  research: number
  achievements: { key: string; label: string; done: boolean; progress: number }[]
}

export async function loadMotivation(uid: string, goal: number): Promise<Motivation> {
  const since = isoDate(addDays(today(), -90))
  const [ses, rev, act, revCount, mastered, allMin] = await Promise.all([
    supabase.from('study_sessions').select('day,minutes').eq('user_id', uid).gte('day', since).limit(5000),
    supabase.from('study_reviews').select('reviewed_at').eq('user_id', uid).gte('reviewed_at', since).limit(5000),
    supabase.from('activity').select('created_at,kind,n').eq('user_id', uid).gte('created_at', since).in('kind', ['tarea', 'registro', 'envio', 'evaluacion']).limit(5000),
    supabase.from('study_reviews').select('*', { count: 'exact', head: true }).eq('user_id', uid),
    supabase.from('study_progress').select('*', { count: 'exact', head: true }).eq('user_id', uid).eq('status', 'dominado'),
    supabase.from('study_sessions').select('minutes').eq('user_id', uid).limit(20000),
  ])
  const minutes = new Map<string, number>()
  for (const r of (ses.data ?? []) as { day: string; minutes: number }[]) minutes.set(r.day, (minutes.get(r.day) ?? 0) + r.minutes)
  const active = new Set<string>(minutes.keys())
  const local = (ts: string) => isoDate(new Date(ts))
  for (const r of (rev.data ?? []) as { reviewed_at: string }[]) active.add(local(r.reviewed_at))
  const acts = (act.data ?? []) as { created_at: string; kind: string; n: number }[]
  for (const r of acts) active.add(local(r.created_at))
  const research = acts.filter((a) => a.kind !== 'evaluacion').reduce((a, r) => a + (r.n ?? 1), 0)

  // Racha: días seguidos con actividad. Si hoy aún no hay, cuenta desde ayer.
  let d = today()
  if (!active.has(isoDate(d))) d = addDays(d, -1)
  let streak = 0
  while (active.has(isoDate(d))) { streak++; d = addDays(d, -1) }
  let best = 0, run = 0
  for (let i = 90; i >= 0; i--) {
    if (active.has(isoDate(addDays(today(), -i)))) { run++; best = Math.max(best, run) } else run = 0
  }
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = isoDate(addDays(today(), i - 6))
    return { day, minutes: minutes.get(day) ?? 0, active: active.has(day) }
  })
  const goalDays = [...minutes.values()].filter((m) => m >= goal).length
  const hours = Math.floor(((allMin.data ?? []) as { minutes: number }[]).reduce((a, r) => a + r.minutes, 0) / 60)
  const reviews = revCount.count ?? 0
  const dom = mastered.count ?? 0

  const goals: [string, string, number, number][] = [
    ['racha3', 'Racha de 3 días', streak, 3],
    ['racha7', 'Racha de 7 días', Math.max(streak, best), 7],
    ['racha30', 'Racha de 30 días', Math.max(streak, best), 30],
    ['meta5', 'Meta diaria 5 veces', goalDays, 5],
    ['meta20', 'Meta diaria 20 veces', goalDays, 20],
    ['horas10', '10 horas de estudio', hours, 10],
    ['horas50', '50 horas de estudio', hours, 50],
    ['tarjetas100', '100 tarjetas repasadas', reviews, 100],
    ['tarjetas1000', '1000 tarjetas repasadas', reviews, 1000],
    ['temas5', '5 temas dominados', dom, 5],
    ['temas25', '25 temas dominados', dom, 25],
    ['inv10', '10 avances de investigación', research, 10],
    ['inv50', '50 avances de investigación', research, 50],
  ]
  return {
    streak, best, week, goalDays, hours, reviews, mastered: dom, research,
    achievements: goals.map(([key, label, v, n]) => ({ key, label, done: v >= n, progress: Math.min(1, v / n) })),
  }
}
