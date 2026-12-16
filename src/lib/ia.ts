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
    const j = await res.json().catch(() => ({}))
    if (!res.ok) return { error: (j as { error?: string }).error ?? (res.status === 404 ? 'La función ia aún no está desplegada en Supabase.' : 'La IA no está disponible.') }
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
