// Edge Function "guia": convierte una idea en una propuesta de investigación
// guiada para residentes de cirugía: pregunta, diseño, tipo de estudio,
// factibilidad, riesgos, primeros pasos, qué aprender y las tareas de cada fase
// adaptadas a la idea, con la explicación de cómo hacer cada una.
//
// Recibe { title, description, area?, catalog: [{ key, name, when, phases: [nombre] }] }
// con el JWT del usuario y responde JSON { proposal } o { error }.
//
// Secrets: ANTHROPIC_API_KEY (obligatorio), GUIDE_MODEL y GUIDE_DAILY_LIMIT (opcionales).

import Anthropic from 'npm:@anthropic-ai/sdk@^1.19.0'
import { createClient } from 'npm:@supabase/supabase-js@2'

const MODEL = Deno.env.get('GUIDE_MODEL') ?? 'claude-sonnet-5-6'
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

interface Catalog { key: string; name: string; when: string; phases: string[] }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido' })

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!apiKey) return json(503, { error: 'El asesor no está configurado. Falta ANTHROPIC_API_KEY en los secrets de Supabase.' })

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

  const client = new Anthropic({ apiKey })
  try {
    const stream = client.messages.stream({
      model: MODEL,
      max_tokens: 16000,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: 'user', content: prompt }],
    })
    const msg = await stream.finalMessage()
    if (msg.stop_reason === 'refusal') return json(422, { error: 'No se pudo generar la propuesta para esa idea. Reformúlala con un enfoque clínico.' })
    const text = msg.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('')
    const proposal = JSON.parse(text)
    return json(200, { proposal })
  } catch (err) {
    console.error(err)
    let error = 'El asesor no respondió. Intenta de nuevo.'
    if (err instanceof Anthropic.RateLimitError) error = 'El asesor está saturado. Intenta en un minuto.'
    else if (err instanceof Anthropic.AuthenticationError) error = 'La clave de Anthropic no es válida.'
    else if (err instanceof SyntaxError) error = 'La respuesta llegó incompleta. Intenta de nuevo.'
    return json(502, { error })
  }
})
