import { supabase } from './supabase'
import { ia } from './ia'
import type { Exam } from './types'

export const EXAM_STATUS: Record<Exam['status'], string> = { borrador: 'En preparación', abierto: 'Abierto', cerrado: 'Cerrado' }
export const DIFFICULTY = ['', 'Básica', 'Intermedia', 'Avanzada']

/** Puntos de una respuesta en modo bono: 0.85 más hasta 0.15 por rapidez (igual que la base de datos). */
export function examPoints(correct: boolean, ms: number | null, fast: number, slow: number) {
  if (!correct) return 0
  const t = (ms ?? slow * 1000) / 1000
  return 0.85 + 0.15 * Math.max(0, Math.min(1, (slow - t) / (slow - fast)))
}

export function secs(ms: number | null | undefined) {
  if (ms == null) return ''
  const s = ms / 1000
  if (s < 60) return `${s.toFixed(s < 10 ? 1 : 0)} s`
  const m = Math.floor(s / 60)
  const r = Math.round(s % 60)
  return r ? `${m} min ${r} s` : `${m} min`
}
export const grade = (n: number | null | undefined) => (n == null ? '' : Number(n).toLocaleString('es-MX', { minimumFractionDigits: 1, maximumFractionDigits: 2 }))

/**
 * Banco de preguntas por lotes para no pasar el límite de tiempo de la función: primero los
 * objetivos y luego dos objetivos por llamada. Devuelve el número de preguntas agregadas.
 */
export async function buildBank(examId: string, opts: { per?: number; topics?: string; onStep?: (msg: string) => void } = {}) {
  const per = opts.per ?? 7
  opts.onStep?.('Definiendo los objetivos del tema')
  const o = await ia<{ objectives: string[] }>('exam_bank', { exam_id: examId, topics: opts.topics ?? '' })
  if (o.error !== undefined) throw new Error(o.error)
  const objectives = o.data.objectives
  if (!objectives.length) throw new Error('No se pudieron definir objetivos')
  let added = 0
  for (let i = 0; i < objectives.length; i += 2) {
    const which = [i, i + 1].filter((k) => k < objectives.length)
    opts.onStep?.(`Escribiendo preguntas del objetivo ${which.map((k) => k + 1).join(' y ')} de ${objectives.length}`)
    const r = await ia<{ added: number }>('exam_bank', { exam_id: examId, objectives, which, per, topics: opts.topics ?? '' })
    if (r.error !== undefined) throw new Error(added ? `${r.error} (ya se guardaron ${added} preguntas)` : r.error)
    added += r.data.added
  }
  return added
}

/** Examen de una clase; lo crea en preparación si no existe (solo admins). */
export async function ensureClassExam(cls: { id: string; program_id: string; title: string }) {
  const { data } = await supabase.from('exams').select('*').eq('class_id', cls.id).maybeSingle()
  if (data) return data as Exam
  const { data: made, error } = await supabase.from('exams').insert({ kind: 'clase', class_id: cls.id, program_id: cls.program_id, title: cls.title.slice(0, 300) }).select('*').single()
  if (error) throw new Error(/exams/.test(error.message) ? 'Falta aplicar la migración del examen por clase en Supabase' : error.message)
  return made as Exam
}

export const monthLabel = (month: string) => new Date(`${month.slice(0, 7)}-15T12:00:00`).toLocaleDateString('es-MX', { month: 'long', year: 'numeric' })

/** Examen mensual de un programa; lo crea en preparación con 20 preguntas si no existe (solo admins). */
export async function ensureMonthlyExam(programId: string, month: string) {
  const m = `${month.slice(0, 7)}-01`
  const { data } = await supabase.from('exams').select('*').eq('program_id', programId).eq('kind', 'mensual').eq('month', m).maybeSingle()
  if (data) return data as Exam
  const { data: made, error } = await supabase.from('exams').insert({ kind: 'mensual', program_id: programId, month: m, n_questions: 20, title: `Examen de ${monthLabel(m)}` }).select('*').single()
  if (error) throw new Error(/exams/.test(error.message) ? 'Falta aplicar la migración del examen por clase en Supabase' : error.message)
  return made as Exam
}

export interface DashExam { id: string; kind: 'clase' | 'mensual'; title: string; status: Exam['status']; date: string; presenter_id: string | null; mode: Exam['mode']; finished: number; started: number; avg_score: number | null; avg_ms: number | null; pct_ok: number | null; focus: number }
export interface DashPerson { user_id: string; name: string | null; year: number | null; scores: Record<string, { score: number | null; finished: boolean; ms: number }>; avg: number | null; focus: number }
export interface DashWeak { objective: string; exam: string; class_title: string | null; n: number; errors: number; pct_ok: number; avg_ms: number | null }
export interface Dashboard { month: string; exams: DashExam[]; people: DashPerson[]; weak: DashWeak[] }
export interface MyExam { id: string; kind: 'clase' | 'mensual'; title: string; status: Exam['status']; class_id: string | null; date: string; n_questions: number; started: boolean; finished: boolean; score: number | null; presenter: boolean }
