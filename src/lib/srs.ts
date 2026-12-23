import { addDays, isoDate, today } from './format'
import type { Flashcard } from './types'

/** Calificaciones de repaso: 0 Otra vez, 1 Difícil, 2 Bien, 3 Fácil (teclas 1 a 4). */
export const GRADES = [
  { value: 0, label: 'Otra vez' },
  { value: 1, label: 'Difícil' },
  { value: 2, label: 'Bien' },
  { value: 3, label: 'Fácil' },
] as const

/** Nivel de dificultad del contenido de una tarjeta, elegido al crearla. */
export const LEVELS = [
  { value: 1, label: 'Básico', hint: 'Definiciones, datos y conceptos esenciales' },
  { value: 2, label: 'Intermedio', hint: 'Clasificaciones, criterios y manejo habitual' },
  { value: 3, label: 'Avanzado', hint: 'Decisiones clínicas, excepciones y complicaciones' },
  { value: 4, label: 'Muy difícil', hint: 'Casos de examen, matices de guías y cifras finas' },
] as const
export const levelLabel = (n: number) => LEVELS.find((l) => l.value === n)?.label ?? 'Intermedio'

type CardState = Pick<Flashcard, 'ease' | 'interval_days' | 'reps' | 'lapses' | 'stability' | 'memory_difficulty' | 'last_review' | 'level'>

// FSRS 5 (Free Spaced Repetition Scheduler, el algoritmo que usa Anki desde la versión 23.10)
// con sus pesos por omisión. Modela cada tarjeta con estabilidad (días en que la probabilidad
// de recordarla baja a 90 %) y dificultad de memoria (1 a 10).
const W = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621]
const DECAY = -0.5
const FACTOR = 19 / 81
/** Retención buscada: se programa cada tarjeta cuando la probabilidad de recordarla llega a 90 %. */
export const RETENTION = 0.9
const MAX_DAYS = 365

const clampD = (d: number) => Math.min(10, Math.max(1, d))
const initD = (g: number) => clampD(W[4] - Math.exp(W[5] * (g - 1)) + 1)

/** Probabilidad de recordar la tarjeta hoy (1 si es nueva o se acaba de ver). */
export function retrievability(card: Pick<CardState, 'stability' | 'last_review'>, now = new Date()) {
  if (!card.stability || !card.last_review) return 1
  const t = Math.max(0, (now.getTime() - new Date(card.last_review).getTime()) / 86400000)
  return Math.pow(1 + FACTOR * t / card.stability, DECAY)
}

const intervalFor = (s: number) => Math.min(MAX_DAYS, Math.max(1, Math.round((s / FACTOR) * (Math.pow(RETENTION, 1 / DECAY) - 1))))

function next(card: CardState, g: number, now: Date) {
  // g de 1 (Otra vez) a 4 (Fácil)
  if (!card.stability || !card.memory_difficulty) {
    // Primera vez: el nivel elegido al crearla ajusta un poco la dificultad inicial.
    const d = clampD(initD(g) + ((card.level ?? 2) - 2) * 0.6)
    return { s: W[g - 1], d }
  }
  const s = card.stability
  const d0 = card.memory_difficulty
  const elapsed = card.last_review ? (now.getTime() - new Date(card.last_review).getTime()) / 86400000 : s
  const delta = -W[6] * (g - 3)
  const d = clampD(W[7] * initD(4) + (1 - W[7]) * (d0 + delta * (10 - d0) / 9))
  if (elapsed < 1) return { s: Math.max(0.01, s * Math.exp(W[17] * (g - 3 + W[18]))), d }
  const r = retrievability(card, now)
  if (g === 1) {
    const f = W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r))
    return { s: Math.max(0.01, Math.min(f, s)), d }
  }
  const hard = g === 2 ? W[15] : 1
  const easy = g === 4 ? W[16] : 1
  return { s: s * (Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1) * hard * easy + 1), d }
}

/** Nuevo estado de una tarjeta tras calificarla (0 a 3). Otra vez la deja para hoy. */
export function schedule(card: CardState, grade: number, now = new Date()) {
  const g = Math.min(4, Math.max(1, grade + 1))
  const res = next(card, g, now)
  // Los intervalos respetan el orden de los botones: Difícil no rebasa a Bien ni Bien a Fácil.
  let days = g === 1 ? 0 : intervalFor(res.s)
  if (g > 1) {
    const ivl = (k: number) => intervalFor(next(card, k, now).s)
    if (g === 2) days = Math.min(days, ivl(3))
    if (g === 3) days = Math.max(days, ivl(2) + (card.stability ? 1 : 0))
    if (g === 4) days = Math.max(days, Math.max(ivl(3), ivl(2) + 1) + 1)
  }
  const s = Number(res.s.toFixed(4))
  return {
    stability: s,
    memory_difficulty: Number(res.d.toFixed(3)),
    last_review: now.toISOString(),
    interval_days: days,
    reps: g === 1 ? 0 : card.reps + 1,
    lapses: card.lapses + (g === 1 && card.stability ? 1 : 0),
    ease: Number((1.3 + (11 - res.d) / 5).toFixed(2)),
    due: isoDate(addDays(today(), days)),
  }
}

/** Texto breve del intervalo que resultaría de una calificación. */
export function nextLabel(card: CardState, grade: number) {
  const d = schedule(card, grade).interval_days
  if (d === 0) return 'hoy'
  if (d < 30) return `${d} d`
  if (d < 365) return `${Math.round(d / 30)} m`
  return `${Math.round(d / 36.5) / 10} a`
}

/** Tarjeta nueva: nunca se ha calificado. */
export const isNew = (c: Pick<Flashcard, 'stability'>) => !c.stability

/** Orden de la sesión: primero las que más riesgo tienen de olvidarse, luego las nuevas por nivel. */
export function sessionOrder(cards: Flashcard[], now = new Date()) {
  const due = cards.filter((c) => !isNew(c)).sort((a, b) => retrievability(a, now) - retrievability(b, now))
  const fresh = cards.filter(isNew).sort((a, b) => a.level - b.level || a.created_at.localeCompare(b.created_at))
  // Intercala una nueva cada cuatro de repaso para que la sesión no se sienta pesada.
  const out: Flashcard[] = []
  while (due.length || fresh.length) {
    out.push(...due.splice(0, 4))
    if (fresh.length) out.push(fresh.shift()!)
  }
  return out
}
