// Edge Function "guia": convierte una idea en una propuesta de investigación
// guiada para residentes de cirugía: pregunta, diseño, tipo de estudio,
// factibilidad, riesgos, primeros pasos, qué aprender y las tareas de cada fase
// adaptadas a la idea, con la explicación de cómo hacer cada una.
//
// Recibe { title, description, area?, catalog: [{ key, name, when, phases: [nombre] }] }
// con el JWT del usuario y responde JSON { proposal } o { error }.
//
// Secrets: GEMINI_API_KEY (obligatorio, de aistudio.google.com), GUIDE_MODEL y GUIDE_DAILY_LIMIT (opcionales).

import { createClient } from 'npm:@supabase/supabase-js@2'

const MODEL = pickModel(Deno.env.get('GUIDE_MODEL'), 'gemini-3.8-flash')
const DAILY_LIMIT = Number(Deno.env.get('GUIDE_DAILY_LIMIT') ?? '20')

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const SYSTEM = `Eres el asesor metodológico de la plataforma SARA (Sistema de Aprendizaje para Residentes del ABC), que usan residentes de cirugía del Centro Médico ABC en la Ciudad de México. Eres cirujano con maestría y doctorado en ciencias médicas y has guiado a muchos residentes a su primera publicación.

Tu tarea: convertir una idea en una propuesta factible para residentes y en una ruta de trabajo que les enseñe a hacerla. La plataforma reparte después las tareas día a día hasta la fecha meta y da seguimiento al equipo.

Reglas:
1. Español de México, con terminología quirúrgica mexicana. Tono formal, claro y alentador.
2. No inventes datos, cifras, referencias, autores ni nombres de revistas específicas. Si mencionas recursos, usa solo sitios conocidos y estables (PubMed, Cochrane, PROSPERO, EQUATOR, Rayyan, ICMJE) con su URL https.
3. Elige study_type entre las claves del catálogo. Prefiere el diseño más corto que conteste bien la pregunta; para residentes con poco tiempo, un diseño retrospectivo o una revisión suele ser lo realista.
4. phases debe tener exactamente las fases del tipo elegido, con el mismo nombre y en el mismo orden. Para cada fase da de 2 a 6 tareas concretas adaptadas a la idea, cada una con días de trabajo estimados (1 a 30) y una guía de 1 a 3 oraciones que explique cómo hacerla, pensada para alguien que la hace por primera vez.
5. learn: de 3 a 5 conceptos que el equipo debe aprender para este proyecto, cada uno con una oración de por qué importa.
6. No uses viñetas, guiones largos ni guiones cortos como separadores en ningún texto.
7. Nunca pidas ni repitas nombre, expediente u otro dato que identifique a un paciente.`

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'question', 'design', 'study_type', 'feasibility', 'risks', 'first_steps', 'learn', 'phases'],
  properties: {
    title: { type: 'string', description: 'Título tentativo del estudio' },
    question: { type: 'string', description: 'Pregunta de investigación en formato PICO o PECO' },
    design: { type: 'string', description: 'Diseño en una frase, con población, exposición y desenlace principal' },
    study_type: { type: 'string', enum: ['rs-ma', 'rs', 'rc', 'sc', 'cr', 'pp', 'ta', 'bd', 'otro'] },
    feasibility: { type: 'string', description: 'Qué se necesita y si es realista en una residencia, 1 o 2 oraciones' },
    risks: { type: 'array', items: { type: 'string' }, description: 'Máximo 3 riesgos metodológicos o prácticos' },
    first_steps: { type: 'array', items: { type: 'string' }, description: 'Máximo 4 acciones para la primera semana' },
    learn: { type: 'array', items: { type: 'string' } },
    phases: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'steps'],
        properties: {
          name: { type: 'string' },
          steps: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['title', 'days', 'guide'],
              properties: { title: { type: 'string' }, days: { type: 'integer' }, guide: { type: 'string' } },
            },
          },
        },
      },
    },
  },
}

// Cliente mínimo de la API de Gemini (REST, sin SDK) ------------------------------------
// Va incluido en cada función para que cada index.ts se pueda pegar solo en el dashboard.

const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/models'
type GPart = Record<string, unknown>
type GMsg = { role: 'user' | 'model'; parts: GPart[] }
type GTurn = {
  parts: GPart[]
  text: string
  calls: { name: string; args: Record<string, unknown>; id?: string }[]
  finish: string
  blocked: boolean
  sources: Map<string, string>
}

class GeminiError extends Error {
  constructor(public status: number, public detail: string) { super(`Gemini ${status}: ${detail.slice(0, 500)}`) }
}

/** Ignora valores de modelo heredados de Claude (variables viejas) y usa el de Gemini. */
function pickModel(v: string | undefined, fallback: string) { return v && !/^claude/i.test(v.trim()) ? v.trim() : fallback }

/** Gemini acepta JSON Schema, pero no todas las palabras clave: se quitan las que no usa. */
function gSchema(s: unknown): unknown {
  if (Array.isArray(s)) return s.map(gSchema)
  if (!s || typeof s !== 'object') return s
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(s as Record<string, unknown>)) {
    if (k === 'additionalProperties' || k === 'strict') continue
    out[k] = gSchema(v)
  }
  return out
}

/** Texto, o una lista de partes (texto, PDF o imágenes en base64). */
const gText = (text: string): GPart => ({ text })
const gFile = (mimeType: string, data: string): GPart => ({ inlineData: { mimeType, data } })

/** Une turnos seguidos del mismo rol y empieza siempre con el usuario, como pide la API. */
function gConvo(msgs: GMsg[]) {
  const out: GMsg[] = []
  for (const m of msgs) {
    if (!m.parts.length) continue
    const last = out[out.length - 1]
    if (last && last.role === m.role) last.parts.push(...m.parts)
    else out.push({ role: m.role, parts: [...m.parts] })
  }
  while (out.length && out[0].role !== 'user') out.shift()
  return out
}

const BLOCKED = ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'IMAGE_SAFETY', 'RECITATION']

/**
 * Llama a Gemini en flujo (SSE) y junta la respuesta. onText recibe cada fragmento de texto
 * visible y onSearch avisa cuando el modelo busca en Google.
 */
async function gemini(
  key: string,
  model: string,
  body: Record<string, unknown>,
  opts: { signal?: AbortSignal; onText?: (t: string) => void; onSearch?: () => void } = {},
): Promise<GTurn> {
  const r = await fetch(`${GEMINI_URL}/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: opts.signal,
  })
  if (!r.ok || !r.body) throw new GeminiError(r.status, await r.text().catch(() => ''))
  const turn: GTurn = { parts: [], text: '', calls: [], finish: '', blocked: false, sources: new Map() }
  let searched = false
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader()
  let buf = ''
  const handle = (line: string) => {
    if (!line.startsWith('data:')) return
    const raw = line.slice(5).trim()
    if (!raw || raw === '[DONE]') return
    const ev = JSON.parse(raw) as Record<string, any>
    if (ev.promptFeedback?.blockReason) turn.blocked = true
    const cand = ev.candidates?.[0]
    if (!cand) return
    for (const p of (cand.content?.parts ?? []) as GPart[]) {
      if (p.thought) continue // resumen del razonamiento: no se muestra ni se reenvía
      turn.parts.push(p)
      if (typeof p.text === 'string' && p.text) {
        turn.text += p.text
        opts.onText?.(p.text)
      }
      const fc = p.functionCall as { name?: string; args?: Record<string, unknown>; id?: string } | undefined
      if (fc?.name) turn.calls.push({ name: fc.name, args: fc.args ?? {}, id: fc.id })
    }
    const gm = cand.groundingMetadata
    if (gm) {
      if (!searched && (gm.webSearchQueries?.length || gm.groundingChunks?.length)) { searched = true; opts.onSearch?.() }
      for (const c of (gm.groundingChunks ?? []) as { web?: { uri?: string; title?: string } }[]) {
        if (c.web?.uri) turn.sources.set(c.web.uri, c.web.title || c.web.uri)
      }
    }
    if (cand.finishReason) {
      turn.finish = String(cand.finishReason)
      if (BLOCKED.includes(turn.finish)) turn.blocked = true
    }
  }
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buf += value
    let i: number
    while ((i = buf.indexOf('\n')) >= 0) {
      handle(buf.slice(0, i).replace(/\r$/, ''))
      buf = buf.slice(i + 1)
    }
  }
  if (buf.trim()) handle(buf.trim())
  return turn
}

/** Mensaje claro para el usuario a partir de un error de Gemini. */
function geminiMessage(err: unknown, what = 'La IA') {
  if (err instanceof GeminiError) {
    if (err.status === 429) return `${what} está saturada o se alcanzó la cuota de Gemini. Intenta en un minuto.`
    if (err.status === 401 || err.status === 403 || /API key|API_KEY/i.test(err.detail)) return 'La clave de Gemini no es válida o no tiene acceso a ese modelo.'
    if (err.status === 404) return 'El modelo de Gemini configurado no existe. Revisa las variables *_MODEL en Supabase.'
    if (err.status === 400) return 'La solicitud no se pudo procesar (revisa el tamaño del documento o de las imágenes).'
    if (err.status >= 500) return `${what} no está disponible por el momento. Intenta de nuevo.`
  }
  return ''
}

interface Catalog { key: string; name: string; when: string; phases: string[] }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido' })

  const apiKey = Deno.env.get('GEMINI_API_KEY')
  if (!apiKey) return json(503, { error: 'El asesor no está configurado. Falta GEMINI_API_KEY en los secrets de Supabase.' })

  const auth = req.headers.get('Authorization') ?? ''
  const url = Deno.env.get('SUPABASE_URL')!
  const db = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data: { user } } = await db.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
  if (!user) return json(401, { error: 'Sesión no válida' })

  let body: { title?: string; description?: string; area?: string; catalog?: Catalog[] }
  try { body = await req.json() } catch { return json(400, { error: 'Solicitud no válida' }) }
  const title = (body.title ?? '').trim().slice(0, 300)
  const description = (body.description ?? '').trim().slice(0, 4000)
  const catalog = Array.isArray(body.catalog) ? body.catalog.slice(0, 12) : []
  if (!title && !description) return json(400, { error: 'Escribe la idea' })
  if (!catalog.length || JSON.stringify(catalog).length > 20000) return json(400, { error: 'Catálogo no válido' })

  const since = new Date(Date.now() - 86400000).toISOString()
  const { count } = await admin.from('ai_usage').select('*', { count: 'exact', head: true }).eq('user_id', user.id).eq('fn', 'guia').gte('created_at', since)
  if ((count ?? 0) >= DAILY_LIMIT) return json(429, { error: `Alcanzaste el límite de ${DAILY_LIMIT} propuestas en 24 horas` })
  await admin.from('ai_usage').insert({ user_id: user.id, fn: 'guia' })

  const types = catalog.map((c) => `${String(c.key)}: ${String(c.name)}. Cuándo: ${String(c.when)}. Fases: ${(c.phases ?? []).map(String).join(' | ')}`).join('\n')
  const prompt = [
    `Idea: ${title || '(sin título)'}`,
    `Detalles: ${description || '(sin detalles)'}`,
    body.area ? `Área: ${String(body.area).slice(0, 120)}` : '',
    `Fecha de hoy: ${new Date().toISOString().slice(0, 10)}`,
    '',
    'Catálogo de tipos de estudio (usa la clave exacta y copia los nombres de fase del tipo que elijas):',
    types,
  ].filter((x) => x !== '').join('\n')

  try {
    const out = await gemini(apiKey, MODEL, {
      systemInstruction: { parts: [gText(SYSTEM)] },
      contents: [{ role: 'user', parts: [gText(prompt)] }],
      generationConfig: {
        maxOutputTokens: 32768,
        responseMimeType: 'application/json',
        responseJsonSchema: gSchema(SCHEMA),
        thinkingConfig: { thinkingLevel: 'low' },
      },
    })
    if (out.blocked) return json(422, { error: 'No se pudo generar la propuesta para esa idea. Reformúlala con un enfoque clínico.' })
    const proposal = JSON.parse(out.text)
    return json(200, { proposal })
  } catch (err) {
    console.error(err)
    let error = geminiMessage(err, 'El asesor') || 'El asesor no respondió. Intenta de nuevo.'
    if (err instanceof SyntaxError) error = 'La respuesta llegó incompleta. Intenta de nuevo.'
    return json(502, { error })
  }
})
