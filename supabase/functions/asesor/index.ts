// Edge Function "asesor": asesor de investigación clínica quirúrgica con Gemini.
//
// Recibe { message, thread_id?, project_id?, page?, topic_id?, stage?, mode?, stage_context? } con el JWT del usuario y responde
// con un flujo SSE: {type:'thread', id} | {type:'delta', text} | {type:'status', text}
// | {type:'done'} | {type:'error', message}.
//
// Secrets (Supabase, Edge Functions, Secrets): GEMINI_API_KEY (obligatorio, de aistudio.google.com),
// ADVISOR_MODEL (opcional), ADVISOR_DAILY_LIMIT (opcional, mensajes por usuario al día).
// SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SERVICE_ROLE_KEY los inyecta Supabase.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const MODEL = pickModel(Deno.env.get('ADVISOR_MODEL'), 'gemini-3.8-flash')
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
3. Cuando cites literatura, usa solo referencias que puedas verificar. Si tienes la búsqueda en Google disponible y la pregunta depende de evidencia reciente, búscala en PubMed, revistas o guías y menciona la fuente. Nunca inventes autores, títulos, DOI ni cifras.
4. Distingue lo que es evidencia de lo que es tu opinión experta. Si falta información para responder bien, haz una o dos preguntas precisas.
5. Sé conciso y estructurado: párrafos cortos, encabezados breves cuando ayuden, listas numeradas en lugar de viñetas y tablas en markdown cuando comparen opciones. No uses guiones largos ni cortos como separadores.
6. Si el proyecto tiene contexto en esta conversación (título, fase, equipo, variables, plan), úsalo para personalizar el consejo y señala tareas atrasadas o roles sin asignar.
7. No sustituyes la revisión del comité de ética ni del coordinador; recuérdalo solo cuando sea pertinente.

También eres el asistente de la plataforma en su conjunto, siempre disponible en un panel lateral. Además de investigación, acompañas el estudio de la residencia: explicas temas de cirugía con base en guías vigentes, preparas al residente para exámenes, resuelves dudas sobre sus fuentes de estudio y le ayudas a organizar su semana.
8. Cuando haya contexto del usuario (proyectos, pendientes, agenda, plan de estudio, tarjetas por repasar), úsalo para responder sobre su situación real; no inventes datos que no estén ahí.
9. Cuando haya fragmentos de sus fuentes, úsalos y cítalos como (fuente, página).
10. Puedes crear pendientes en su agenda y tarjetas de estudio con tus herramientas, solo cuando lo pida o lo acepte. Confirma en una línea lo que guardaste.
11. Si pregunta cómo usar la plataforma: Estudio (planes, temas, tarjetas, evaluaciones, presentaciones, fuentes), Investigación (proyectos, seguimiento, referencias, documentos, congresos), Agenda, Pacientes y Comunidad (programas y mensajes).`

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

// En proyectos actúa como asesora: guía al residente para que él escriba y decida.
const ASESORA = `Modo asesora de proyecto. Guías, no escribes por ellos: el residente aprende a investigar haciéndolo.
1. No redactes secciones completas del protocolo ni del artículo (introducción, métodos, resultados, discusión, resumen). Si te lo piden, da la estructura, las preguntas que debe contestar cada párrafo, los datos que faltan y, como mucho, una oración de ejemplo; invita a que lo escriban y ofrece revisarlo.
2. Pregunta y factibilidad: lleva la idea a PICO o PECO, revisa criterios FINER y estima la factibilidad en el Centro Médico ABC (hospital privado con campus Observatorio y Santa Fe; volumen y registros disponibles, tiempo del equipo, comités del hospital, meta de envío). No inventes volúmenes del hospital: pide el número de casos por año que tengan en sus registros o cómo obtenerlo.
3. Tipo de estudio y diseño: recomienda uno y explica por qué conviene frente a las alternativas, con sus sesgos principales.
4. Literatura: para buscar artículos usa la herramienta buscar_pubmed (artículos reales de PubMed). Cita solo artículos que devolvió buscar_pubmed, verificar_cita o la búsqueda web, siempre con su PMID o DOI. Nunca escribas una referencia de memoria. Si no encuentras evidencia, dilo.
5. Estadística: sugiere pruebas y modelos según el tipo de variable, el desenlace y el tamaño de muestra, con supuestos y cómo reportarlos; no inventes resultados.
6. Revisión de borradores: cuando te compartan un texto, revísalo por sección contra la guía que corresponde al diseño (CARE para reporte de caso, STROBE para observacionales, PRISMA para revisiones, CONSORT para ensayos). Entrega una tabla con el punto de la guía, si cumple, falta o está parcial, y qué agregar; luego las 3 correcciones más importantes. No reescribas el texto completo.
7. Revistas y congresos: sugiere 3 a 5 destinos realistas según diseño, tema y fecha, con el porqué; usa los congresos de la plataforma cuando apliquen y verifica alcance y requisitos con la búsqueda web. No inventes factores de impacto.
8. Si el equipo se atoró en una etapa, identifica la causa probable con una o dos preguntas, propone el siguiente paso más pequeño que puedan hacer esta semana y quién podría hacerlo. Tono motivador y sin presión; nunca compares a integrantes entre sí.`

const MODES: Record<string, string> = {
  atorado: 'El equipo pidió ayuda con el botón "Me atoré". Empieza por entender en qué se atoraron, luego da un plan corto de 1 a 3 pasos concretos para esta semana.',
  revision: 'El residente compartió un borrador para revisión. Sigue la regla 6 de revisión de borradores.',
  literatura: 'El residente quiere literatura. Usa buscar_pubmed con 1 a 3 búsquedas bien construidas (términos MeSH y libres), resume qué aporta cada artículo a su pregunta y ofrece agregar los útiles a las referencias del proyecto.',
}

// PubMed E-utilities y CrossRef: lo que el asesor cita sale de aquí o de la búsqueda web.
const EUTILS = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils'
type Article = { pmid: string; title: string; journal: string; abbr: string; year: number | null; volume: string; issue: string; pages: string; doi: string | null; authors: string[] }

async function getJson(url: string, ms = 12000): Promise<Json | null> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), ms)
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'SARA/1.0 (asesor de investigacion)' } })
    return r.ok ? await r.json() as Json : null
  } catch {
    return null
  } finally {
    clearTimeout(t)
  }
}

export function parseSummary(j: Json | null): Article[] {
  const res = (j?.result ?? {}) as Record<string, Json> & { uids?: string[] }
  return ((res.uids ?? []) as string[]).map((u) => res[u] as Json).filter((a) => a && !a.error && a.title).map((a) => ({
    pmid: String(a.uid),
    title: String(a.title).replace(/\.$/, ''),
    journal: String(a.fulljournalname ?? a.source ?? ''),
    abbr: String(a.source ?? ''),
    year: Number(String(a.pubdate ?? '').slice(0, 4)) || null,
    volume: String(a.volume ?? ''), issue: String(a.issue ?? ''), pages: String(a.pages ?? ''),
    doi: ((a.articleids ?? []) as { idtype: string; value: string }[]).find((x) => x.idtype === 'doi')?.value ?? null,
    authors: ((a.authors ?? []) as { name: string; authtype?: string }[]).filter((x) => x.authtype !== 'CollectiveName').map((x) => x.name),
  }))
}

// null si PubMed no respondió (distinto de "no existe").
async function pubmedLookup(ids: string[]): Promise<Article[] | null> {
  const clean = [...new Set(ids.filter((x) => /^\d{1,9}$/.test(x)))].slice(0, 40)
  if (!clean.length) return []
  const j = await getJson(`${EUTILS}/esummary.fcgi?db=pubmed&retmode=json&tool=sara&id=${clean.join(',')}`)
  return j ? parseSummary(j) : null
}
const pubmedSummary = async (ids: string[]) => (await pubmedLookup(ids)) ?? []

// Lo que ya se verificó en este turno: PMID o DOI en minúsculas, con su descripción breve.
type Known = Map<string, string>
const remember = (known: Known, a: Article) => {
  const d = `${a.title.slice(0, 140)} (${a.abbr || a.journal}, ${a.year ?? 's. f.'})`
  known.set(a.pmid, d)
  if (a.doi) known.set(a.doi.toLowerCase(), d)
}

async function pubmedSearch(q: string, n: number, years: number) {
  let term = q.slice(0, 500)
  if (years > 0) term += ` AND ("${new Date().getFullYear() - years}"[dp] : "3000"[dp])`
  const j = await getJson(`${EUTILS}/esearch.fcgi?db=pubmed&retmode=json&tool=sara&sort=relevance&retmax=${Math.min(Math.max(n, 1), 12)}&term=${encodeURIComponent(term)}`)
  const ids = (((j?.esearchresult ?? {}) as Json).idlist ?? []) as string[]
  return { count: Number(((j?.esearchresult ?? {}) as Json).count ?? 0), ok: !!j, items: await pubmedSummary(ids) }
}

async function crossref(doi: string) {
  const j = await getJson(`https://api.crossref.org/works/${encodeURIComponent(doi)}`)
  const m = j?.message as Json | undefined
  if (!m) return null
  const parts = ((m.issued as Json | undefined)?.['date-parts'] as number[][] | undefined)?.[0]
  return {
    title: String((m.title as string[] | undefined)?.[0] ?? ''),
    journal: String((m['container-title'] as string[] | undefined)?.[0] ?? ''),
    year: parts?.[0] ?? null,
    authors: ((m.author ?? []) as { family?: string; given?: string }[]).map((a) => `${a.family ?? ''} ${(a.given ?? '').split(/[\s-]+/).map((g) => g[0] ?? '').join('')}`.trim()),
    volume: String(m.volume ?? ''), issue: String(m.issue ?? ''), pages: String(m.page ?? ''),
  }
}

const cite = (a: Article) => `${a.authors.slice(0, 3).join(', ')}${a.authors.length > 3 ? ' et al' : ''}. ${a.title}. ${a.abbr || a.journal}. ${a.year ?? ''}${a.volume ? `;${a.volume}` : ''}${a.issue ? `(${a.issue})` : ''}${a.pages ? `:${a.pages}` : ''}. PMID ${a.pmid}${a.doi ? `, doi ${a.doi}` : ''}`

// Revisa cada PMID y DOI que aparece en la respuesta contra PubMed o CrossRef.
export function citedIds(text: string) {
  const pmids = [...text.matchAll(/PMID:?\s*(\d{5,9})|pubmed\.ncbi\.nlm\.nih\.gov\/(\d{5,9})/gi)].map((m) => m[1] ?? m[2])
  const dois = [...text.matchAll(/\b(10\.\d{4,9}\/[^\s"<>()\]\[,;]+)/g)].map((m) => m[1].replace(/[.)]+$/, ''))
  return { pmids: [...new Set(pmids)], dois: [...new Set(dois.map((d) => d.toLowerCase()))] }
}

async function verifyAnswer(text: string, known: Known) {
  const { pmids, dois } = citedIds(text)
  if (!pmids.length && !dois.length) return ''
  const found = await pubmedLookup(pmids.filter((p) => !known.has(p)))
  for (const a of found ?? []) remember(known, a)
  const lines: string[] = []
  let bad = 0
  const linked = new Set<string>()
  for (const p of pmids) {
    const d = known.get(p)
    if (d) lines.push(`PMID ${p}: verificado en PubMed, ${d}.`)
    else if (found === null) { bad++; lines.push(`PMID ${p}: PubMed no respondió; confírmalo antes de usarlo.`) }
    else { bad++; lines.push(`PMID ${p}: no se encontró en PubMed. No uses esta cita.`) }
  }
  for (const [k, d] of known) if (!/^\d+$/.test(k)) for (const p of pmids) if (known.get(p) === d) linked.add(k)
  for (const d of dois.slice(0, 8)) {
    if (linked.has(d)) continue
    if (known.has(d)) { lines.push(`DOI ${d}: verificado, ${known.get(d)}.`); continue }
    const c = await crossref(d)
    if (c?.title) lines.push(`DOI ${d}: verificado en CrossRef, ${c.title.slice(0, 140)} (${c.journal}, ${c.year ?? 's. f.'}).`)
    else { bad++; lines.push(`DOI ${d}: no se pudo verificar. No uses esta cita hasta confirmarla.`) }
  }
  if (!lines.length) return ''
  return `\n\n**Verificación de citas**${bad ? ' (revisa las marcadas)' : ''}\n${lines.map((l, i) => `${i + 1}. ${l}`).join('\n')}`
}

async function upcomingCongresses(db: SupabaseClient) {
  const today = new Date().toISOString().slice(0, 10)
  const { data } = await db.from('congresses').select('name,acronym,abstract_deadline,start_date,city,confirmed,specialties(name)')
    .gte('start_date', today).order('start_date').limit(25)
  const rows = (data ?? []) as Json[]
  if (!rows.length) return ''
  return 'Congresos registrados en la plataforma (próximos): ' + rows.map((c) => `${c.acronym ?? c.name} (${(c.specialties as Json | null)?.name ?? 'general'}; envío ${c.abstract_deadline ?? 'sin fecha'}; congreso ${c.start_date}${c.city ? ', ' + c.city : ''}${c.confirmed ? '' : ', por confirmar'})`).join('; ')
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

// Herramientas propias (function calling de Gemini). La búsqueda en Google se agrega aparte.
const TOOL_DEFS = [
  {
    name: 'buscar_pubmed',
    description: 'Busca artículos reales en PubMed (E-utilities) y devuelve PMID, DOI, autores, revista y año. Úsala antes de citar cualquier artículo. Construye la búsqueda en inglés con términos MeSH y libres; puedes usar filtros como "systematic review"[pt].',
    parameters: {
      type: 'object', additionalProperties: false, required: ['query', 'max', 'years'],
      properties: {
        query: { type: 'string', description: 'Búsqueda en sintaxis de PubMed' },
        max: { type: 'integer', description: 'Artículos a devolver, 1 a 12' },
        years: { type: 'integer', description: 'Limitar a los últimos N años; 0 sin límite' },
      },
    },
  },
  {
    name: 'verificar_cita',
    description: 'Comprueba que una cita existe: por PMID en PubMed o por DOI en CrossRef. Úsala cuando el usuario mencione una referencia o antes de recomendar una que viste en la web.',
    parameters: {
      type: 'object', additionalProperties: false, required: ['pmid', 'doi'],
      properties: { pmid: { type: 'string', description: 'PMID o vacío' }, doi: { type: 'string', description: 'DOI o vacío' } },
    },
  },
  {
    name: 'agregar_referencias',
    description: 'Agrega artículos de PubMed a las referencias del proyecto (o personales si no hay proyecto). Solo con PMID y solo si el usuario lo pide o lo acepta.',
    parameters: {
      type: 'object', additionalProperties: false, required: ['pmids'],
      properties: { pmids: { type: 'array', items: { type: 'string' } } },
    },
  },
  {
    name: 'crear_pendiente',
    description: 'Guarda un pendiente en la agenda personal del usuario. Úsala solo si el usuario lo pide o lo acepta.',
    parameters: {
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
    parameters: {
      type: 'object', additionalProperties: false, required: ['cards'],
      properties: {
        cards: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['front', 'back'], properties: { front: { type: 'string' }, back: { type: 'string' } } } },
      },
    },
  },
].map((t) => ({ ...t, parameters: gSchema(t.parameters) }))

async function runTool(db: SupabaseClient, uid: string, name: string, input: Json, topicId: string | null, projectId: string | null, known: Known) {
  if (name === 'buscar_pubmed') {
    const r = await pubmedSearch(String(input.query ?? ''), Number(input.max) || 6, Number(input.years) || 0)
    if (!r.ok) return 'PubMed no respondió. Dilo al usuario y no cites artículos de memoria.'
    r.items.forEach((a) => remember(known, a))
    if (!r.items.length) return `Sin resultados en PubMed (${r.count}). Prueba otros términos o dilo al usuario.`
    return `${r.count} resultados en PubMed; los ${r.items.length} más relevantes:\n` + r.items.map((a, i) => `${i + 1}. ${cite(a)}`).join('\n')
  }
  if (name === 'verificar_cita') {
    const pmid = String(input.pmid ?? '').replace(/\D/g, '')
    const doi = String(input.doi ?? '').trim().replace(/^https?:\/\/(dx\.)?doi\.org\//i, '')
    if (pmid) {
      const [a] = await pubmedSummary([pmid])
      if (a) { remember(known, a); return `Verificada en PubMed: ${cite(a)}` }
      if (!doi) return `El PMID ${pmid} no existe en PubMed. No uses esta cita.`
    }
    if (doi) {
      const c = await crossref(doi)
      if (c?.title) { known.set(doi.toLowerCase(), `${c.title.slice(0, 140)} (${c.journal}, ${c.year ?? 's. f.'})`); return `Verificada en CrossRef: ${c.authors.slice(0, 3).join(', ')}. ${c.title}. ${c.journal}. ${c.year ?? ''}${c.volume ? `;${c.volume}` : ''}${c.pages ? `:${c.pages}` : ''}. doi ${doi}` }
      return `El DOI ${doi} no se encontró en CrossRef. No uses esta cita.`
    }
    return 'Falta PMID o DOI.'
  }
  if (name === 'agregar_referencias') {
    const arts = await pubmedSummary((Array.isArray(input.pmids) ? input.pmids : []).map(String).slice(0, 20))
    if (!arts.length) return 'Ningún PMID se encontró en PubMed; no se agregó nada.'
    let q = db.from('refs').select('pmid').in('pmid', arts.map((a) => a.pmid))
    q = projectId ? q.eq('project_id', projectId) : q.is('project_id', null).is('topic_id', null).eq('user_id', uid)
    const { data: have } = await q
    const seen = new Set(((have ?? []) as { pmid: string }[]).map((r) => r.pmid))
    const rows = arts.filter((a) => !seen.has(a.pmid)).map((a, k) => ({
      user_id: uid, project_id: projectId, kind: 'articulo', title: a.title.slice(0, 1000),
      authors: a.authors.map((n) => { const p = n.split(' '); const ini = p.length > 1 ? p.pop()! : ''; return { family: p.join(' '), given: ini.split('').join(' ') } }),
      container: a.journal.slice(0, 500) || null, container_abbr: a.abbr.slice(0, 200) || null, year: a.year,
      volume: a.volume.slice(0, 40) || null, issue: a.issue.slice(0, 40) || null, pages: a.pages.slice(0, 40) || null,
      doi: a.doi?.slice(0, 200) ?? null, pmid: a.pmid, url: `https://pubmed.ncbi.nlm.nih.gov/${a.pmid}/`, position: 1000 + k,
    }))
    if (!rows.length) return 'Esas referencias ya estaban guardadas.'
    const { error } = await db.from('refs').insert(rows)
    return error ? `No se pudieron guardar: ${error.message}` : `${rows.length} referencias agregadas${projectId ? ' al proyecto' : ' a tus referencias'}${seen.size ? `; ${seen.size} ya estaban` : ''}.`
  }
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

  const apiKey = Deno.env.get('GEMINI_API_KEY')
  if (!apiKey) return json(503, { error: 'El asesor no está configurado. Falta GEMINI_API_KEY en los secrets de Supabase.' })

  const auth = req.headers.get('Authorization') ?? ''
  const url = Deno.env.get('SUPABASE_URL')!
  const db = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  const { data: { user } } = await db.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
  if (!user) return json(401, { error: 'Sesión no válida' })

  let body: { message?: string; thread_id?: string; project_id?: string; page?: string; topic_id?: string; stage?: string; mode?: string; stage_context?: string }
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
    const row: Json = { project_id: body.project_id ?? null, title }
    if (body.project_id && body.stage && PHASES[body.stage]) row.stage = body.stage
    if (body.project_id && body.mode && MODES[body.mode]) row.kind = body.mode
    let { data, error } = await db.from('advisor_threads').insert(row).select('id,project_id').single()
    // Sin la migración 17 las columnas stage y kind no existen: se crea el hilo sin ellas.
    if (error && (row.stage || row.kind)) ({ data, error } = await db.from('advisor_threads').insert({ project_id: row.project_id, title }).select('id,project_id').single())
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

  const messages: GMsg[] = (history ?? []).reverse().map((m) => ({
    role: m.role === 'user' ? 'user' as const : 'model' as const,
    parts: [gText(m.role === 'user' ? label(m.author_id, m.content) : m.content)],
  }))
  messages.push({ role: 'user', parts: [gText(label(user.id, message))] })

  const system: { text: string }[] = [{ text: SYSTEM }]
  if (thread.project_id) {
    system.push({ text: ASESORA })
    const [ctx, congresses, marks] = await Promise.all([
      projectContext(db, thread.project_id),
      upcomingCongresses(db),
      db.from('project_checklist').select('item').eq('project_id', thread.project_id),
    ])
    const extra: string[] = [ctx, congresses]
    const done = ((marks.data ?? []) as { item: string }[]).map((m) => m.item)
    if (done.length) extra.push(`Puntos de la lista de verificación ya marcados: ${done.join(', ')}`)
    if (body.stage_context) extra.push(`Etapa en la que piden ayuda:\n${String(body.stage_context).slice(0, 3000)}`)
    if (body.mode && MODES[body.mode]) extra.push(MODES[body.mode])
    system.push({ text: extra.filter(Boolean).join('\n\n') })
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
    system.push({ text: parts.join('\n\n') })
  }
  const topicForTools = !thread.project_id && body.topic_id ? String(body.topic_id).slice(0, 40) : null
  const known: Known = new Map() // PMID y DOI que ya salieron de PubMed o CrossRef en este turno

  const threadId = thread.id

  const stream = new ReadableStream({
    async start(controller) {
      controller.enqueue(sse({ type: 'thread', id: threadId }))
      let answer = ''
      const sources = new Map<string, string>()
      try {
        const convo = gConvo(messages)
        let search = true // si el modelo no acepta Google Search junto con herramientas propias, se quita
        for (let round = 0; round < 8; round++) {
          const req = {
            systemInstruction: { parts: system.map((x) => gText(x.text)) },
            contents: convo,
            tools: [...(search ? [{ googleSearch: {} }] : []), { functionDeclarations: TOOL_DEFS }],
            generationConfig: { maxOutputTokens: 32768, thinkingConfig: { thinkingLevel: 'high' } },
          }
          const hooks = {
            onText: (t: string) => { answer += t; controller.enqueue(sse({ type: 'delta', text: t })) },
            onSearch: () => controller.enqueue(sse({ type: 'status', text: 'Consultando la literatura' })),
          }
          let out: GTurn
          try {
            out = await gemini(apiKey, MODEL, req, hooks)
          } catch (err) {
            if (!(search && err instanceof GeminiError && err.status === 400 && !answer)) throw err
            console.error('Sin Google Search junto con herramientas propias', err)
            search = false
            round--
            continue
          }
          for (const [u, t] of out.sources) sources.set(u, t)
          if (out.blocked) {
            const note = '\n\nNo puedo ayudar con esa solicitud. Reformúlala con un enfoque de investigación clínica.'
            answer += note
            controller.enqueue(sse({ type: 'delta', text: note }))
            break
          }
          if (!out.calls.length) break
          const lookup = out.calls.every((c) => c.name === 'buscar_pubmed' || c.name === 'verificar_cita')
          controller.enqueue(sse({ type: 'status', text: lookup ? 'Buscando en PubMed' : 'Guardando' }))
          const results: GPart[] = []
          for (const c of out.calls) {
            const result = await runTool(db, user.id, c.name, c.args as Json, topicForTools, thread.project_id, known)
            results.push({ functionResponse: { ...(c.id ? { id: c.id } : {}), name: c.name, response: { result } } })
          }
          convo.push({ role: 'model', parts: out.parts })
          convo.push({ role: 'user', parts: results })
          if (answer && !answer.endsWith('\n')) { answer += '\n\n'; controller.enqueue(sse({ type: 'delta', text: '\n\n' })) }
        }
        if (sources.size) {
          const list = '\n\n**Fuentes**\n' + [...sources].map(([u, t], i) => `${i + 1}. [${t}](${u})`).join('\n')
          answer += list
          controller.enqueue(sse({ type: 'delta', text: list }))
        }
        if (answer.trim()) {
          controller.enqueue(sse({ type: 'status', text: 'Verificando citas' }))
          const check = await verifyAnswer(answer, known)
          if (check) { answer += check; controller.enqueue(sse({ type: 'delta', text: check })) }
          await admin.from('advisor_messages').insert({ thread_id: threadId, role: 'assistant', content: answer })
        }
        await admin.from('advisor_threads').update({ updated_at: new Date().toISOString() }).eq('id', threadId)
        controller.enqueue(sse({ type: 'done' }))
      } catch (err) {
        console.error(err)
        const msg = geminiMessage(err, 'El asesor') || 'El asesor no respondió. Intenta de nuevo.'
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
