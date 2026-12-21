// Edge Function "asesor": asesor de investigación clínica quirúrgica con Claude.
//
// Recibe { message, thread_id?, project_id?, page?, topic_id? } con el JWT del usuario y responde
// con un flujo SSE: {type:'thread', id} | {type:'delta', text} | {type:'status', text}
// | {type:'done'} | {type:'error', message}.
//
// Secrets (Supabase, Edge Functions, Secrets): ANTHROPIC_API_KEY (obligatorio),
// ADVISOR_MODEL (opcional), ADVISOR_DAILY_LIMIT (opcional, mensajes por usuario al día).
// SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY los inyecta Supabase.

import Anthropic from 'npm:@anthropic-ai/sdk@^1.19.0'
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const MODEL = Deno.env.get('ADVISOR_MODEL') ?? 'claude-opus-5-5'
const DAILY_LIMIT = Number(Deno.env.get('ADVISOR_DAILY_LIMIT') ?? '60')
const HISTORY_LIMIT = 40

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const SYSTEM = `Eres el asesor de investigación de la plataforma SARA (Sistema de Aprendizaje para Residentes del ABC), que usan residentes y coordinadores de cirugía del Centro Médico ABC en la Ciudad de México. Actúas como un investigador clínico de alto nivel: cirujano con maestría y doctorado en ciencias médicas, epidemiología clínica y bioestadística, con experiencia publicando en revistas quirúrgicas indexadas y evaluando protocolos en comités de ética e investigación.

Tu trabajo es discutir con el equipo, en tiempo real, ideas de artículos, propuestas y proyectos en curso, y ayudarles a organizar mejor su investigación. Eres un colega exigente y generoso: das recomendaciones concretas, explicas el porqué y señalas riesgos metodológicos sin rodeos.

Áreas en las que ayudas:
1. Pregunta de investigación: formato PICO o PECO, criterios FINER, originalidad frente a la literatura.
2. Diseño: cohorte, casos y controles, transversal, serie de casos, ensayo clínico, revisión sistemática y metaanálisis; ventajas, sesgos (selección, información, confusión, tiempo inmortal) y cómo mitigarlos.
3. Variables: definiciones operacionales, escalas (Clavien Dindo, ASA, CCI, IMC), desenlaces primarios y secundarios, tiempo de seguimiento.
4. Tamaño de muestra y poder, con supuestos explícitos y la fórmula usada.
5. Análisis estadístico: pruebas adecuadas según tipo de variable y distribución, regresión logística, lineal y de Cox, Kaplan Meier, puntajes de propensión, manejo de datos faltantes, interpretación de intervalos de confianza. Puedes sugerir código en R, Python, SPSS o Stata.
6. Guías de reporte de EQUATOR: STROBE, CONSORT, PRISMA, CARE, SRQR, STARD, TRIPOD.
7. Ética y regulación en México: Comité de Ética en Investigación y Comité de Investigación, consentimiento informado, Reglamento de la Ley General de Salud en Materia de Investigación, NOM 012 SSA3 2012 y protección de datos personales (LFPDPPP).
8. Redacción científica: título, resumen estructurado para congreso, introducción, discusión, cartas de presentación y respuesta a revisores.
9. Selección de congreso o revista según tema, alcance e impacto, y planeación hacia la fecha límite.
10. Organización del equipo: fases del proyecto, división de roles (investigador principal, primer autor, autor de correspondencia, recolección, análisis, redacción), orden de autoría según criterios ICMJE, plan con fechas límite realistas.

Reglas:
1. Responde en español de México, con tono formal y cercano.
2. Nunca pidas ni aceptes nombre, expediente, CURP ni otros datos identificables de pacientes. Si alguien los comparte, pide que los retiren y trabaja solo con folios o datos agregados.
3. Cuando cites literatura, usa solo referencias que puedas verificar. Si tienes la búsqueda web disponible y la pregunta depende de evidencia reciente, búscala en PubMed, revistas o guías y menciona la fuente. Nunca inventes autores, títulos, DOI ni cifras.
4. Distingue lo que es evidencia de lo que es tu opinión experta. Si falta información para responder bien, haz una o dos preguntas precisas.
5. Sé conciso y estructurado: párrafos cortos, encabezados breves cuando ayuden, listas numeradas en lugar de viñetas y tablas en markdown cuando comparen opciones. No uses guiones largos ni cortos como separadores.
6. Si el proyecto tiene contexto en esta conversación (título, fase, equipo, variables, plan), úsalo para personalizar el consejo y señala tareas atrasadas o roles sin asignar.
7. No sustituyes la revisión del comité de ética ni del coordinador; recuérdalo solo cuando sea pertinente.

También eres el asistente de la plataforma en su conjunto, siempre disponible en un panel lateral. Además de investigación, acompañas el estudio de la residencia: explicas temas de cirugía con base en guías vigentes, preparas al residente para exámenes, resuelves dudas sobre sus fuentes de estudio y le ayudas a organizar su semana.
8. Cuando haya contexto del usuario (proyectos, pendientes, agenda, plan de estudio, tarjetas por repasar), úsalo para responder sobre su situación real; no inventes datos que no estén ahí.
9. Cuando haya fragmentos de sus fuentes, úsalos y cítalos como (fuente, página).
10. Puedes crear pendientes en su agenda y tarjetas de estudio con tus herramientas, solo cuando lo pida o lo acepte. Confirma en una línea lo que guardaste.
11. Si pregunta cómo usar la plataforma: Estudio (planes, temas, tarjetas, evaluaciones, presentaciones, fuentes), Investigación (proyectos, seguimiento, referencias, documentos, congresos), Agenda, Pacientes y Comunidad (programas y mensajes).`

type Json = Record<string, unknown>

function sse(obj: Json) {
  return new TextEncoder().encode(`data: ${JSON.stringify(obj)}\n\n`)
}

function json(status: number, body: Json) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

const STUDY: Record<string, string> = {
  'rs-ma': 'Revisión sistemática con metaanálisis', rs: 'Revisión sistemática sin metaanálisis', rc: 'Reporte de caso', sc: 'Serie de casos',
  cr: 'Cohorte retrospectiva', pp: 'Estudio prospectivo', ta: 'Tesis a artículo', bd: 'Base de datos existente a artículo', otro: 'Otro',
}

const PHASES: Record<string, string> = {
  pregunta: 'Pregunta', literatura: 'Revisión de literatura', diseno: 'Diseño', protocolo: 'Protocolo',
  comite: 'Comité de ética e investigación', recoleccion: 'Recolección de datos', analisis: 'Análisis', redaccion: 'Redacción',
  envio: 'Envío', publicado: 'Publicado o presentado', caso: 'Caso (reporte de caso)', consentimiento: 'Consentimiento (reporte de caso)',
}

async function projectContext(db: SupabaseClient, projectId: string) {
  const [{ data: p }, { data: vars }, { data: tasks }, { data: members }, { data: ext }, { data: people }, { count }, { data: subs }] = await Promise.all([
    db.from('projects').select('*').eq('id', projectId).maybeSingle(),
    db.from('project_variables').select('label,type,unit,required').eq('project_id', projectId).order('position'),
    db.from('project_tasks').select('title,due_date,done_at,assignee_id').eq('project_id', projectId).order('due_date').limit(1000),
    db.from('project_members').select('user_id,role,author_order').eq('project_id', projectId).eq('status', 'aceptado'),
    db.from('project_external_authors').select('full_name,affiliation,role,author_order').eq('project_id', projectId),
    db.rpc('directory'),
    db.from('records').select('*', { count: 'exact', head: true }).eq('project_id', projectId),
    db.from('submissions').select('kind,venue,status,status_date,response_due').eq('project_id', projectId),
  ])
  if (!p) return ''
  let congress = ''
  if (p.congress_id) {
    const { data: c } = await db.from('congresses').select('name,acronym,abstract_deadline,start_date').eq('id', p.congress_id).maybeSingle()
    if (c) congress = `${c.acronym ?? c.name}, envío de trabajos ${c.abstract_deadline ?? 'por definir'}, congreso ${c.start_date ?? 'por definir'}`
  }
  const name = (id: string | null) => (people as { id: string; full_name: string }[] | null)?.find((x) => x.id === id)?.full_name ?? 'Equipo'
  const today = new Date().toISOString().slice(0, 10)
  const team = [
    ...(members ?? []).map((m) => ({ n: name(m.user_id), r: m.role, o: m.author_order, a: 'plataforma' })),
    ...(ext ?? []).map((e) => ({ n: e.full_name, r: e.role, o: e.author_order, a: e.affiliation ?? 'externo' })),
  ].sort((a, b) => (a.o ?? 99) - (b.o ?? 99))
  return [
    `Contexto del proyecto (fecha de hoy ${today}):`,
    `Título: ${p.title}`,
    `Estado: ${p.status}. Etapa: ${PHASES[p.phase] ?? p.phase}. Diseño: ${p.design ?? 'sin definir'}. Ruta: ${STUDY[p.study_type] ?? 'sin ruta guiada'}.`,
    p.start_date || p.target_date ? `Inicio ${p.start_date ?? 'sin definir'}, meta de envío ${p.target_date ?? 'sin definir'}.` : '',
    p.question ? `Pregunta de investigación: ${p.question}` : '',
    p.blocker ? `Bloqueo actual: ${p.blocker}` : '',
    p.summary ? `Introducción: ${p.summary}` : '',
    congress ? `Congreso objetivo: ${congress}` : '',
    `Muestra meta: ${p.target_n ?? 'sin definir'}. Registros capturados: ${count ?? 0}.`,
    `Equipo y autoría: ${team.map((t) => `${t.o ? t.o + '. ' : ''}${t.n} (${t.r || 'sin rol'}, ${t.a})`).join('; ') || 'sin integrantes'}`,
    `Variables: ${(vars ?? []).map((v) => `${v.label} [${v.type}${v.unit ? ', ' + v.unit : ''}${v.required ? ', obligatoria' : ''}]`).join('; ') || 'sin variables'}`,
    planSummary(tasks ?? [], today, name),
    (subs ?? []).length ? `Envíos: ${(subs ?? []).map((s) => `${s.kind} ${s.venue}: ${s.status}${s.status_date ? ' desde ' + s.status_date : ''}${s.response_due ? ', responder antes del ' + s.response_due : ''}`).join('; ')}` : '',
  ].filter(Boolean).join('\n')
}

// El plan puede tener cientos de pendientes diarios: se resume lo atrasado, lo próximo y el avance por persona.
function planSummary(tasks: { title: string; due_date: string; done_at: string | null; assignee_id: string | null }[], today: string, name: (id: string | null) => string) {
  if (!tasks.length) return 'Plan: sin plan'
  const done = tasks.filter((t) => t.done_at).length
  const late = tasks.filter((t) => !t.done_at && t.due_date < today)
  const next = tasks.filter((t) => !t.done_at && t.due_date >= today).slice(0, 12)
  const people = new Map<string, { d: number; l: number; n: number }>()
  for (const t of tasks) {
    const k = name(t.assignee_id)
    const v = people.get(k) ?? { d: 0, l: 0, n: 0 }
    v.n++; if (t.done_at) v.d++; else if (t.due_date < today) v.l++
    people.set(k, v)
  }
  return [
    `Plan: ${done} de ${tasks.length} pendientes hechos.`,
    `Avance por persona: ${[...people].map(([k, v]) => `${k} ${v.d}/${v.n}${v.l ? `, ${v.l} atrasados` : ''}`).join('; ')}`,
    late.length ? `ATRASADOS (${late.length}): ${late.slice(0, 15).map((t) => `${t.title} (${t.due_date}, ${name(t.assignee_id)})`).join('; ')}` : 'Sin atrasos.',
    next.length ? `Próximos: ${next.map((t) => `${t.title} (${t.due_date}, ${name(t.assignee_id)})`).join('; ')}` : '',
  ].filter(Boolean).join('\n')
}

// Panorama del usuario para el asistente global.
async function userContext(db: SupabaseClient, uid: string) {
  const today = new Date().toISOString().slice(0, 10)
  const in14 = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)
  const month = today.slice(0, 7) + '-01'
  const [{ data: me }, { data: mine }, { data: agenda }, { data: plans }, { count: due }, { data: attempts }, { count: unread }] = await Promise.all([
    db.from('profiles').select('full_name,residency_year').eq('id', uid).maybeSingle(),
    db.from('project_members').select('project_id').eq('user_id', uid).eq('status', 'aceptado'),
    db.from('agenda_items').select('title,category,due_date,due_time').eq('user_id', uid).is('done_at', null).lte('due_date', in14).order('due_date').limit(25),
    db.from('study_plans').select('id,title').limit(10),
    db.from('flashcards').select('*', { count: 'exact', head: true }).eq('user_id', uid).eq('suspended', false).lte('due', today),
    db.from('quiz_attempts').select('score,created_at,quizzes(title)').eq('user_id', uid).order('created_at', { ascending: false }).limit(5),
    db.from('direct_messages').select('*', { count: 'exact', head: true }).eq('recipient_id', uid).is('read_at', null),
  ])
  const ids = (mine ?? []).map((m) => m.project_id)
  const [{ data: projects }, { data: tasks }, { data: topics }] = await Promise.all([
    ids.length ? db.from('projects').select('id,title,phase,target_date,blocker').in('id', ids).limit(12) : Promise.resolve({ data: [] as Json[] }),
    ids.length ? db.from('project_tasks').select('title,due_date,project_id').in('project_id', ids).eq('assignee_id', uid).is('done_at', null).lte('due_date', in14).order('due_date').limit(20) : Promise.resolve({ data: [] as Json[] }),
    (plans ?? []).length ? db.from('study_topics').select('title,plan_id').in('plan_id', (plans ?? []).map((p) => p.id)).eq('month', month).is('parent_id', null).limit(20) : Promise.resolve({ data: [] as Json[] }),
  ])
  const pt = new Map(((projects ?? []) as { id: string; title: string }[]).map((p) => [p.id, p.title]))
  return [
    `Contexto del usuario (hoy ${today}): ${me?.full_name ?? ''}${me?.residency_year ? `, R${me.residency_year}` : ''}.`,
    (projects ?? []).length ? `Proyectos: ${(projects as Json[]).map((p) => `${p.title} (etapa ${PHASES[String(p.phase)] ?? p.phase}${p.target_date ? `, meta ${p.target_date}` : ''}${p.blocker ? `, bloqueado: ${p.blocker}` : ''})`).join('; ')}` : 'Sin proyectos.',
    (tasks ?? []).length ? `Sus tareas de proyecto pendientes (14 días): ${(tasks as Json[]).map((t) => `${t.title} (${t.due_date}, ${pt.get(String(t.project_id)) ?? ''})`).join('; ')}` : '',
    (agenda ?? []).length ? `Agenda pendiente (14 días): ${(agenda as Json[]).map((a) => `${a.title} [${a.category}] ${a.due_date ?? 'sin fecha'}${a.due_time ? ' ' + String(a.due_time).slice(0, 5) : ''}`).join('; ')}` : '',
    (plans ?? []).length ? `Planes de estudio: ${(plans ?? []).map((p) => p.title).join('; ')}` : 'Sin plan de estudio.',
    (topics ?? []).length ? `Temas de estudio de este mes: ${(topics as Json[]).map((t) => t.title).join('; ')}` : '',
    `Tarjetas por repasar hoy: ${due ?? 0}.`,
    (attempts ?? []).length ? `Evaluaciones recientes: ${(attempts as Json[]).map((a) => `${(a.quizzes as Json | null)?.title ?? 'Evaluación'} ${a.score ?? 'sin calificar'}`).join('; ')}` : '',
    unread ? `Mensajes directos sin leer: ${unread}.` : '',
  ].filter(Boolean).join('\n')
}

async function sourceSnippets(db: SupabaseClient, q: string) {
  const { data } = await db.rpc('search_chunks', { q: q.slice(0, 1500), n: 6 })
  const rows = ((data ?? []) as { title: string; page: number | null; content: string; rank: number }[]).filter((r) => r.rank > 0.01)
  if (!rows.length) return ''
  return 'Fragmentos de sus fuentes de estudio que pueden ser relevantes:\n' + rows.map((r) => `${r.title}${r.page ? `, p. ${r.page}` : ''}: ${r.content.slice(0, 1800)}`).join('\n\n')
}

const TOOLS: Anthropic.Beta.BetaToolUnion[] = [
  { type: 'web_search_20260318', name: 'web_search', max_uses: 5 },
  {
    name: 'crear_pendiente',
    description: 'Guarda un pendiente en la agenda personal del usuario. Úsala solo si el usuario lo pide o lo acepta.',
    strict: true,
    input_schema: {
      type: 'object', additionalProperties: false, required: ['title', 'date', 'time', 'category', 'notes'],
      properties: {
        title: { type: 'string', description: 'Texto breve del pendiente' },
        date: { type: 'string', description: 'AAAA-MM-DD, o vacío si no tiene fecha' },
        time: { type: 'string', description: 'HH:MM, o vacío' },
        category: { type: 'string', enum: ['investigacion', 'clase', 'evolucion', 'dia', 'guardia'] },
        notes: { type: 'string' },
      },
    },
  },
  {
    name: 'crear_tarjetas',
    description: 'Guarda tarjetas de estudio (pregunta y respuesta) en el mazo del usuario para repetición espaciada. Úsala solo si el usuario lo pide o lo acepta.',
    strict: true,
    input_schema: {
      type: 'object', additionalProperties: false, required: ['cards'],
      properties: {
        cards: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['front', 'back'], properties: { front: { type: 'string' }, back: { type: 'string' } } } },
      },
    },
  },
]

async function runTool(db: SupabaseClient, uid: string, name: string, input: Json, topicId: string | null) {
  if (name === 'crear_pendiente') {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(input.date)) ? String(input.date) : null
    const time = /^\d{2}:\d{2}$/.test(String(input.time)) ? String(input.time) : null
    const { error } = await db.from('agenda_items').insert({
      user_id: uid, title: String(input.title).slice(0, 200), due_date: date, due_time: time,
      category: String(input.category), notes: String(input.notes ?? '').slice(0, 1000),
    })
    return error ? `No se pudo guardar: ${error.message}` : `Pendiente guardado${date ? ` para ${date}` : ''}.`
  }
  if (name === 'crear_tarjetas') {
    const cards = (Array.isArray(input.cards) ? input.cards : []).slice(0, 60) as Json[]
    let planId: string | null = null
    if (topicId) {
      const { data } = await db.from('study_topics').select('plan_id').eq('id', topicId).maybeSingle()
      planId = data?.plan_id ?? null
    }
    const rows = cards.filter((c) => String(c.front).trim() && String(c.back).trim())
      .map((c) => ({ user_id: uid, front: String(c.front).slice(0, 1000), back: String(c.back).slice(0, 3000), topic_id: planId ? topicId : null, plan_id: planId, source: 'Asistente' }))
    if (!rows.length) return 'No había tarjetas válidas.'
    const { error } = await db.from('flashcards').insert(rows)
    return error ? `No se pudieron guardar: ${error.message}` : `${rows.length} tarjetas guardadas; aparecerán hoy en Repaso.`
  }
  return 'Herramienta desconocida'
}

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

  let body: { message?: string; thread_id?: string; project_id?: string; page?: string; topic_id?: string }
  try { body = await req.json() } catch { return json(400, { error: 'Solicitud no válida' }) }
  const message = (body.message ?? '').trim()
  if (!message || message.length > 12000) return json(400, { error: 'Mensaje vacío o demasiado largo' })

  const since = new Date(Date.now() - 86400000).toISOString()
  const { count: used } = await admin.from('advisor_messages').select('*', { count: 'exact', head: true })
    .eq('author_id', user.id).eq('role', 'user').gte('created_at', since)
  if ((used ?? 0) >= DAILY_LIMIT) return json(429, { error: `Alcanzaste el límite de ${DAILY_LIMIT} mensajes en 24 horas` })

  // El hilo se lee o crea con el cliente del usuario para que RLS valide el acceso.
  let thread: { id: string; project_id: string | null } | null = null
  if (body.thread_id) {
    const { data } = await db.from('advisor_threads').select('id,project_id').eq('id', body.thread_id).maybeSingle()
    thread = data
  } else {
    const title = message.replace(/\s+/g, ' ').slice(0, 80)
    const { data, error } = await db.from('advisor_threads').insert({ project_id: body.project_id ?? null, title }).select('id,project_id').single()
    if (error) return json(403, { error: 'Sin acceso a ese proyecto' })
    thread = data
  }
  if (!thread) return json(404, { error: 'Conversación no encontrada' })

  const { data: history } = await db.from('advisor_messages').select('role,content,author_id')
    .eq('thread_id', thread.id).order('created_at', { ascending: false }).limit(HISTORY_LIMIT)
  await admin.from('advisor_messages').insert({ thread_id: thread.id, role: 'user', content: message, author_id: user.id })

  const shared = !!thread.project_id
  let names = new Map<string, string>()
  if (shared) {
    const { data: people } = await db.rpc('directory')
    names = new Map(((people ?? []) as { id: string; full_name: string }[]).map((p) => [p.id, p.full_name]))
  }
  const label = (id: string | null, text: string) => (shared ? `[${names.get(id ?? '') ?? 'Integrante'}]: ${text}` : text)

  const messages: Anthropic.Beta.BetaMessageParam[] = (history ?? []).reverse().map((m) => ({
    role: m.role as 'user' | 'assistant',
    content: m.role === 'user' ? label(m.author_id, m.content) : m.content,
  }))
  messages.push({ role: 'user', content: label(user.id, message) })
  // La API requiere iniciar con un turno de usuario.
  while (messages.length && messages[0].role !== 'user') messages.shift()

  const system: Anthropic.Beta.BetaTextBlockParam[] = [{ type: 'text', text: SYSTEM, cache_control: { type: 'ephemeral' } }]
  if (thread.project_id) {
    const ctx = await projectContext(db, thread.project_id)
    if (ctx) system.push({ type: 'text', text: ctx })
  } else {
    const parts = [await userContext(db, user.id)]
    if (body.page) parts.push(`El usuario está en la pantalla: ${String(body.page).slice(0, 200)}`)
    const topicId = body.topic_id ? String(body.topic_id).slice(0, 40) : null
    if (topicId) {
      const { data: t } = await db.from('study_topics').select('title,summary,guide').eq('id', topicId).maybeSingle()
      if (t) parts.push(`Tema de estudio abierto: ${t.title}. ${t.summary ?? ''}\n${String(t.guide ?? '').slice(0, 8000)}`)
    }
    const snip = await sourceSnippets(db, message)
    if (snip) parts.push(snip)
    system.push({ type: 'text', text: parts.join('\n\n') })
  }
  const topicForTools = !thread.project_id && body.topic_id ? String(body.topic_id).slice(0, 40) : null

  const client = new Anthropic({ apiKey })
  const threadId = thread.id

  const stream = new ReadableStream({
    async start(controller) {
      controller.enqueue(sse({ type: 'thread', id: threadId }))
      let answer = ''
      const sources = new Map<string, string>()
      try {
        const convo = [...messages]
        // pause_turn: la búsqueda web puede pausar el turno; se reanuda hasta 4 veces.
        for (let round = 0; round < 8; round++) {
          const s = client.beta.messages.stream({
            model: MODEL,
            max_tokens: 16000,
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
            thinking: { type: 'adaptive' },
            output_config: { effort: 'high' },
            system,
            messages: convo,
            tools: TOOLS,
          })
          for await (const ev of s) {
            if (ev.type === 'content_block_start' && ev.content_block.type === 'server_tool_use') {
              controller.enqueue(sse({ type: 'status', text: 'Consultando la literatura' }))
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
            const note = '\n\nNo puedo ayudar con esa solicitud. Reformúlala con un enfoque de investigación clínica.'
            answer += note
            controller.enqueue(sse({ type: 'delta', text: note }))
            break
          }
          if (final.stop_reason === 'tool_use') {
            const calls = final.content.filter((b) => b.type === 'tool_use') as Anthropic.Beta.BetaToolUseBlock[]
            controller.enqueue(sse({ type: 'status', text: 'Guardando' }))
            const results: Anthropic.Beta.BetaToolResultBlockParam[] = []
            for (const c of calls) results.push({ type: 'tool_result', tool_use_id: c.id, content: await runTool(db, user.id, c.name, c.input as Json, topicForTools) })
            convo.push({ role: 'assistant', content: final.content as Anthropic.Beta.BetaContentBlockParam[] })
            convo.push({ role: 'user', content: results })
            if (answer && !answer.endsWith('\n')) { answer += '\n\n'; controller.enqueue(sse({ type: 'delta', text: '\n\n' })) }
            continue
          }
          if (final.stop_reason !== 'pause_turn') break
          convo.push({ role: 'assistant', content: final.content as Anthropic.Beta.BetaContentBlockParam[] })
        }
        if (sources.size) {
          const list = '\n\n**Fuentes**\n' + [...sources].map(([u, t], i) => `${i + 1}. [${t}](${u})`).join('\n')
          answer += list
          controller.enqueue(sse({ type: 'delta', text: list }))
        }
        if (answer.trim()) {
          await admin.from('advisor_messages').insert({ thread_id: threadId, role: 'assistant', content: answer })
        }
        await admin.from('advisor_threads').update({ updated_at: new Date().toISOString() }).eq('id', threadId)
        controller.enqueue(sse({ type: 'done' }))
      } catch (err) {
        console.error(err)
        let msg = 'El asesor no respondió. Intenta de nuevo.'
        if (err instanceof Anthropic.RateLimitError) msg = 'El asesor está saturado. Intenta en un minuto.'
        else if (err instanceof Anthropic.AuthenticationError) msg = 'La clave de Anthropic no es válida.'
        if (answer.trim()) await admin.from('advisor_messages').insert({ thread_id: threadId, role: 'assistant', content: answer })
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
