import { addDays, isoDate, today } from './format'
import type { Flashcard } from './types'

/** Calificaciones de repaso: 0 Otra vez, 1 Difícil, 2 Bien, 3 Fácil. */
export const GRADES = [
  { value: 0, label: 'Otra vez' },
  { value: 1, label: 'Difícil' },
  { value: 2, label: 'Bien' },
  { value: 3, label: 'Fácil' },
] as const

/** Algoritmo SM 2 (variante de Anki) con cuatro botones. Devuelve el nuevo estado de la tarjeta. */
export function schedule(card: Pick<Flashcard, 'ease' | 'interval_days' | 'reps' | 'lapses'>, grade: number) {
  let { ease, interval_days: interval, reps, lapses } = card
  if (grade === 0) {
    lapses += 1
    reps = 0
    interval = 0
    ease = Math.max(1.3, ease - 0.2)
  } else {
    reps += 1
    if (reps === 1) interval = grade === 3 ? 4 : 1
    else if (reps === 2) interval = grade === 1 ? 3 : grade === 3 ? 8 : 6
    else interval = Math.round(Math.max(interval, 1) * (grade === 1 ? 1.2 : grade === 3 ? ease * 1.3 : ease))
    ease = Math.max(1.3, ease + (grade === 1 ? -0.15 : grade === 3 ? 0.15 : 0))
  }
  interval = Math.min(interval, 365)
  return { ease: Number(ease.toFixed(2)), interval_days: interval, reps, lapses, due: isoDate(addDays(today(), interval)) }
}

/** Texto breve del intervalo que resultaría de una calificación. */
export function nextLabel(card: Pick<Flashcard, 'ease' | 'interval_days' | 'reps' | 'lapses'>, grade: number) {
  const d = schedule(card, grade).interval_days
  if (d === 0) return 'hoy'
  if (d < 30) return `${d} d`
  if (d < 365) return `${Math.round(d / 30)} m`
  return '1 año'
}
