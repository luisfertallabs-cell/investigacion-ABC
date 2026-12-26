// Edge Function "notas": redacta notas clínicas quirúrgicas (urgencias, ingreso,
// evolución y operatoria) a partir del texto e imágenes que dicta el residente y
// de las notas previas del paciente, que se acumulan en el expediente.
//
// Recibe { patient_id, kind, note_date?, text, images?: [{ media_type, data }] }
// con el JWT del usuario. Responde con SSE: {type:'status', text} | {type:'delta', text}
// | {type:'note', id} | {type:'done'} | {type:'error', message}.
//
// Privacidad: el paciente y sus notas se leen con el cliente del usuario (RLS).
// Nombre e ISH nunca se envían al modelo; si aparecen en el texto se sustituyen.
// Las referencias del pie de página salen solo de resultados reales de búsqueda.
//
// Secrets: ANTHROPIC_API_KEY (obligatorio), NOTES_MODEL y NOTES_DAILY_LIMIT (opcionales).

import Anthropic from 'npm:@anthropic-ai/sdk@^1.19.0'
import { createClient } from 'npm:@supabase/supabase-js@2'

const MODEL = Deno.env.get('NOTES_MODEL') ?? 'claude-sonnet-5-6'
const DAILY_LIMIT = Number(Deno.env.get('NOTES_DAILY_LIMIT') ?? '80')
const PRIOR_LIMIT = 30
const MAX_IMAGES = 6
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const KINDS = {
  urgencias: 'Nota de urgencias',
  ingreso: 'Nota de ingreso a hospitalización',
  evolucion: 'Nota de evolución',
  operatoria: 'Nota postoperatoria',
} as const
type Kind = keyof typeof KINDS

const SYSTEM = `Eres el asistente de documentación clínica de residentes de cirugía del Centro Médico ABC, Ciudad de México. Redactas notas médicas quirúrgicas formales, completas y listas para el expediente, con la estructura de la NOM 004 SSA3 2012 del expediente clínico, a partir de lo que el residente dicta, de las imágenes que adjunta (estudios de laboratorio, imagen, hojas de signos, notas manuscritas) y de las notas previas del mismo paciente.

Formatos:

Nota de urgencias: fecha y hora; signos vitales; motivo de la atención; padecimiento actual; antecedentes relevantes; exploración física dirigida; resultados de laboratorio y gabinete; diagnósticos o problemas clínicos; escalas pertinentes (Alvarado, AIR, Tokio, Ranson, BISAP, qSOFA, según el caso); tratamiento y plan; pronóstico; destino.

Nota de ingreso a hospitalización: tómala como referencia de las notas de urgencias previas del paciente y llévala a formato de ingreso: motivo de ingreso; resumen del interrogatorio (padecimiento actual, antecedentes heredofamiliares, personales patológicos y no patológicos, quirúrgicos, alergias, medicamentos); exploración física completa por aparatos; signos vitales; resultados de estudios; diagnósticos de ingreso; plan de estudio y tratamiento; indicaciones; pronóstico; servicio y médico tratante si se conocen. Actualiza lo que el residente agregue hoy.

Nota de evolución (formato SOAP): encabezado con día de estancia hospitalaria y, si hubo cirugía, día postoperatorio; subjetivo; objetivo (signos vitales, balance hídrico, gasto de drenajes, exploración); resultados de laboratorio e imagen del día con su tendencia frente a días previos; análisis con diagnósticos activos; plan e indicaciones. Agrega una sección final "Resumen acumulado de la estancia" con la cronología breve desde el ingreso: procedimientos, días de antibiótico con nombre, días de ayuno o inicio de vía oral, retiro de sondas y drenajes, complicaciones y tendencia de marcadores. Esta sección se actualiza con cada nota.

Nota postoperatoria: diagnóstico preoperatorio; operación planeada; operación realizada; diagnóstico postoperatorio; descripción de la técnica; hallazgos transoperatorios; conteo de gasas y compresas; incidentes y accidentes; sangrado cuantificado; estudios transoperatorios y piezas enviadas a patología; cirujano, ayudantes, instrumentista y anestesiólogo; tipo de anestesia; estado postquirúrgico inmediato; plan de manejo e indicaciones; pronóstico.

Reglas:
1. Español de México, lenguaje médico formal, conciso y sin relleno.
2. Nunca inventes datos clínicos: signos vitales, resultados, dosis, hallazgos ni fechas. Si un dato necesario no está en el dictado, las imágenes o las notas previas, escribe [pendiente]. Puedes arrastrar datos de notas previas solo si siguen vigentes y aclarar que son del día en que se registraron.
3. Usa las notas previas como memoria acumulada del paciente: mantén la continuidad de diagnósticos, días de estancia, días postoperatorios y tratamientos.
4. El paciente se identifica solo como "el paciente" o "la paciente". El sistema agrega nombre e identificador fuera de la nota; no los escribas ni los pidas.
5. Formato en markdown: título de la nota en negritas, secciones con encabezados cortos en negritas, listas numeradas cuando ayuden y tablas para laboratorios seriados. No uses guiones largos ni cortos como separadores.
6. Al terminar la nota, busca en la web una a tres guías internacionales o artículos de alto nivel que respalden la conducta terapéutica quirúrgica del caso (por ejemplo WSES, SAGES, ERAS Society, Tokyo Guidelines, IDSA, ACS, NICE, ESCP, revisiones Cochrane o artículos en PubMed). Después escribe una sección "**Sustento de la conducta**" con una o dos líneas por fuente que expliquen qué recomienda y cómo aplica a este paciente. No escribas URL ni enlaces: el sistema agrega al pie las referencias verificadas de tu búsqueda. Si no encuentras fuentes pertinentes, omite esa sección.
7. Eres un apoyo de documentación; el médico responsable revisa, corrige y firma la nota.`

type Json = Record<string, unknown>
const sse = (obj: Json) => new TextEncoder().encode(`data: ${JSON.stringify(obj)}\n\n`)
const json = (status: number, body: Json) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Sustituye nombre completo, partes del nombre e identificador por marcadores. */
function redact(text: string, fullName: string, ish: string | null) {
  let out = text
  const parts = fullName.split(/\s+/).filter((w) => w.length >= 4)
  for (const term of [fullName, ...parts].filter(Boolean)) {
    out = out.replace(new RegExp(`(?<![\\p{L}])${esc(term)}(?![\\p{L}])`, 'giu'), '[paciente]')
  }
  if (ish && ish.trim().length >= 3) out = out.replace(new RegExp(esc(ish.trim()), 'gi'), '[ISH]')
  return out
}

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000)

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido' })

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!apiKey) return json(503, { error: 'Las notas no están configuradas. Falta ANTHROPIC_API_KEY en los secrets de Supabase.' })

  const auth = req.headers.get('Authorization') ?? ''
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
  const { data: { user } } = await db.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
  if (!user) return json(401, { error: 'Sesión no válida' })

  let body: { patient_id?: string; kind?: string; note_date?: string; text?: string; images?: { media_type: string; data: string }[] }
  try { body = await req.json() } catch { return json(400, { error: 'Solicitud no válida' }) }
  const kind = body.kind as Kind
  if (!body.patient_id || !(kind in KINDS)) return json(400, { error: 'Falta paciente o tipo de nota' })
  const text = (body.text ?? '').trim()
  const images = (body.images ?? []).filter((i) => IMAGE_TYPES.includes(i.media_type) && typeof i.data === 'string').slice(0, MAX_IMAGES)
  if (text.length > 20000) return json(400, { error: 'El texto es demasiado largo' })
  const noteDate = /^\d{4}-\d{2}-\d{2}$/.test(body.note_date ?? '') ? body.note_date! : new Date().toISOString().slice(0, 10)

  // RLS decide el acceso al paciente.
  const { data: patient } = await db.from('patients').select('*').eq('id', body.patient_id).maybeSingle()
  if (!patient) return json(404, { error: 'Paciente no encontrado' })

  const since = new Date(Date.now() - 86400000).toISOString()
  const { count: used } = await db.from('clinical_notes').select('*', { count: 'exact', head: true })
    .eq('created_by', user.id).gte('created_at', since)
  if ((used ?? 0) >= DAILY_LIMIT) return json(429, { error: `Alcanzaste el límite de ${DAILY_LIMIT} notas en 24 horas` })

  const { data: prior } = await db.from('clinical_notes').select('kind,note_date,content,input')
    .eq('patient_id', patient.id).order('note_date', { ascending: false }).order('created_at', { ascending: false }).limit(PRIOR_LIMIT)
  const history = (prior ?? []).reverse()
  if (!text && !images.length && !(kind === 'ingreso' && history.some((n) => n.kind === 'urgencias'))) {
    return json(400, { error: 'Escribe o adjunta los datos de la nota' })
  }

  const clean = (s: string) => redact(s, patient.full_name, patient.ish)
  const stay = patient.admission_date ? daysBetween(patient.admission_date, noteDate) : null
  const context = [
    `Fecha de la nota: ${noteDate}. Tipo: ${KINDS[kind]}.`,
    `Paciente: ${patient.sex === 'F' ? 'femenino' : patient.sex === 'M' ? 'masculino' : 'sexo no registrado'}, ${patient.age != null ? patient.age + ' años' : 'edad no registrada'}.`,
    patient.bed ? `Cama: ${clean(patient.bed)}.` : '',
    patient.admission_date ? `Fecha de ingreso: ${patient.admission_date} (día ${stay! + 1} de estancia).` : 'Fecha de ingreso no registrada.',
    patient.diagnosis ? `Diagnóstico registrado: ${clean(patient.diagnosis)}.` : '',
    history.length
      ? `Notas previas del paciente, en orden cronológico (memoria acumulada):\n\n${history.map((n) =>
          `### ${KINDS[n.kind as Kind] ?? n.kind}, ${n.note_date}\n${clean(n.content || n.input)}`).join('\n\n')}`
      : 'Sin notas previas.',
  ].filter(Boolean).join('\n')

  const userContent: Anthropic.Beta.BetaContentBlockParam[] = [
    ...images.map((i) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: i.media_type as 'image/jpeg', data: i.data } })),
    {
      type: 'text',
      text: `${context}\n\nRedacta la ${KINDS[kind].toLowerCase()} con los datos de hoy${images.length ? ` y las ${images.length} imágenes adjuntas` : ''}.` +
        (kind === 'ingreso' ? ' Toma como referencia las notas de urgencias previas.' : '') +
        `\n\nDatos dictados por el residente:\n${text ? clean(text) : '(sin texto adicional)'}`,
    },
  ]

  const client = new Anthropic({ apiKey })
  const stream = new ReadableStream({
    async start(controller) {
      let answer = ''
      const sources = new Map<string, string>()
      try {
        const convo: Anthropic.Beta.BetaMessageParam[] = [{ role: 'user', content: userContent }]
        controller.enqueue(sse({ type: 'status', text: 'Redactando la nota' }))
        for (let round = 0; round < 5; round++) {
          const s = client.beta.messages.stream({
            model: MODEL,
            max_tokens: 16000,
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
            thinking: { type: 'adaptive' },
            output_config: { effort: 'high' },
            system: [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }],
            messages: convo,
            tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 4 }],
          })
          for await (const ev of s) {
            if (ev.type === 'content_block_start' && ev.content_block.type === 'server_tool_use') {
              controller.enqueue(sse({ type: 'status', text: 'Buscando guías y artículos' }))
            } else if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') {
              answer += ev.delta.text
              controller.enqueue(sse({ type: 'delta', text: ev.delta.text }))
            } else if (ev.type === 'content_block_delta' && ev.delta.type === 'citations_delta') {
              const c = ev.delta.citation as { url?: string; title?: string }
              if (c.url) sources.set(c.url, c.title ?? c.url)
            }
          }
          const final = await s.finalMessage()
          if (final.stop_reason === 'refusal') {
            const note = '\n\nNo pude redactar esta nota. Revisa el contenido e intenta de nuevo.'
            answer += note
            controller.enqueue(sse({ type: 'delta', text: note }))
            break
          }
          if (final.stop_reason !== 'pause_turn') break
          convo.push({ role: 'assistant', content: final.content as Anthropic.Beta.BetaContentBlockParam[] })
        }
        if (sources.size) {
          const list = '\n\n**Referencias**\n' + [...sources].slice(0, 6).map(([u, t], i) => `${i + 1}. [${t}](${u})`).join('\n')
          answer += list
          controller.enqueue(sse({ type: 'delta', text: list }))
        }
        if (answer.trim()) {
          const { data: note, error } = await db.from('clinical_notes').insert({
            patient_id: patient.id, kind, note_date: noteDate, input: text, images: images.length, content: answer,
          }).select('id').single()
          if (error) throw error
          controller.enqueue(sse({ type: 'note', id: note.id }))
        }
        controller.enqueue(sse({ type: 'done' }))
      } catch (err) {
        console.error(err)
        let msg = 'No se pudo redactar la nota. Intenta de nuevo.'
        if (err instanceof Anthropic.RateLimitError) msg = 'El servicio está saturado. Intenta en un minuto.'
        else if (err instanceof Anthropic.AuthenticationError) msg = 'La clave de Anthropic no es válida.'
        else if (err instanceof Anthropic.BadRequestError) msg = 'Alguna imagen no se pudo leer. Prueba con otra foto.'
        controller.enqueue(sse({ type: 'error', message: msg }))
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: { ...cors, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' },
  })
})
