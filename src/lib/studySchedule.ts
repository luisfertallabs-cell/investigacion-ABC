import { supabase } from './supabase'
import { addDays, isoDate, parseDate, today } from './format'
import { loadProgress } from './progress'
import type { StudyTopic } from './types'

/** Un tema del plan con fecha sugerida dentro de su mes, para agenda, calendario e Inicio. */
export interface StudyItem { key: string; date: string; topicId: string; planId: string; title: string; plan: string; done: boolean }

/**
 * Reparte los temas principales de cada mes en los días hábiles de ese mes (lunes a viernes),
 * en el orden del plan. Un tema dominado aparece como hecho.
 */
export async function studyItems(from: string, to: string): Promise<StudyItem[]> {
  const firstMonth = `${from.slice(0, 7)}-01`
  const { data: plans } = await supabase.from('study_plans').select('id,title,start_date')
  const ps = (plans ?? []) as { id: string; title: string; start_date: string | null }[]
  if (!ps.length) return []
  const [{ data }, progress] = await Promise.all([
    supabase.from('study_topics').select('id,plan_id,month,title,position').in('plan_id', ps.map((p) => p.id)).is('parent_id', null)
      .gte('month', firstMonth).lte('month', to).order('position').limit(2000),
    loadProgress(ps.map((p) => p.id)),
  ])
  const topics = (data ?? []) as Pick<StudyTopic, 'id' | 'plan_id' | 'month' | 'title' | 'position'>[]
  const groups = new Map<string, typeof topics>()
  for (const t of topics) if (t.month) groups.set(`${t.plan_id}|${t.month}`, [...(groups.get(`${t.plan_id}|${t.month}`) ?? []), t])
  const out: StudyItem[] = []
  for (const [k, list] of groups) {
    const [planId, month] = k.split('|')
    // Si el plan empieza a media mes (por ejemplo, una copia recibida), sus temas se reparten desde ese día.
    const start = ps.find((p) => p.id === planId)?.start_date
    const all = workdays(month)
    const late = start && start.slice(0, 7) === month.slice(0, 7) ? all.filter((d) => d >= start) : all
    const days = late.length ? late : all
    list.sort((a, b) => a.position - b.position).forEach((t, i) => {
      const date = days[Math.min(days.length - 1, Math.floor((i * days.length) / list.length))]
      if (date >= from && date <= to) out.push({
        key: `s${t.id}`, date, topicId: t.id, planId: t.plan_id, title: t.title,
        plan: ps.find((p) => p.id === t.plan_id)?.title ?? '', done: progress.get(t.id) === 'dominado',
      })
    })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date))
}

function workdays(month: string) {
  const start = parseDate(month)
  const out: string[] = []
  for (let d = start; d.getMonth() === start.getMonth(); d = addDays(d, 1)) if (d.getDay() % 6 !== 0) out.push(isoDate(d))
  return out
}

/** Tarjetas por repasar hoy. */
export async function dueCards() {
  const { count } = await supabase.from('flashcards').select('*', { count: 'exact', head: true }).eq('suspended', false).lte('due', isoDate(today()))
  return count ?? 0
}
