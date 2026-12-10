import { supabase } from './supabase'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export type AdvisorEvent =
  | { type: 'thread'; id: string }
  | { type: 'delta'; text: string }
  | { type: 'status'; text: string }
  | { type: 'done' }
  | { type: 'error'; message: string }

/** Envía un mensaje a la Edge Function "asesor" y entrega los eventos SSE conforme llegan. */
export async function askAdvisor(
  body: { message: string; thread_id?: string | null; project_id?: string | null },
  onEvent: (e: AdvisorEvent) => void,
  signal?: AbortSignal,
) {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  let res: Response
  try {
    res = await fetch(`${url}/functions/v1/asesor`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: key ?? '' },
      body: JSON.stringify(body),
      signal,
    })
  } catch {
    if (signal?.aborted) return
    onEvent({ type: 'error', message: 'No se pudo conectar con el asesor. Verifica que la función esté desplegada.' })
    return
  }
  if (!res.ok || !res.body) {
    let message = res.status === 404 ? 'El asesor aún no está desplegado en Supabase.' : 'El asesor no está disponible.'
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
