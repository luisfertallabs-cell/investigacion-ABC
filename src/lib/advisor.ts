import { supabase } from './supabase'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export type AdvisorEvent =
  | { type: 'thread'; id: string }
  | { type: 'delta'; text: string }
  | { type: 'status'; text: string }
  | { type: 'note'; id: string }
  | { type: 'done' }
  | { type: 'error'; message: string }

/** Envía un mensaje a la Edge Function "asesor" y entrega los eventos SSE conforme llegan. */
export function askAdvisor(
  body: { message: string; thread_id?: string | null; project_id?: string | null },
  onEvent: (e: AdvisorEvent) => void,
  signal?: AbortSignal,
) {
  return streamFunction('asesor', body, onEvent, signal)
}

/** Llama a una Edge Function que responde con SSE. */
export async function streamFunction(
  fn: 'asesor' | 'notas',
  body: unknown,
  onEvent: (e: AdvisorEvent) => void,
  signal?: AbortSignal,
) {
  const label = fn === 'asesor' ? 'El asesor' : 'El asistente de notas'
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
