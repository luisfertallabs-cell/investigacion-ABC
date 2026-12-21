import { supabase } from './supabase'
import { extractFile } from './extract'
import type { Reading, ReadingProgress } from './types'

export const BUCKET = 'lecturas'

export type ReadingState = 'nueva' | 'leyendo' | 'leida' | 'completada'
export const STATE_LABEL: Record<ReadingState, string> = { nueva: 'Sin abrir', leyendo: 'Leyendo', leida: 'Leída', completada: 'Completada' }

export function stateOf(p: ReadingProgress | null | undefined): ReadingState {
  if (!p) return 'nueva'
  if (p.completed_at) return 'completada'
  if (p.read_at) return 'leida'
  return 'leyendo'
}

/** Sube el PDF al bucket privado y guarda su texto por página. Devuelve la ruta y el número de páginas. */
export async function uploadReadingPdf(reading: Pick<Reading, 'id' | 'program_id'>, file: File, onProgress?: (msg: string) => void) {
  if (file.size > 50 * 1024 * 1024) throw new Error('El PDF pesa más de 50 MB')
  onProgress?.('Leyendo el PDF')
  const x = await extractFile(file, (d, t) => onProgress?.(`Leyendo página ${d} de ${t}`))
  if (x.kind !== 'pdf') throw new Error('Sube un archivo PDF')
  const path = `${reading.program_id}/${reading.id}.pdf`
  onProgress?.('Subiendo')
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { upsert: true, contentType: 'application/pdf' })
  if (error) throw new Error(/bucket/i.test(error.message) ? 'Falta aplicar la migración de lectura guiada (bucket lecturas)' : error.message)
  await supabase.from('reading_pages').delete().eq('reading_id', reading.id)
  const rows = x.pages.filter((p) => p.page).map((p) => ({ reading_id: reading.id, page: p.page!, content: p.text.slice(0, 40000) }))
  for (let i = 0; i < rows.length; i += 50) {
    const { error: e } = await supabase.from('reading_pages').insert(rows.slice(i, i + 50))
    if (e) throw new Error(e.message)
  }
  const scanned = x.chars / Math.max(1, x.pageCount ?? 1) < 60
  return { path, pages: x.pageCount ?? rows.length, scanned }
}

/** URL firmada por una hora para leer el PDF. */
export async function pdfUrl(path: string) {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 3600)
  if (error) return null
  return data.signedUrl
}

/** Lunes de la semana de una fecha (para agrupar el archivo por semana). */
export function weekOf(iso: string) {
  const d = new Date(iso + 'T12:00:00')
  const day = (d.getDay() + 6) % 7
  d.setDate(d.getDate() - day)
  return d.toISOString().slice(0, 10)
}
