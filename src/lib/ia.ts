import { supabase } from './supabase'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

export type IAResult<T> = { data: T; error?: undefined } | { data?: undefined; error: string }

/** Llama a una acción de la Edge Function "ia" y devuelve su JSON. */
export async function ia<T = Record<string, unknown>>(action: string, body: Record<string, unknown> = {}): Promise<IAResult<T>> {
  const { data } = await supabase.auth.getSession()
  try {
    const res = await fetch(`${url}/functions/v1/ia`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}`, apikey: key ?? '' },
      body: JSON.stringify({ action, ...body }),
    })
    // La función responde en flujo: espacios mientras trabaja y al final el JSON (o { error }).
    const j = (await res.json().catch(() => ({}))) as { error?: string }
    if (!res.ok) {
      const fallback = res.status === 404 ? 'La función ia aún no está desplegada en Supabase.'
        : res.status === 546 || res.status === 504 ? 'La IA tardó más de lo que permite Supabase. Intenta con menos material o menos elementos a la vez.'
        : 'La IA no está disponible.'
      return { error: j.error ?? fallback }
    }
    if (typeof j.error === 'string') return { error: j.error }
    return { data: j as T }
  } catch {
    return { error: 'No se pudo conectar. Verifica que la función ia esté desplegada.' }
  }
}

/** Lee un archivo como base64 sin el prefijo data:. */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })
}
