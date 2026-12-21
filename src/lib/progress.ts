import { supabase } from './supabase'
import { monthKey } from './study'
import type { StudyTopic } from './types'

export type TopicStatus = 'estudiando' | 'dominado'

/** Avance del usuario por tema (solo los suyos), opcionalmente de ciertos planes. */
export async function loadProgress(planIds?: string[]) {
  let q = supabase.from('study_progress').select('topic_id,plan_id,status')
  if (planIds) {
    if (!planIds.length) return new Map<string, TopicStatus>()
    q = q.in('plan_id', planIds)
  }
  const { data: { user } } = await supabase.auth.getUser()
  if (user) q = q.eq('user_id', user.id)
  const { data, error } = await q
  // Sin la migración 12 la tabla no existe: el avance queda vacío y el resto funciona.
  if (error) return new Map<string, TopicStatus>()
  return new Map(((data ?? []) as { topic_id: string; status: TopicStatus }[]).map((r) => [r.topic_id, r.status]))
}

/** Marca o desmarca un tema. `null` lo quita del avance. */
export async function setProgress(topicId: string, status: TopicStatus | null) {
  if (status === null) {
    const { data: { user } } = await supabase.auth.getUser()
    const { error } = await supabase.from('study_progress').delete().eq('topic_id', topicId).eq('user_id', user?.id ?? '')
    return error?.message
  }
  // plan_id lo corrige el trigger con el plan real del tema.
  const { error } = await supabase.from('study_progress').upsert({ topic_id: topicId, status, plan_id: '00000000-0000-0000-0000-000000000000' }, { onConflict: 'user_id,topic_id' })
  return error ? (error.code === '42P01' || /study_progress/.test(error.message) ? 'Falta aplicar la migración de avance de estudio en Supabase' : error.message) : undefined
}

/** Temas principales en el orden del plan: por mes y posición. */
export function ordered(topics: StudyTopic[]) {
  return topics
    .filter((t) => !t.parent_id)
    .sort((a, b) => (a.month ?? '9999').localeCompare(b.month ?? '9999') || a.position - b.position)
}

/** Siguiente tema por estudiar: el primero no dominado desde el mes actual, o el primero pendiente de antes. */
export function nextTopic(topics: StudyTopic[], progress: Map<string, TopicStatus>) {
  const list = ordered(topics).filter((t) => progress.get(t.id) !== 'dominado')
  const now = monthKey()
  const late = list.filter((t) => t.month && t.month < now)
  return late[0] ?? list.find((t) => !t.month || t.month >= now) ?? null
}

/** Porcentaje dominado de los temas principales. */
export function percent(topics: StudyTopic[], progress: Map<string, TopicStatus>) {
  const main = topics.filter((t) => !t.parent_id)
  if (!main.length) return { done: 0, total: 0, pct: 0 }
  const done = main.filter((t) => progress.get(t.id) === 'dominado').length
  return { done, total: main.length, pct: Math.round((done / main.length) * 100) }
}
