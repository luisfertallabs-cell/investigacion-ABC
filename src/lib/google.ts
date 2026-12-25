// Google Drive desde el navegador con Google Identity Services.
// Alcance drive.file: la app solo ve los archivos que ella misma crea o que el
// usuario abre con ella; nunca el resto de su Drive.

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined
const SCOPE = 'https://www.googleapis.com/auth/drive.file'
const API = 'https://www.googleapis.com/drive/v3'
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3'

export const googleConfigured = !!CLIENT_ID

interface TokenResponse { access_token?: string; expires_in?: number; error?: string }
interface TokenClient { requestAccessToken: (o?: { prompt?: string }) => void; callback: (r: TokenResponse) => void }
declare global {
  interface Window {
    google?: { accounts: { oauth2: { initTokenClient: (c: { client_id: string; scope: string; callback: (r: TokenResponse) => void; error_callback?: (e: { type: string }) => void }) => TokenClient } } }
  }
}

let script: Promise<void> | null = null
function loadScript() {
  if (!script) {
    script = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = 'https://accounts.google.com/gsi/client'
      s.async = true
      s.onload = () => resolve()
      s.onerror = () => { script = null; reject(new Error('No se pudo cargar Google')) }
      document.head.appendChild(s)
    })
  }
  return script
}

let token: { value: string; expires: number } | null = null

/** Pide (o reutiliza) un token de acceso. Debe llamarse desde un clic. */
export async function getToken(): Promise<string> {
  if (!CLIENT_ID) throw new Error('Google Drive no está configurado')
  if (token && token.expires > Date.now() + 60_000) return token.value
  await loadScript()
  return new Promise((resolve, reject) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPE,
      callback: (r) => {
        if (!r.access_token) return reject(new Error('Permiso de Google no concedido'))
        token = { value: r.access_token, expires: Date.now() + (r.expires_in ?? 3600) * 1000 }
        resolve(r.access_token)
      },
      error_callback: () => reject(new Error('Permiso de Google no concedido')),
    })
    client.requestAccessToken({ prompt: token ? '' : undefined })
  })
}

async function call<T>(url: string, init: RequestInit = {}): Promise<T> {
  const t = await getToken()
  const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${t}`, ...(init.headers ?? {}) } })
  if (res.status === 401) token = null
  if (!res.ok) {
    const body = await res.json().catch(() => null) as { error?: { message?: string } } | null
    const err = new Error(body?.error?.message ?? `Google respondió ${res.status}`) as Error & { status?: number }
    err.status = res.status
    throw err
  }
  return res.json() as Promise<T>
}

export interface DriveFile { id: string; name: string; webViewLink: string }

export function createFolder(name: string) {
  return call<DriveFile>(`${API}/files?fields=id,name,webViewLink`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder' }),
  })
}

/** Crea un documento de Google a partir de HTML (Drive lo convierte). */
export function createDoc(name: string, html: string, parent?: string | null) {
  const boundary = 'abc' + Math.random().toString(36).slice(2)
  const meta = { name, mimeType: 'application/vnd.google-apps.document', ...(parent ? { parents: [parent] } : {}) }
  const body =
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
    `--${boundary}\r\nContent-Type: text/html; charset=UTF-8\r\n\r\n${html}\r\n--${boundary}--`
  return call<DriveFile>(`${UPLOAD}/files?uploadType=multipart&fields=id,name,webViewLink`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  })
}

/** Comparte como editor con cada correo; devuelve cuántos se compartieron. */
export async function shareWith(fileId: string, emails: string[]) {
  let ok = 0
  for (const email of emails) {
    try {
      await call(`${API}/files/${fileId}/permissions?sendNotificationEmail=false`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'user', role: 'writer', emailAddress: email }),
      })
      ok++
    } catch { /* correo sin cuenta de Google u otro error: se omite */ }
  }
  return ok
}

/** Carpeta SARA del usuario en su Drive: la guardada si sigue existiendo, o una nueva. */
export async function saraFolder(stored?: string | null): Promise<DriveFile & { created: boolean }> {
  if (stored) {
    try {
      const f = await call<DriveFile & { trashed?: boolean }>(`${API}/files/${encodeURIComponent(stored)}?fields=id,name,webViewLink,trashed`)
      if (!f.trashed) return { ...f, created: false }
    } catch { /* borrada o sin acceso: se crea otra */ }
  }
  const f = await createFolder('SARA, fuentes de estudio')
  return { ...f, created: true }
}

/** Sube un archivo tal cual (PDF, Word, etc.) a una carpeta con carga reanudable. */
export async function uploadFile(file: File, parent: string): Promise<DriveFile> {
  const t = await getToken()
  const start = await fetch(`${UPLOAD}/files?uploadType=resumable&fields=id,name,webViewLink`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${t}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': file.type || 'application/octet-stream',
      'X-Upload-Content-Length': String(file.size),
    },
    body: JSON.stringify({ name: file.name, parents: [parent] }),
  })
  const url = start.headers.get('Location')
  if (!start.ok || !url) throw new Error(`Google Drive no aceptó el archivo (${start.status})`)
  const res = await fetch(url, { method: 'PUT', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file })
  if (!res.ok) throw new Error(`No se pudo subir a Google Drive (${res.status})`)
  return res.json() as Promise<DriveFile>
}

/** Tipo de documento a partir de un enlace pegado. */
export function kindFromUrl(url: string) {
  if (/\/folders\//.test(url)) return 'carpeta' as const
  if (/docs\.google\.com\/document/.test(url)) return 'documento' as const
  if (/docs\.google\.com\/spreadsheets/.test(url)) return 'hoja' as const
  if (/docs\.google\.com\/presentation/.test(url)) return 'presentacion' as const
  if (/\.pdf($|\?)/i.test(url)) return 'pdf' as const
  return 'enlace' as const
}
