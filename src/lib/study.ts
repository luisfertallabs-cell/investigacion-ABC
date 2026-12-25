import { supabase } from './supabase'
import { chunk, extractFile, isImage, looksScanned, pdfPagesAsImages, type Extracted } from './extract'
import { ia } from './ia'
import { fromAI, toRow } from './refs'
import type { StudyTopic } from './types'
import { cleanDiagram } from './diagram'
import { getToken, googleConfigured, saraFolder, uploadFile } from './google'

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

export interface CardRequest {
  topic?: StudyTopic | null
  /** Tema escrito libremente (sin tema del plan). */
  topic_title?: string
  source_id?: string
  source_ids?: string[]
  from?: number
  to?: number
  n: number
  /** 1 a 4, o 0 para mezclar niveles. */
  level?: number
  diagrams?: boolean
  focus?: string
  plan_id?: string | null
  /** Texto propio (por ejemplo un repaso rápido) del que salen las tarjetas. */
  text?: string
}

type AICard = { front: string; back: string; source: string; level: number; diagram: string }

/**
 * Pide tarjetas a la IA por lotes de hasta 12, tres a la vez, cada lote sobre un bloque
 * distinto del tema (así no se repiten y todo termina en poco tiempo), y las guarda en el mazo.
 * Si falta la migración 26 guarda sin nivel ni diagrama.
 */
export async function generateCards(args: CardRequest, onStatus: (text: string) => void = () => {}) {
  const size = 12
  const batches: number[] = []
  for (let left = Math.max(1, args.n); left > 0; left -= size) batches.push(Math.min(size, left))
  const sources = [...new Set([...(args.source_ids ?? []), ...(args.source_id ? [args.source_id] : [])])]
  let existing: string[] = []
  if (args.topic?.id) {
    const { data } = await supabase.from('flashcards').select('front').eq('topic_id', args.topic.id).order('created_at', { ascending: false }).limit(80)
    existing = ((data ?? []) as { front: string }[]).map((c) => c.front)
  }
  let saved = 0
  let done = 0
  let lastError = ''
  let legacy = false
  const save = async (rows: Record<string, unknown>[]) => {
    if (!legacy) {
      const { error } = await supabase.from('flashcards').insert(rows)
      if (!error) return ''
      if (!/level|diagram|source_id|column|schema cache/i.test(error.message)) return error.message
      legacy = true
    }
    const { error } = await supabase.from('flashcards').insert(rows.map(({ level: _l, diagram: _d, source_id: _s, ...r }) => r))
    return error?.message ?? ''
  }
  const run = async (i: number) => {
    const r = await ia<{ cards: AICard[] }>('cards', {
      topic_id: args.topic?.id, topic_title: args.topic ? undefined : args.topic_title, source_ids: sources, from: args.from, to: args.to,
      n: batches[i], level: args.level ?? 0, diagrams: args.diagrams ?? true, focus: args.focus, avoid: existing.slice(0, 80),
      text: args.text, part: batches.length > 1 ? i + 1 : 0, parts: batches.length > 1 ? batches.length : 0,
    })
    done++
    onStatus(batches.length > 1 ? `Creando tarjetas, ${done} de ${batches.length} partes listas` : 'Guardando')
    if (r.error !== undefined) { lastError = r.error; return }
    const rows = r.data.cards.filter((c) => c.front?.trim() && c.back?.trim()).map((c) => ({
      front: c.front.slice(0, 1000), back: c.back.slice(0, 3000), source: (c.source ?? '').slice(0, 500),
      level: Math.min(4, Math.max(1, Math.round(Number(c.level) || 2))),
      diagram: cleanDiagram(c.diagram ?? '').slice(0, 4000),
      source_id: sources.length === 1 ? sources[0] : null,
      topic_id: args.topic?.id ?? null, plan_id: args.topic?.plan_id ?? args.plan_id ?? null,
    }))
    if (!rows.length) return
    const err = await save(rows)
    if (err) { lastError = err; return }
    saved += rows.length
  }
  onStatus(batches.length > 1 ? `Creando tarjetas, 0 de ${batches.length} partes listas` : 'Creando tarjetas')
  for (let i = 0; i < batches.length; i += 3) await Promise.all([i, i + 1, i + 2].filter((k) => k < batches.length).map(run))
  if (!saved) return { error: lastError || 'No se crearon tarjetas' }
  return { count: saved, partial: lastError || undefined }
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

/** Plan personal donde quedan los temas que se piden al momento o salen de un artículo subido. */
export const REVIEW_PLAN = 'Temas de repaso'

/** Busca o crea un tema con ese título en el plan personal "Temas de repaso" (mes actual). */
export async function reviewTopic(userId: string, title: string): Promise<StudyTopic> {
  const clean = title.trim().slice(0, 300)
  let { data: plan } = await supabase.from('study_plans').select('id').eq('user_id', userId).eq('title', REVIEW_PLAN).limit(1).maybeSingle()
  if (!plan) {
    const r = await supabase.from('study_plans').insert({ title: REVIEW_PLAN, description: 'Temas que pides al momento o que salen de tus artículos' }).select('id').single()
    if (r.error || !r.data) throw new Error(r.error?.message ?? 'No se pudo crear el plan de repaso')
    plan = r.data
  }
  const { data: same } = await supabase.from('study_topics').select('*').eq('plan_id', plan!.id).ilike('title', clean.replace(/[%_]/g, '')).limit(1).maybeSingle()
  if (same) return same as StudyTopic
  const { count } = await supabase.from('study_topics').select('id', { count: 'exact', head: true }).eq('plan_id', plan!.id)
  const { data, error } = await supabase.from('study_topics').insert({ plan_id: plan!.id, title: clean, month: monthKey(), position: count ?? 0 }).select('*').single()
  if (error || !data) throw new Error(error?.message ?? 'No se pudo crear el tema')
  return data as StudyTopic
}

/**
 * Guarda una copia del archivo original en la carpeta SARA del Google Drive del usuario y
 * la liga a la fuente. Requiere VITE_GOOGLE_CLIENT_ID; el texto sigue en Supabase.
 */
export async function copyToDrive(file: File, sourceId: string, userId: string, stored: string | null | undefined) {
  if (!googleConfigured) throw new Error('Google Drive no está configurado en este sitio')
  await getToken()
  const known = stored ?? localStorage.getItem(`sara-drive-${userId}`)
  const folder = await saraFolder(known)
  if (folder.id !== known) {
    localStorage.setItem(`sara-drive-${userId}`, folder.id)
    await supabase.from('profiles').update({ drive_folder_id: folder.id }).eq('id', userId)
  }
  const f = await uploadFile(file, folder.id)
  await supabase.from('study_sources').update({ drive_file_id: f.id, drive_url: f.webViewLink }).eq('id', sourceId)
  return { file: f, folder }
}
