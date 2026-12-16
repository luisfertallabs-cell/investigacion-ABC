import { supabase } from './supabase'
import { chunk, extractFile, looksScanned, type Extracted } from './extract'
import { fileToBase64, ia } from './ia'
import { fromAI, toRow } from './refs'
import type { StudyTopic } from './types'

export const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export const monthLabel = (m: string | null) => {
  if (!m) return 'Sin mes'
  const [y, mm] = m.split('-').map(Number)
  return `${MONTHS[(mm || 1) - 1].replace(/^./, (c) => c.toUpperCase())} ${y}`
}
export const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`

/** Extrae el texto de un archivo y lo guarda como fuente con fragmentos buscables. */
export async function uploadSource(
  file: File,
  opts: { title?: string; plan_id?: string | null; topic_id?: string | null },
  onStatus: (text: string) => void,
) {
  onStatus('Leyendo el archivo')
  let x: Extracted = await extractFile(file, (d, t) => onStatus(`Leyendo página ${d} de ${t}`))
  if (looksScanned(x)) {
    if (file.size > 16_000_000) throw new Error('El PDF parece escaneado y pesa más de 16 MB. Sube una versión con texto o divídelo.')
    onStatus('El PDF no tiene texto; transcribiendo con IA')
    const r = await ia<{ pages: { page: number; text: string }[] }>('ocr', { pdf: await fileToBase64(file) })
    if (r.error !== undefined) throw new Error(r.error)
    x = { ...x, pages: r.data.pages.map((p) => ({ page: p.page, text: p.text })), chars: r.data.pages.reduce((a, p) => a + p.text.length, 0) }
  }
  const parts = chunk(x.pages)
  if (!parts.length) throw new Error('No se encontró texto en el archivo')
  const { data: src, error } = await supabase.from('study_sources').insert({
    title: (opts.title || file.name.replace(/\.[^.]+$/, '')).slice(0, 300),
    kind: x.kind, pages: x.pageCount, chars: x.chars, plan_id: opts.plan_id ?? null, topic_id: opts.topic_id ?? null,
  }).select('id').single()
  if (error || !src) throw new Error(error?.message ?? 'No se pudo guardar la fuente')
  for (let i = 0; i < parts.length; i += 200) {
    onStatus(`Guardando ${Math.min(i + 200, parts.length)} de ${parts.length} fragmentos`)
    const { error: e } = await supabase.from('study_chunks').insert(parts.slice(i, i + 200).map((p, k) => ({ source_id: src.id, idx: i + k, page: p.page, content: p.content })))
    if (e) throw new Error(e.message)
  }
  return { id: src.id as string, pages: x.pageCount, fragments: parts.length }
}

export interface PlanProposal { topics: { month: string; title: string; summary: string; subtopics: { title: string; summary: string }[] }[] }

/** Guarda temas y subtemas propuestos por la IA. */
export async function saveTopics(planId: string, proposal: PlanProposal) {
  let pos = 0
  for (const t of proposal.topics) {
    const month = /^\d{4}-\d{2}$/.test(t.month) ? `${t.month}-01` : null
    const { data } = await supabase.from('study_topics').insert({ plan_id: planId, title: t.title.slice(0, 300), summary: t.summary.slice(0, 2000), month, position: pos++ }).select('id').single()
    if (data && t.subtopics.length) {
      await supabase.from('study_topics').insert(t.subtopics.map((s, k) => ({ plan_id: planId, parent_id: data.id, title: s.title.slice(0, 300), summary: s.summary.slice(0, 2000), month, position: k })))
    }
  }
}

/** Pide tarjetas a la IA y las guarda en el mazo del usuario. */
export async function generateCards(args: { topic?: StudyTopic | null; source_id?: string; from?: number; to?: number; n: number; focus?: string; plan_id?: string | null }) {
  const r = await ia<{ cards: { front: string; back: string; source: string }[] }>('cards', {
    topic_id: args.topic?.id, source_id: args.source_id, from: args.from, to: args.to, n: args.n, focus: args.focus,
  })
  if (r.error !== undefined) return { error: r.error }
  const rows = r.data.cards.filter((c) => c.front.trim() && c.back.trim()).map((c) => ({
    front: c.front.slice(0, 1000), back: c.back.slice(0, 3000), source: c.source.slice(0, 500),
    topic_id: args.topic?.id ?? null, plan_id: args.topic?.plan_id ?? args.plan_id ?? null,
  }))
  const { error } = await supabase.from('flashcards').insert(rows)
  return error ? { error: error.message } : { count: rows.length }
}

/** Guarda referencias devueltas por la IA en un tema o un proyecto. */
export async function saveAIRefs(refs: Record<string, unknown>[], target: { topic_id?: string; project_id?: string }) {
  const rows = refs.map(fromAI).filter((r) => r.title).map((r, k) => ({ ...toRow(r), ...target, position: k }))
  if (!rows.length) return 0
  const { error } = await supabase.from('refs').insert(rows)
  return error ? 0 : rows.length
}
