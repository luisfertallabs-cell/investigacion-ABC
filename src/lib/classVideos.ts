import { addDays, daysUntil, fmtDate, isoDate, parseDate } from './format'
import type { VideoStatus } from './types'

export const VIDEO_STATUS: Record<VideoStatus, string> = {
  pendiente: 'Pendiente de subir',
  revision: 'En revisión',
  correcciones: 'Con correcciones',
  aprobado: 'Aprobado',
  publicado: 'Publicado',
}

export const VIDEO_TONE: Record<VideoStatus, string> = {
  pendiente: 'outline', revision: 'brand', correcciones: 'soon', aprobado: 'ok', publicado: 'ok',
}

/** La entrega vence 7 días antes de la clase. */
export const videoDue = (classDate: string) => isoDate(addDays(parseDate(classDate), -7))

/** Cuenta regresiva para entregar y su urgencia (vencido, 3 días o menos, resto). */
export function countdown(classDate: string): { text: string; tone: 'late' | 'soon' | '' } {
  const due = videoDue(classDate)
  const d = daysUntil(due) ?? 0
  if (d < 0) return { text: `Entrega vencida hace ${-d === 1 ? '1 día' : `${-d} días`}`, tone: 'late' }
  if (d === 0) return { text: 'Entrega hoy', tone: 'soon' }
  if (d === 1) return { text: 'Entrega mañana', tone: 'soon' }
  return { text: `Entrega en ${d} días, ${fmtDate(due, { day: 'numeric', month: 'short' })}`, tone: d <= 3 ? 'soon' : '' }
}

/** Enlace de Google Drive para verlo dentro de SARA; null si no es de Drive. */
export function driveEmbed(url: string): string | null {
  try {
    const u = new URL(url)
    if (!/(^|\.)google\.com$/.test(u.hostname)) return null
    const m = u.pathname.match(/\/file\/d\/([\w-]+)/)
    const id = m?.[1] ?? u.searchParams.get('id')
    return id ? `https://drive.google.com/file/d/${id}/preview` : null
  } catch { return null }
}
