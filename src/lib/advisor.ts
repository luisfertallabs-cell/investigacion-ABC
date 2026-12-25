import { supabase } from './supabase'
import { STUDY_TYPES } from './roadmap'
import type { IdeaProposal } from './types'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** Cómo nació una discusión de proyecto (advisor_threads.kind). */
export type AdvisorMode = 'libre' | 'atorado' | 'revision' | 'literatura'

export type AdvisorEvent =
  | { type: 'thread'; id: string }
  | { type: 'delta'; text: string }
  | { type: 'status'; text: string }
  | { type: 'note'; id: string }
  | { type: 'done' }
  | { type: 'error'; message: string }

/** Envía un mensaje a la Edge Function "asesor" y entrega los eventos SSE conforme llegan. */
export function askAdvisor(
  body: { message: string; thread_id?: string | null; project_id?: string | null; page?: string; topic_id?: string | null; stage?: string | null; mode?: AdvisorMode | null; stage_context?: string | null },
  onEvent: (e: AdvisorEvent) => void,
  signal?: AbortSignal,
) {
  return streamFunction('asesor', body, onEvent, signal)
}

/** Llama a una Edge Function que responde con SSE. */
export async function streamFunction(
  fn: 'asesor' | 'notas' | 'ia',
  body: unknown,
  onEvent: (e: AdvisorEvent) => void,
  signal?: AbortSignal,
) {
  const label = fn === 'asesor' ? 'El asesor' : fn === 'ia' ? 'La IA' : 'El asistente de notas'
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  let res: Response
  try {
    res = await fetch(`${url}/functions/v1/${fn}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: key ?? '' },
      body: JSON.stringify(body),
      signal,
    })
  } catch {
    if (signal?.aborted) return
    onEvent({ type: 'error', message: `No se pudo conectar. Verifica que la función ${fn} esté desplegada.` })
    return
  }
  if (!res.ok || !res.body) {
    let message = res.status === 404 ? `${label} aún no está desplegado en Supabase.` : `${label} no está disponible.`
    try { const j = await res.json(); if (j?.error) message = j.error } catch { /* sin cuerpo */ }
    onEvent({ type: 'error', message })
    return
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    let idx
    while ((idx = buf.indexOf('\n\n')) >= 0) {
      const chunk = buf.slice(0, idx)
      buf = buf.slice(idx + 2)
      const line = chunk.split('\n').find((l) => l.startsWith('data: '))
      if (line) {
        try { onEvent(JSON.parse(line.slice(6)) as AdvisorEvent) } catch { /* fragmento inválido */ }
      }
    }
  }
}

/** Pide a la Edge Function "guia" una propuesta guiada para una idea. */
export async function proposeIdea(body: { title: string; description: string; area?: string }) {
  const catalog = STUDY_TYPES.map((s) => ({ key: s.key, name: s.name, when: s.when, phases: s.phases.map((p) => p.n) }))
  const { data } = await supabase.auth.getSession()
  try {
    const res = await fetch(`${url}/functions/v1/guia`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}`, apikey: key ?? '' },
      body: JSON.stringify({ ...body, catalog }),
    })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) return { error: (j as { error?: string }).error ?? (res.status === 404 ? 'La función guia aún no está desplegada en Supabase.' : 'El asesor no está disponible.') }
    return { proposal: (j as { proposal: IdeaProposal }).proposal }
  } catch {
    return { error: 'No se pudo conectar. Verifica que la función guia esté desplegada.' }
  }
}
