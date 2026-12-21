import { supabase } from './supabase'
import { chunk, extractFile, isImage, looksScanned, pdfPagesAsImages, type Extracted } from './extract'
import { ia } from './ia'
import { fromAI, toRow } from './refs'
import type { StudyTopic } from './types'

export const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export const monthLabel = (m: string | null) => {
  if (!m) return 'Sin mes'
  const [y, mm] = m.split('-').map(Number)
  return `${MONTHS[(mm || 1) - 1].replace(/^./, (c) => c.toUpperCase())} ${y}`
}
export const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`

/** Reduce una foto a 1568 px por lado (lo que el modelo aprovecha) y la pasa a JPEG en base64. */
function imageToJpeg(file: File): Promise<{ media_type: string; data: string }> {
  return new Promise((resolve, reject) => {
    const src = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, 1568 / Math.max(img.width, img.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(img.width * scale)
      canvas.height = Math.round(img.height * scale)
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(src)
      resolve({ media_type: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.85).split(',')[1] })
    }
    img.onerror = () => { URL.revokeObjectURL(src); reject(new Error(`No se pudo abrir la imagen ${file.name}. Envíala como JPG o PNG.`)) }
    img.src = src
  })
}

type OcrPages = { pages: { page: number; text: string }[] }

/**
 * Lee cualquier archivo que la plataforma acepta y devuelve su texto por página.
 * PDF con texto, Word, PowerPoint, HTML y texto se leen en el navegador; los PDF
 * escaneados (hasta 16 MB) y las fotos se transcriben con la acción ocr.
 */
export async function readDocument(file: File, onStatus: (text: string) => void = () => {}): Promise<Extracted> {
  if (isImage(file)) {
    onStatus(`Transcribiendo la imagen ${file.name}`)
    const img = await imageToJpeg(file)
    const r = await ia<OcrPages>('ocr', { images: [img] })
    if (r.error !== undefined) throw new Error(r.error)
    const text = r.data.pages.map((p) => p.text).join('\n\n')
    return { pages: [{ page: null, text }], chars: text.length, pageCount: null, kind: 'imagen' }
  }
  onStatus('Leyendo el archivo')
  let x: Extracted = await extractFile(file, (d, t) => onStatus(`Leyendo página ${d} de ${t}`))
  if (looksScanned(x)) {
    // Por lotes de pocas páginas: cada llamada termina dentro del límite de tiempo de Supabase.
    const pages: { page: number; text: string }[] = []
    await pdfPagesAsImages(file, 4, async (images, first, last, total) => {
      onStatus(`El PDF no tiene texto; transcribiendo con IA las páginas ${first} a ${last} de ${total}`)
      const r = await ia<OcrPages>('ocr', { images })
      if (r.error !== undefined) throw new Error(`Páginas ${first} a ${last}: ${r.error}`)
      r.data.pages.forEach((p, k) => pages.push({ page: first + k, text: p.text }))
    })
    x = { ...x, pages, chars: pages.reduce((a, p) => a + p.text.length, 0) }
  }
  return x
}

/** Extrae el texto de un archivo y lo guarda como fuente con fragmentos buscables. */
export async function uploadSource(
  file: File,
  opts: { title?: string; plan_id?: string | null; topic_id?: string | null },
  onStatus: (text: string) => void,
) {
  const x = await readDocument(file, onStatus)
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

/** Propone el plan en dos pasos cortos: meses y títulos, y luego resúmenes y subtemas por lotes. */
export async function proposePlan(
  args: { title: string; text: string; start: string; end: string },
  onStatus: (text: string) => void,
): Promise<{ data: PlanProposal; error?: undefined } | { data?: undefined; error: string }> {
  onStatus('Organizando el programa por meses')
  const o = await ia<{ topics: { month: string; title: string }[] }>('plan', args)
  if (o.error !== undefined) return { error: o.error }
  const outline = o.data.topics.filter((t) => t.title.trim())
  if (!outline.length) return { error: 'No se encontraron temas en el programa' }
  const size = 10
  const batches: { month: string; title: string }[][] = []
  for (let i = 0; i < outline.length; i += size) batches.push(outline.slice(i, i + size))
  const details: PlanProposal['topics'][] = new Array(batches.length)
  let done = 0
  const run = async (i: number) => {
    const r = await ia<{ topics: { title: string; summary: string; subtopics: { title: string; summary: string }[] }[] }>('plan_detail', {
      title: args.title, text: args.text, topics: batches[i],
    })
    // Si un lote falla, sus temas se guardan sin resumen ni subtemas en lugar de perder todo.
    details[i] = batches[i].map((t, k) => {
      const d = r.data?.topics[k]
      return { month: t.month, title: t.title, summary: d?.summary ?? '', subtopics: d?.subtopics ?? [] }
    })
    done++
    onStatus(`Detallando temas, ${done} de ${batches.length} partes`)
  }
  onStatus(`Detallando temas, 0 de ${batches.length} partes`)
  await run(0) // el primero deja el programa en caché para los demás
  for (let i = 1; i < batches.length; i += 3) await Promise.all([i, i + 1, i + 2].filter((k) => k < batches.length).map(run))
  return { data: { topics: details.flat() } }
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

/** Verifica con IA y búsqueda web que la fuente exista, sea confiable y sirva para su plan. */
export async function verifySource(sourceId: string) {
  const r = await ia<{ status: string; note: string }>('verify_source', { source_id: sourceId })
  return r.error !== undefined ? { error: r.error } : { status: r.data.status, note: r.data.note }
}
