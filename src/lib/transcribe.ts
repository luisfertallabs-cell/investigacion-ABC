import { useEffect, useState } from 'react'
import { ia } from './ia'

/** Un trozo de la transcripción: segundo de inicio y texto. */
export interface Segment { t: number; text: string }
export interface AudioMetrics { loudness_db: number | null; silence_pct: number; clipping_pct: number }

export const mmss = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`
export const parseMmss = (v: string) => {
  const m = v.trim().match(/^(\d{1,3}):([0-5]\d)$/)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/** Audio del video a 16 kHz en mono (el navegador lo decodifica y remuestrea), con medidas de calidad. */
async function readAudio(file: File) {
  const buf = await file.arrayBuffer()
  const ctx = new AudioContext({ sampleRate: 16000 })
  let decoded: AudioBuffer
  try { decoded = await ctx.decodeAudioData(buf) } catch {
    throw new Error('Este navegador no pudo leer el audio del archivo. Prueba con un MP4 en Chrome o Edge.')
  } finally { ctx.close() }
  const n = decoded.length
  const mono = new Float32Array(n)
  for (let c = 0; c < decoded.numberOfChannels; c++) {
    const ch = decoded.getChannelData(c)
    for (let i = 0; i < n; i++) mono[i] += ch[i] / decoded.numberOfChannels
  }
  let sum = 0, clip = 0, silent = 0, windows = 0
  const W = 8000
  for (let i = 0; i < n; i += W) {
    let w = 0
    const end = Math.min(n, i + W)
    for (let k = i; k < end; k++) { const x = mono[k]; w += x * x; if (x > 0.99 || x < -0.99) clip++ }
    sum += w
    windows++
    if (10 * Math.log10(w / (end - i) + 1e-12) < -45) silent++
  }
  const metrics: AudioMetrics = {
    loudness_db: n ? Math.round(10 * Math.log10(sum / n + 1e-12)) : null,
    silence_pct: windows ? Math.round((silent / windows) * 100) : 0,
    clipping_pct: n ? Math.round((clip / n) * 10000) / 100 : 0,
  }
  return { audio: mono, duration: Math.round(decoded.duration), metrics }
}

/** Ocho fotogramas repartidos en el video, en JPEG de 1024 px, para revisar imagen y diapositivas. */
async function grabFrames(file: File, count = 8): Promise<{ t: number; data: string }[]> {
  const url = URL.createObjectURL(file)
  const v = document.createElement('video')
  v.muted = true
  v.preload = 'auto'
  v.src = url
  try {
    await new Promise<void>((ok, bad) => { v.onloadedmetadata = () => ok(); v.onerror = () => bad(new Error('video')) })
    const d = v.duration
    if (!isFinite(d) || !v.videoWidth) return []
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 1024 / v.videoWidth)
    canvas.width = Math.round(v.videoWidth * scale)
    canvas.height = Math.round(v.videoHeight * scale)
    const g = canvas.getContext('2d')!
    const out: { t: number; data: string }[] = []
    for (let i = 1; i <= count; i++) {
      const t = (d * i) / (count + 1)
      await new Promise<void>((ok) => { v.onseeked = () => ok(); v.currentTime = t })
      g.drawImage(v, 0, 0, canvas.width, canvas.height)
      out.push({ t: Math.round(t), data: canvas.toDataURL('image/jpeg', 0.7).split(',')[1] ?? '' })
    }
    return out
  } catch { return [] } finally { URL.revokeObjectURL(url) }
}

function whisper(audio: Float32Array, onEvent: (e: { type: string; progress?: number; done?: number; total?: number }) => void) {
  return new Promise<Segment[]>((resolve, reject) => {
    const w = new Worker(new URL('./workers/whisper.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e) => {
      const m = e.data
      if (m.type === 'done') { w.terminate(); resolve(m.segments) }
      else if (m.type === 'error') { w.terminate(); reject(new Error(m.message)) }
      else onEvent(m)
    }
    w.onerror = (e) => { w.terminate(); reject(new Error(e.message || 'No se pudo iniciar la transcripción')) }
    w.postMessage({ audio }, [audio.buffer])
  })
}

// Trabajos en curso por versión: siguen aunque se cierre la ventana o se cambie de pantalla.
export interface ReviewJob { step: 'audio' | 'modelo' | 'transcribiendo' | 'analizando' | 'listo' | 'error'; pct: number; text: string; result?: { score: number | null; report?: unknown } }
const jobs = new Map<string, ReviewJob>()
const listeners = new Set<() => void>()
const set = (id: string, j: ReviewJob) => { jobs.set(id, j); listeners.forEach((f) => f()) }

export function useReviewJob(versionId: string | undefined) {
  const [, tick] = useState(0)
  useEffect(() => { const f = () => tick((n) => n + 1); listeners.add(f); return () => { listeners.delete(f) } }, [])
  return versionId ? jobs.get(versionId) : undefined
}

/** Transcribe el archivo local, toma fotogramas y pide la revisión con IA. El video no se sube. */
export async function runReview(versionId: string, file: File) {
  const busy = jobs.get(versionId)
  if (busy && !['listo', 'error'].includes(busy.step)) return
  try {
    set(versionId, { step: 'audio', pct: 0, text: 'Preparando el audio' })
    const [{ audio, duration, metrics }, frames] = await Promise.all([readAudio(file), grabFrames(file)])
    const segments = await whisper(audio, (e) => {
      if (e.type === 'model') set(versionId, { step: 'modelo', pct: e.progress ?? 0, text: `Descargando el modelo de transcripción, ${e.progress ?? 0}% (solo la primera vez)` })
      if (e.type === 'progress' && e.total) set(versionId, { step: 'transcribiendo', pct: Math.round(((e.done ?? 0) / e.total) * 100), text: `Transcribiendo, ${e.done ? `minuto ${Math.min(Math.round(duration / 60), (e.done ?? 0) * 5)} de ${Math.max(1, Math.round(duration / 60))}` : `${Math.max(1, Math.round(duration / 60))} minutos de video; avanza cada 5 minutos`}` })
    })
    if (!segments.length) throw new Error('No se reconoció voz en el video')
    set(versionId, { step: 'analizando', pct: 100, text: 'Analizando la clase con la rúbrica (unos minutos)' })
    const r = await ia<{ score: number | null; report?: unknown }>('class_review', { version_id: versionId, segments, duration, audio: metrics, frames })
    if (r.error !== undefined) throw new Error(r.error)
    set(versionId, { step: 'listo', pct: 100, text: 'Revisión lista', result: r.data })
  } catch (err) {
    const msg = err instanceof Error ? err.message : ''
    set(versionId, { step: 'error', pct: 0, text: /fetch|network|load model|404/i.test(msg)
      ? 'No se pudo descargar el modelo de transcripción. Revisa tu conexión e intenta de nuevo.'
      : /memory|allocation|out of/i.test(msg) ? 'La computadora se quedó sin memoria con este video. Prueba con un archivo más corto o en otra computadora.'
      : msg || 'No se pudo revisar el video' })
  }
}

/** Vuelve a analizar con la transcripción guardada (sin archivo). */
export async function rerunReview(versionId: string) {
  set(versionId, { step: 'analizando', pct: 100, text: 'Analizando de nuevo con la transcripción guardada' })
  const r = await ia<{ score: number | null; report?: unknown }>('class_review', { version_id: versionId })
  if (r.error !== undefined) set(versionId, { step: 'error', pct: 0, text: r.error })
  else set(versionId, { step: 'listo', pct: 100, text: 'Revisión lista', result: r.data })
}

/** Estado actual de la revisión de una versión, fuera de React. */
export const reviewJob = (versionId: string) => jobs.get(versionId)
