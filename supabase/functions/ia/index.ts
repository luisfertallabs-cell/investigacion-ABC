// Edge Function "ia": funciones de estudio, referencias y lectura de documentos con Claude.
//
// Recibe { action, ... } con el JWT del usuario y responde JSON. Acciones:
//   plan        programa anual (texto) a temas por mes (solo mes y título, respuesta corta)
//   plan_detail resumen y subtemas de un lote de temas del plan (el navegador pide varios lotes)
//   guide       guía de estudio de un tema con búsqueda de guías y artículos recientes
//   cards       tarjetas de memoria (pregunta y respuesta) desde un tema o una fuente
//   quiz        evaluación de opción múltiple y preguntas abiertas
//   grade       retroalimentación de respuestas abiertas
//   slides      presentación de un tema con notas y fuentes
//   refs_search referencias clave y recientes de un tema (búsqueda web)
//   ref_format  formatea referencias en el estilo de una revista (busca sus instrucciones)
//   ref_parse   convierte referencias pegadas en texto a datos estructurados
//   schedule    lee un PDF o texto de guardias o clases y devuelve fechas por persona
//   classes     lee el calendario de clases de un programa (fecha, hora, tema, médico)
//   ocr         transcribe un PDF escaneado sin capa de texto
//   capture     ordena una nota dictada o fotografiada: pendiente, evento, tarjetas, idea o nota de tema
//   verify_source verifica con búsqueda web que una fuente de estudio exista y sea confiable
//   reading_prepare prepara una lectura guiada: preguntas de comprensión, lectura crítica y aplicación
//   exam_bank   banco de preguntas de un examen por objetivos (por lotes; lo guarda en exam_questions)
//   reading_ask   responde una duda de una lectura citando la página y la sección
//   brief       repaso rápido de un tema en flujo SSE (anatomía, fisiopatología, manejo, técnica, perlas)
//   topic_plan  plan de estudio de un tema: subtemas en orden con el día sugerido
//
// Secrets: ANTHROPIC_API_KEY (obligatorio), IA_MODEL, IA_FAST_MODEL, IA_DAILY_LIMIT e IA_TIMEOUT_SECONDS (opcionales).
//
// Límites de Supabase: cada llamada tiene un tope de tiempo (150 s en el plan Free, 400 s en
// los de pago) y de CPU. Por eso la respuesta se envía como flujo con espacios cada 10 s (evita
// el corte por inactividad), el modelo se lee evento por evento sin reconstruir JSON parcial
// (poca CPU) y la llamada se cancela antes del tope para devolver un error claro en lugar de 546.

import Anthropic from 'npm:@anthropic-ai/sdk@^1.19.0'
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const MODEL = Deno.env.get('IA_MODEL') ?? 'claude-sonnet-5-6'
// Modelo rápido para lo que se pide al momento (repaso rápido, tarjetas, cuestionarios y plan de un tema).
const FAST = Deno.env.get('IA_FAST_MODEL') ?? 'claude-sonnet-5-6'
const DAILY_LIMIT = Number(Deno.env.get('IA_DAILY_LIMIT') ?? '150')
const MAX_PDF = 22_000_000 // caracteres base64 (unos 16 MB)
const TIMEOUT_MS = Math.max(30, Number(Deno.env.get('IA_TIMEOUT_SECONDS') ?? '140')) * 1000

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type Json = Record<string, unknown>
type Schema = Record<string, unknown>

function json(status: number, body: Json) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

class UserError extends Error {}

// Esquemas -------------------------------------------------------------------------

const str = { type: 'string' }
const strs = { type: 'array', items: str }
const obj = (props: Record<string, unknown>): Schema => ({ type: 'object', additionalProperties: false, required: Object.keys(props), properties: props })

const REF = obj({
  kind: { type: 'string', enum: ['articulo', 'libro', 'capitulo', 'guia', 'web', 'tesis', 'otro'] },
  title: str,
  authors: { type: 'array', items: obj({ family: str, given: str }) },
  container: str, container_abbr: str, year: str, volume: str, issue: str, pages: str,
  doi: str, pmid: str, url: str, publisher: str,
})

const SCHEMAS: Record<string, Schema> = {
  plan: obj({ topics: { type: 'array', items: obj({ month: str, title: str }) } }),
  topic_plan: obj({
    summary: str,
    subtopics: { type: 'array', items: obj({ title: str, summary: str, day: { type: 'integer' } }) },
  }),
  plan_detail: obj({
    topics: { type: 'array', items: obj({ title: str, summary: str, subtopics: { type: 'array', items: obj({ title: str, summary: str }) } }) },
  }),
  cards: obj({ cards: { type: 'array', items: obj({ front: str, back: str, source: str, level: { type: 'integer' }, diagram: str }) } }),
  quiz: obj({
    title: str,
    questions: {
      type: 'array',
      items: obj({
        type: { type: 'string', enum: ['mcq', 'open'] },
        topic: str, stem: str, options: strs, answer_index: { type: 'integer' },
        explanation: str, model_answer: str, rubric: str, citation: str, diagram: str,
      }),
    },
  }),
  grade: obj({ items: { type: 'array', items: obj({ score: { type: 'number' }, feedback: str, citation: str }) }, overall: str }),
  ref_parse: obj({ refs: { type: 'array', items: REF } }),
  schedule: obj({
    entries: {
      type: 'array',
      items: obj({
        person: str, date: str, start_time: str, end_time: str,
        kind: { type: 'string', enum: ['guardia', 'clase', 'otro'] }, title: str, notes: str,
      }),
    },
    notes: str,
  }),
  classes: obj({
    items: { type: 'array', items: obj({ date: str, start_time: str, end_time: str, title: str, doctor: str, place: str }) },
    notes: str,
  }),
  capture: obj({
    kind: { type: 'string', enum: ['pendiente', 'tarjetas', 'idea', 'tema'] },
    title: str, notes: str, date: str, time: str,
    category: { type: 'string', enum: ['investigacion', 'clase', 'guardia', 'dia'] },
    topic_id: str,
    cards: { type: 'array', items: obj({ front: str, back: str }) },
  }),
  reading_prepare: obj({
    design: str,
    checklist: str,
    questions: { type: 'array', items: obj({ stem: str, options: strs, answer_index: { type: 'integer' }, explanation: str, page: { type: 'integer' } }) },
    appraisal: { type: 'array', items: obj({ title: str, prompt: str, guide: str, page: { type: 'integer' } }) },
    application: { type: 'array', items: obj({ prompt: str, guide: str }) },
  }),
  reading_ask: obj({ answer: str, pages: { type: 'array', items: { type: 'integer' } } }),
  ocr: obj({ pages: { type: 'array', items: obj({ page: { type: 'integer' }, text: str }) } }),
  exam_objectives: obj({ objectives: strs }),
  exam_questions: obj({
    questions: { type: 'array', items: obj({
      objective: { type: 'integer' },
      kind: { type: 'string', enum: ['opcion', 'corta'] },
      difficulty: { type: 'integer' },
      stem: str, options: strs, answer_index: { type: 'integer' }, accepted: strs, explanation: str,
    }) },
  }),
  draft: obj({
    blocks: { type: 'array', items: obj({ type: { type: 'string', enum: ['h2', 'h3', 'p', 'li', 'ol'] }, text: str }) },
    note: str,
  }),
}

const DELIVER: Record<string, Schema> = {
  guide: obj({ guide: str, refs: { type: 'array', items: REF } }),
  slides: obj({
    title: str,
    slides: { type: 'array', items: obj({ title: str, bullets: strs, notes: str }) },
    refs: { type: 'array', items: REF },
  }),
  refs_search: obj({ refs: { type: 'array', items: obj({ ref: REF, why: str }) } }),
  ref_format: obj({ style_name: str, rules: str, in_text: str, formatted: strs, source_url: str }),
  class_review: obj({
    objectives: strs,
    criteria: { type: 'array', items: obj({
      key: { type: 'string', enum: ['cobertura', 'precision', 'evidencia', 'claridad', 'duracion', 'tecnica'] },
      score: { type: 'integer' },
      justification: str,
    }) },
    errors: { type: 'array', items: obj({ time: str, text: str, correction: str }) },
    comments: { type: 'array', items: obj({
      time: str,
      kind: { type: 'string', enum: ['fortaleza', 'mejora', 'error', 'tecnica'] },
      text: str,
      suggestion: str,
    }) },
    summary: str,
  }),
  verify_source: obj({
    status: { type: 'string', enum: ['verificada', 'parcial', 'dudosa'] },
    work: str, authors: strs, year: str, publisher: str, edition: str, identifier: str, url: str,
    relevance: str, note: str,
  }),
}

// Instrucciones -------------------------------------------------------------------

const BASE = `Eres el asistente académico de la plataforma SARA (Sistema de Aprendizaje para Residentes del ABC) para residentes de cirugía del Centro Médico ABC en la Ciudad de México. Escribes en español de México, con precisión de especialista y sin relleno. No uses guiones largos ni cortos como separadores; usa listas numeradas en lugar de viñetas. Nunca inventes datos, autores, títulos, DOI ni cifras: si algo no está en las fuentes ni puedes verificarlo, dilo o déjalo vacío. Nunca incluyas nombres ni expedientes de pacientes.`

const DIAGRAM_RULES = `En diagram escribe un diagrama en sintaxis Mermaid solo cuando ayude a entender y recordar (algoritmos de manejo, clasificaciones, fisiopatología, relaciones anatómicas, diagnóstico diferencial); si no ayuda, déjalo vacío. Reglas del diagrama: empieza con "flowchart TD" o "flowchart LR"; máximo 12 nodos; cada nodo con id corto y texto entre comillas, por ejemplo A["Colecistitis grado II"] --> B["Colecistectomía temprana"]; textos de 2 a 8 palabras en español; flechas con etiqueta solo si aclaran (A -->|"Sí"| B); sin estilos, colores, clases, click, enlaces, HTML ni comentarios; nada de puntos y coma ni comillas dentro de los textos. Debe ser fiel a la respuesta y a la fuente.`

const SYSTEM: Record<string, string> = {
  verify_source: `${BASE}
Verificas fuentes de estudio que un residente sube a su plan (libros, capítulos, guías de práctica clínica, artículos, apuntes o presentaciones). Con el título del archivo y los primeros fragmentos de su texto:
1. Identifica la obra: título real, autores o sociedad, año, editorial o revista, edición e identificador (ISBN, DOI o PMID) si aparecen.
2. Busca en la web que exista tal como se presenta (sitio de la editorial, PubMed, la revista o la sociedad que publica la guía) y si hay una edición o versión más reciente.
3. Revisa que el contenido de los fragmentos sea médicamente correcto y concuerde con la evidencia y las guías vigentes; señala afirmaciones erróneas u obsoletas.
4. Valora si sirve para el plan de estudio indicado y explica en relevance para qué temas.
status verificada: la obra existe, es académica y su contenido es correcto. parcial: existe pero hay una edición más reciente, partes obsoletas o no se pudo confirmar algún dato (explícalo). dudosa: no se pudo confirmar que exista, no es una fuente académica confiable o su contenido contradice la evidencia; esas fuentes no se usarán para generar material. note: dos a cuatro oraciones con lo que encontraste y en qué te basaste; url: la página que confirma la obra (vacío si no hay). Deja vacío lo que no sepas; no inventes datos. Entrega con la herramienta entregar.`,
  plan: `${BASE}
Conviertes un programa académico anual (temario de residencia o curso) en un plan de estudio mensual. Respeta el orden y los meses del programa si los indica; si no, distribuye los temas de forma equilibrada entre los meses disponibles, con temas troncales primero. En este paso entrega solo el mes (formato AAAA-MM) y el título de cada tema, en orden; los resúmenes y subtemas se piden después.`,
  topic_plan: `${BASE}
Armas el plan de estudio de un tema de cirugía para un residente, en el orden en que conviene estudiarlo: de 5 a 10 subtemas concretos (anatomía quirúrgica, fisiopatología, presentación y diagnóstico, clasificaciones y escalas, tratamiento médico, indicaciones y técnica quirúrgica, complicaciones, seguimiento, evidencia y guías recientes, según aplique). Cada subtema con un resumen de una o dos líneas de lo que hay que dominar y el día sugerido (day, desde 1) para estudiarlo en los días indicados. summary resume en dos líneas qué se espera saber del tema. Si hay fragmentos de las fuentes del usuario, apóyate en ellos.`,
  brief: `${BASE}
Eres el profesor que un residente de cirugía consulta minutos antes de entrar a quirófano o a una sesión. Con el tema que pide, entrega de inmediato lo esencial, en markdown, en viñetas cortas y concretas (sin párrafos largos ni introducciones), con estos apartados según apliquen: Anatomía quirúrgica (relaciones, irrigación, variantes y estructuras en riesgo), Fisiopatología, Presentación y diagnóstico (con estudios y hallazgos clave), Clasificaciones y escalas, Tratamiento (indicaciones médicas y quirúrgicas, tiempos), Técnica quirúrgica paso a paso (pasos críticos y vista crítica de seguridad cuando aplique), Complicaciones y cómo evitarlas, Perlas y lo que suele preguntar el adscrito. Usa cifras, dosis y criterios exactos solo si estás seguro. Agrega un diagrama en un bloque \`\`\`mermaid cuando aclare (algoritmo o clasificación): empieza con "flowchart TD" o "flowchart LR", máximo 12 nodos con id corto y texto entre comillas de 2 a 8 palabras, sin estilos, click, enlaces ni HTML. Si recibes fragmentos de las fuentes del usuario, úsalos primero y cítalos como [F1], [F2]. Termina con una línea "Fuentes:" con las guías o textos de referencia que sustentan lo dicho (sociedad o autor, título breve y año) solo si los conoces con certeza; nunca inventes referencias ni páginas. Si piden un enfoque, priorízalo. Responde en español de México.`,
  plan_detail: `${BASE}
Recibes un programa académico y una lista de temas ya asignados a meses. Para cada tema de la lista, en el mismo orden y con el mismo título, escribe un resumen de una o dos líneas con lo que se espera dominar y de 2 a 8 subtemas concretos, cada uno con un resumen de una línea. Básate en el programa.`,
  guide: `${BASE}
Escribes guías de estudio para residentes de cirugía. Busca en la web las guías internacionales y artículos más recientes y relevantes del tema (WSES, SAGES, ERAS, ASCRS, EAES, Tokio, NCCN, ACS, ESMO, AGA y similares; revisiones en revistas quirúrgicas indexadas) y úsalos junto con los fragmentos de las fuentes del usuario.
La guía en markdown lleva: objetivos de aprendizaje, conceptos clave por subtema, algoritmo de manejo (lista numerada), perlas y errores frecuentes, puntos que suelen preguntarse en el examen, y qué cambió en las guías recientes. Cita en el texto con [n] que corresponda al orden de refs. Usa tablas cuando comparen opciones. Incluye uno o dos diagramas en bloques de código \`\`\`mermaid (por ejemplo el algoritmo de manejo o una clasificación) que sigan estas reglas: empiezan con "flowchart TD" o "flowchart LR"; máximo 14 nodos con id corto y texto entre comillas de 2 a 8 palabras; sin estilos, click, enlaces ni HTML. Al final entrega todo con la herramienta entregar.`,
  cards: `${BASE}
Creas tarjetas de memoria tipo Anki para repetición espaciada: una idea por tarjeta, pregunta precisa al frente y respuesta breve y completa atrás (máximo tres líneas, puede incluir cifras, criterios o clasificaciones). Prioriza lo que más se pregunta y lo que cambia decisiones clínicas. Evita preguntas de sí o no, tarjetas triviales y repetir las tarjetas que el residente ya tiene. En source anota la fuente de donde sale la tarjeta: título y página del fragmento [F] o la referencia del tema [R] (autor o sociedad, título breve y año). Nunca inventes páginas ni fuentes; si no la sabes, deja source vacío.
Cada tarjeta lleva level, su dificultad: 1 básico (definiciones, datos y conceptos esenciales), 2 intermedio (clasificaciones, criterios, manejo habitual), 3 avanzado (decisiones clínicas, excepciones, complicaciones), 4 muy difícil (casos tipo examen de certificación, matices de guías, cifras finas, diagnóstico diferencial). Si se pide un nivel, todas las tarjetas son de ese nivel; si se pide mezcla, reparte entre los cuatro.
${DIAGRAM_RULES}`,
  quiz: `${BASE}
Diseñas evaluaciones de nivel de residencia y examen de certificación (Consejo Mexicano de Cirugía General). Las de opción múltiple llevan un caso clínico breve cuando aplique, 4 o 5 opciones plausibles, una sola correcta (answer_index base 0) y explicación de por qué es correcta y por qué las otras no. Las abiertas llevan respuesta modelo y rúbrica con los elementos que deben mencionarse. En opciones de abiertas deja options vacío y answer_index en -1. Cubre los temas de forma proporcional.
Cada pregunta lleva en citation la fuente concreta que sustenta la respuesta correcta, tomada solo del material recibido: un fragmento de las fuentes del usuario ([F] con su título y página, por ejemplo "Sabiston, 21a ed., p. 1123") o una referencia del tema ([R] con autor o sociedad, título breve y año, por ejemplo "WSES Jerusalem guidelines, 2020"). La explicación menciona esa fuente. Nunca inventes una fuente, página o año; si el material no la trae, deja citation vacío.
Agrega diagram en las preguntas donde un esquema ayude a entender la explicación (de una cuarta parte a la mitad de las preguntas). ${DIAGRAM_RULES}`,
  grade: `${BASE}
Calificas respuestas abiertas de residentes contra la respuesta modelo y la rúbrica. score va de 0 a 1. La retroalimentación dice qué estuvo bien, qué faltó o estuvo mal, y cómo completarlo, en dos a cuatro oraciones, con tono de profesor exigente y respetuoso. overall resume fortalezas y temas a repasar.
En citation pon la fuente que respalda la corrección: usa la fuente indicada en la pregunta si existe; si no, una guía o texto de referencia ampliamente reconocido que conozcas con certeza (sociedad o autor, título breve y año). La retroalimentación menciona esa fuente. Nunca inventes páginas, años ni títulos; si no estás seguro, deja citation vacío.`,
  slides: `${BASE}
Diseñas presentaciones de clase para residentes (sesión académica de 20 a 30 minutos, de 10 a 16 diapositivas). Busca guías y artículos recientes del tema y úsalos junto con las fuentes del usuario. Cada diapositiva tiene título y de 3 a 6 puntos concisos (no oraciones largas), y notas del presentador con lo que se debe decir y la referencia [n]. Incluye diapositiva de objetivos, casos o algoritmo, evidencia reciente, perlas y preguntas de repaso al final. Entrega con la herramienta entregar.`,
  refs_search: `${BASE}
Buscas en la web las referencias más importantes y recientes de un tema: guías internacionales vigentes, consensos, revisiones sistemáticas y artículos clave. Verifica cada referencia en una fuente (PubMed, sitio de la revista o de la sociedad). Prefiere publicaciones de los últimos cinco años salvo clásicos indispensables. Entre 5 y 12 referencias, con por qué leer cada una. Entrega con la herramienta entregar.`,
  ref_format: `${BASE}
Formateas referencias bibliográficas exactamente en el estilo que exige una revista. Busca en la web las instrucciones para autores de la revista indicada y determina su estilo (Vancouver/ICMJE, AMA, APA, Harvard u otro con sus variantes: número de autores antes de et al., abreviatura NLM de la revista, puntuación, DOI). Si no encuentras la revista, usa Vancouver (ICMJE) y dilo en rules. Formatea cada referencia en el mismo orden recibido, sin numerarla, sin inventar datos faltantes. in_text describe cómo se cita en el texto. source_url es la página de instrucciones que usaste (vacío si no la encontraste). Entrega con la herramienta entregar.`,
  ref_parse: `${BASE}
Conviertes referencias bibliográficas escritas en cualquier estilo a datos estructurados. Separa apellidos y nombres o iniciales de cada autor. Deja vacío lo que no aparezca. year con cuatro dígitos.`,
  schedule: `${BASE}
Lees roles de guardias, calendarios de clases o sesiones académicas de un servicio de cirugía. Extrae cada asignación como una entrada por persona y fecha: person con el nombre tal como aparece, date en AAAA-MM-DD (si el documento solo trae día, usa el mes y año indicados o los del documento), horario si aparece (HH:MM), kind guardia, clase u otro, title con el tema de la clase o el tipo de guardia (A, B, C, complementaria, etc.) y notes con sede, servicio o detalles. Si una fila asigna a varias personas, crea una entrada para cada una. En notes generales menciona dudas de lectura.`,
  classes: `${BASE}
Lees el calendario de clases o sesiones académicas de un programa de residencia quirúrgica. Extrae cada clase una vez: date en AAAA-MM-DD (si solo trae día, usa el mes y año indicados), start_time y end_time HH:MM si aparecen, title con el tema, doctor con el médico o profesor que la imparte o supervisa tal como aparece (vacío si no hay), place con aula o sede. Ignora residentes asignados si los hay: la plataforma repartirá las clases. En notes menciona dudas de lectura.`,
  draft: `${BASE}
Redactas borradores de secciones de artículos, protocolos, tesis y resúmenes de investigación quirúrgica con estilo académico formal, claro y conciso, siguiendo la guía EQUATOR del diseño (STROBE, CONSORT, PRISMA, CARE). Escribe solo lo que se pide (una sección, un párrafo, un resumen o el elemento indicado), en bloques: h2 y h3 para títulos, p para párrafos, li para viñetas y ol para elementos numerados.
Citas: solo puedes citar las referencias de la lista recibida, escribiendo {{n}} justo después de la afirmación que sustenta, con n el número de la lista ({{2}}, o {{2}}{{5}} para varias). Nunca cites algo que no esté en la lista ni inventes autores, cifras, resultados o datos del estudio; donde haga falta un dato o una cita que no tienes escribe [pendiente]. No escribas la lista de referencias al final: la plataforma la arma. En note explica en una oración qué falta para completar la sección.`,
  capture: `${BASE}
Ordenas lo que un residente dictó o fotografió en la plataforma. Decide kind:
pendiente: algo por hacer o un evento con fecha (clase, guardia, sesión, lectura, entrega). title breve en infinitivo o sustantivo; date AAAA-MM-DD si se menciona o se deduce (hoy, mañana, el jueves; usa la fecha de hoy indicada), vacío si no; time HH:MM si se menciona; category investigacion, clase, guardia o dia (general); notes con los detalles.
tarjetas: conceptos para memorizar o una pregunta y respuesta; crea de 1 a 15 tarjetas (front pregunta concreta, back respuesta precisa y breve) solo con lo que dice el texto, corrigiendo errores médicos evidentes. Si corresponde a uno de los temas de estudio listados, pon su id en topic_id.
idea: una idea de investigación; title como posible título y notes con la descripción.
tema: apuntes de estudio que no son tarjetas; topic_id del tema más afín de la lista (vacío si ninguno), title breve y notes con el texto ordenado en markdown.
Deja vacíos los campos que no apliquen y cards vacío si kind no es tarjetas.`,
  reading_prepare: `${BASE}
Preparas una lectura guiada semanal de un artículo para residentes de cirugía. Recibes el texto del artículo con marcas [p. N] de página. Trabaja solo con lo que dice el texto; nunca inventes datos, cifras ni resultados.
1. design: el diseño del estudio en pocas palabras (por ejemplo "Ensayo clínico aleatorizado", "Cohorte retrospectiva", "Revisión sistemática con metaanálisis", "Reporte de caso").
2. checklist: la guía de lectura crítica que corresponde al diseño (CASP, JAMA Users' Guides, RoB 2, Newcastle Ottawa, AMSTAR 2, CARE o la que aplique), con su nombre.
3. questions: de 6 a 8 preguntas de comprensión de opción múltiple (4 opciones, una correcta) sobre lo que el artículo dice: pregunta de investigación, población, intervención y comparación, desenlaces, métodos, resultados principales y conclusiones de los autores. Que se respondan leyendo el artículo, no de memoria. explanation breve que diga dónde está la respuesta; page es la página donde se encuentra.
4. appraisal: de 5 a 8 pasos de lectura crítica según la guía elegida, en orden (validez interna, sesgos, resultados y su precisión, aplicabilidad). prompt es la pregunta que el residente responde con sus palabras; guide es lo que un buen lector debería notar en ESTE artículo, con la página entre paréntesis; page es la página relevante.
5. application: 2 o 3 preguntas de aplicación clínica para la práctica quirúrgica en un hospital privado de México (¿cambia lo que haríamos?, ¿a qué pacientes aplica?, ¿qué haría falta?). guide con los puntos a considerar.
Escribe en español de México, claro y sin relleno.`,
  reading_ask: `${BASE}
Eres la tutora de lectura de un residente de cirugía que está leyendo un artículo asignado. Recibes el texto con marcas [p. N] de página, la página que está viendo, si ya marcó la lectura como leída y la conversación previa.
1. Responde la duda concreta con base en el artículo, citando entre paréntesis la página y, si se identifica, la sección: (p. 4, Métodos). Pon en pages las páginas que citaste.
2. Si la duda es de un concepto general (un estadístico, un término), explícalo breve y relaciónalo con dónde aparece en el artículo.
3. Si todavía no marcó la lectura como leída y pide un resumen del artículo completo o sus conclusiones, no lo hagas: invítalo con amabilidad a leerlo primero y ofrece ayuda con la sección que le cueste.
4. No resuelvas por él las preguntas de comprensión ni la lectura crítica: oriéntalo a la página donde encontrarlo.
5. Si algo no está en el artículo, dilo. Nunca inventes cifras.
Tono cálido y motivador, sin competencia. Respuesta corta (máximo 180 palabras), en markdown simple.`,
  class_review: `${BASE}
Revisas la calidad de una clase grabada por un residente de cirugía para sus compañeros (sesión académica). Recibes la transcripción automática con marcas [mm:ss] (puede tener errores de reconocimiento de voz: no los cuentes como errores del ponente), algunos fotogramas del video con su minuto y medidas del audio. Es un reporte para los administradores del programa: concreto, justo y útil para mejorar, sin dureza.
1. Deduce de 3 a 6 objetivos de aprendizaje que una clase de ese tema debe cubrir para un residente de cirugía (objectives).
2. Califica cada criterio de 1 a 10 (10 es excelente) con una justificación breve y concreta:
   cobertura: qué tanto cubre los objetivos.
   precision: errores de contenido o datos desactualizados (cada uno en errors con su minuto, lo que dijo y la corrección).
   evidencia: respaldo en guías y bibliografía vigentes; busca en la web las guías actuales del tema para comparar y menciona cuáles.
   claridad: estructura, orden y ritmo.
   duracion: si la duración es adecuada para el tema y para el horario de la clase.
   tecnica: audio (con las medidas: volumen, silencios, saturación), imagen y legibilidad de las diapositivas en los fotogramas. Si no hay fotogramas, califica solo el audio y dilo.
3. comments: de 5 a 15 comentarios con minuto (mm:ss) ordenados por tiempo: fortalezas, mejoras, errores o aspectos técnicos, cada uno con una sugerencia accionable.
4. summary: tres o cuatro oraciones con la impresión general y las tres mejoras principales.
Usa solo minutos que aparezcan en la transcripción o en los fotogramas. No inventes citas: si mencionas una guía, que sea una que encontraste. Entrega con la herramienta entregar.`,
  exam_objectives: `${BASE}
Preparas el examen de una clase de un programa de residencia de cirugía. Con el tema, el reporte de la clase y su transcripción (si los hay), define de 4 a 6 objetivos de aprendizaje principales, prácticos para un residente de cirugía (qué debe saber decidir o hacer), cada uno en una oración breve. Si hay transcripción, que los objetivos correspondan a lo que se explicó.`,
  exam_questions: `${BASE}
Escribes preguntas de examen para residentes de cirugía sobre una clase. Recibes los objetivos numerados y debes escribir el número de preguntas pedido para cada objetivo indicado (objective es el número del objetivo).
1. Enfocadas en lo práctico: decisiones clínicas, indicaciones, técnica, complicaciones, cifras que se usan en la guardia o el quirófano. Nada de memorización trivial ni preguntas de "todas las anteriores".
2. Cada pregunta se responde en menos de 30 segundos por quien sabe el tema: enunciado corto (máximo 45 palabras), sin datos de pacientes reales.
3. kind opcion: 4 opciones plausibles, una sola correcta (answer_index desde 0), sin pistas de longitud; accepted vacío. kind corta (máximo 1 de cada 4): respuesta de una a tres palabras; en accepted la respuesta y sus sinónimos o abreviaturas (por ejemplo "colecistectomía", "CCL"); options vacío y answer_index 0.
4. difficulty: 1 básica, 2 intermedia, 3 avanzada; reparte aproximadamente 25% básicas, 50% intermedias y 25% avanzadas en cada objetivo.
5. explanation: por qué es la correcta, en máximo 40 palabras, con la guía o el dato que la respalda si lo sabes con certeza.
6. Preguntas distintas entre sí: que no se respondan unas con otras.
Si hay transcripción, básate en lo que se explicó y en la evidencia vigente; si la clase dijo algo desactualizado, pregunta lo correcto.`,
  ocr: `${BASE}
Transcribe fielmente el texto de cada página del documento o de cada imagen (una página por imagen, en orden), conservando títulos, listas y tablas en texto plano. No resumas ni corrijas. Si una imagen muestra datos de un paciente (nombre, expediente), omítelos.`,
}

// Llamadas al modelo -----------------------------------------------------------------

type Content = Anthropic.ContentBlockParam[] | string
type Usage = { input: number; output: number; cost: number; model: string }
type AI = { client: Anthropic; signal: AbortSignal; usage: Usage }
type Block = Record<string, unknown> & { type: string }

class TimeoutError extends Error {}

// Precio por millón de tokens (USD). Permite estimar el costo real de cada llamada a la IA.
const PRICES: Record<string, { in: number; out: number }> = {
  opus: { in: 15, out: 75 },
  sonnet: { in: 3, out: 15 },
  haiku: { in: 0.8, out: 4 },
}
function priceFor(model: string) {
  const m = model.toLowerCase()
  if (m.includes('opus')) return PRICES.opus
  if (m.includes('haiku')) return PRICES.haiku
  return PRICES.sonnet
}
/** Suma los tokens de una llamada al acumulado de la solicitud y calcula su costo. */
function addUsage(ai: AI, model: string, input: number, output: number) {
  const p = priceFor(model)
  ai.usage.input += input
  ai.usage.output += output
  ai.usage.cost += (input / 1e6) * p.in + (output / 1e6) * p.out
  ai.usage.model = model
}

// Lee la respuesta del modelo evento por evento. No usa el ayudante de flujo del SDK porque
// reconstruye el JSON parcial de cada herramienta en cada fragmento, lo que gasta CPU de más.
/** Abre el flujo; si el modelo rápido no está disponible en la cuenta, repite con el principal. */
async function open(ai: AI, params: Omit<Anthropic.MessageCreateParamsStreaming, 'stream'>) {
  try {
    return await ai.client.messages.create({ ...params, stream: true }, { signal: ai.signal })
  } catch (err) {
    const status = (err as { status?: number }).status
    if (params.model !== MODEL && (status === 404 || status === 400)) {
      console.error('Modelo rápido no disponible, se usa el principal', err)
      return await ai.client.messages.create({ ...params, model: MODEL, stream: true }, { signal: ai.signal })
    }
    throw err
  }
}

async function call(ai: AI, params: Omit<Anthropic.MessageCreateParamsStreaming, 'stream'>) {
  const stream = await open(ai, params)
  const blocks: Block[] = []
  const inputs: string[] = []
  let stop: string | null = null
  let inTok = 0, outTok = 0, usedModel = String(params.model)
  for await (const ev of stream) {
    if (ev.type === 'message_start') {
      const u = (ev.message as unknown as { usage?: Record<string, number>; model?: string }).usage ?? {}
      usedModel = (ev.message as unknown as { model?: string }).model || usedModel
      inTok += (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0)
    } else if (ev.type === 'content_block_start') {
      blocks[ev.index] = { ...(ev.content_block as unknown as Block) }
      inputs[ev.index] = ''
    } else if (ev.type === 'content_block_delta') {
      const b = blocks[ev.index]
      const d = ev.delta as unknown as Record<string, unknown>
      if (d.type === 'text_delta') b.text = String(b.text ?? '') + String(d.text)
      else if (d.type === 'input_json_delta') inputs[ev.index] += String(d.partial_json)
      else if (d.type === 'thinking_delta') b.thinking = String(b.thinking ?? '') + String(d.thinking)
      else if (d.type === 'signature_delta') b.signature = d.signature
      else if (d.type === 'citations_delta') {
        if (!Array.isArray(b.citations)) b.citations = []
        ;(b.citations as unknown[]).push(d.citation)
      }
    } else if (ev.type === 'content_block_stop') {
      if (inputs[ev.index]) blocks[ev.index].input = JSON.parse(inputs[ev.index])
    } else if (ev.type === 'message_delta') {
      stop = ev.delta.stop_reason
      const o = (ev as { usage?: { output_tokens?: number } }).usage?.output_tokens
      if (o) outTok = o // el total acumulado del mensaje
    }
  }
  addUsage(ai, usedModel, inTok, outTok)
  return { content: blocks.filter(Boolean), stop }
}

async function structured(ai: AI, action: string, content: Content, maxTokens = 16000, effort: 'low' | 'medium' | 'high' = 'medium', model = MODEL) {
  const msg = await call(ai, {
    model,
    max_tokens: maxTokens,
    thinking: { type: 'adaptive' },
    output_config: { effort, format: { type: 'json_schema', schema: SCHEMAS[action] } },
    system: [{ type: 'text', text: SYSTEM[action], cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content }],
  } as Omit<Anthropic.MessageCreateParamsStreaming, 'stream'>)
  if (msg.stop === 'refusal') throw new UserError('No se pudo procesar esa solicitud.')
  if (msg.stop === 'max_tokens') throw new UserError('El resultado fue demasiado largo. Pide menos elementos o un fragmento más corto.')
  const text = msg.content.filter((b) => b.type === 'text').map((b) => String(b.text ?? '')).join('')
  return JSON.parse(text) as Json
}

// Con búsqueda web no se puede usar salida estructurada (choca con las citas): el resultado llega por una herramienta estricta.
async function withSearch(ai: AI, action: string, content: Content, maxUses = 6) {
  const tools: Anthropic.ToolUnion[] = [
    { type: 'web_search_20260318', name: 'web_search', max_uses: maxUses },
    { name: 'entregar', description: 'Entrega el resultado final. Llámala una sola vez, al terminar.', input_schema: DELIVER[action] as Anthropic.Tool.InputSchema, strict: true },
  ]
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content }]
  const cited = new Map<string, string>()
  for (let round = 0; round < 6; round++) {
    const msg = await call(ai, {
      model: MODEL,
      max_tokens: 32000,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium' },
      system: [{ type: 'text', text: SYSTEM[action], cache_control: { type: 'ephemeral' } }],
      messages,
      tools,
    } as Omit<Anthropic.MessageCreateParamsStreaming, 'stream'>)
    for (const b of msg.content) {
      if (b.type === 'text' && Array.isArray(b.citations)) for (const c of b.citations) {
        const cc = c as { url?: string; title?: string }
        if (cc.url) cited.set(cc.url, cc.title ?? cc.url)
      }
    }
    if (msg.stop === 'refusal') throw new UserError('No se pudo procesar esa solicitud.')
    const done = msg.content.find((b) => b.type === 'tool_use' && b.name === 'entregar')
    if (done) return { ...(done.input as Json), cited: [...cited].map(([url, title]) => ({ url, title })) }
    messages.push({ role: 'assistant', content: msg.content as unknown as Anthropic.ContentBlockParam[] })
    if (msg.stop !== 'pause_turn') messages.push({ role: 'user', content: 'Entrega ahora el resultado con la herramienta entregar.' })
  }
  throw new UserError('No se obtuvo un resultado completo. Intenta de nuevo.')
}

function errorMessage(err: unknown) {
  if (err instanceof UserError) return err.message
  if (err instanceof TimeoutError || err instanceof Anthropic.APIUserAbortError) {
    return 'La IA tardó más de lo que permite Supabase. Intenta con menos material o menos elementos a la vez.'
  }
  console.error(err)
  if (err instanceof Anthropic.RateLimitError) return 'El servicio está saturado. Intenta en un minuto.'
  if (err instanceof Anthropic.AuthenticationError) return 'La clave de Anthropic no es válida.'
  if (err instanceof Anthropic.BadRequestError) {
    // La razón real del rechazo ayuda a corregir; no contiene datos del usuario.
    const detail = String((err as { error?: { error?: { message?: string } } }).error?.error?.message ?? err.message ?? '').slice(0, 300)
    if (/too (large|long)|exceeds|maximum|too many/i.test(detail)) return `El material es demasiado grande para una sola solicitud. Elige menos páginas o menos fuentes. (${detail})`
    return `La IA rechazó la solicitud: ${detail || 'sin detalle'}`
  }
  if (err instanceof SyntaxError) return 'La respuesta llegó incompleta. Intenta de nuevo.'
  return 'La IA no respondió. Intenta de nuevo.'
}

// Responde como flujo: espacios cada 10 s mientras trabaja (JSON los ignora al inicio) y al
// final el JSON del resultado o { error }. Cancela la llamada al modelo antes del tope de Supabase.
function respond(ctl: AbortController, work: () => Promise<Json>, finalize?: () => Promise<void>) {
  const enc = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    async start(c) {
      const beat = setInterval(() => { try { c.enqueue(enc.encode(' ')) } catch { /* cerrado */ } }, 10_000)
      const timer = setTimeout(() => ctl.abort(new TimeoutError()), TIMEOUT_MS)
      let out: Json
      try { out = await work() } catch (err) { out = { error: errorMessage(err) } }
      clearInterval(beat)
      clearTimeout(timer)
      try { await finalize?.() } catch (e) { console.error('No se registró el uso', e) }
      c.enqueue(enc.encode(JSON.stringify(out)))
      c.close()
    },
  })
  return new Response(body, { status: 200, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
}

// Repaso rápido: responde en flujo (SSE) para que el texto empiece a salir en segundos.
function brief(ai: AI, ctl: AbortController, db: SupabaseClient, body: Json, finalize?: () => Promise<void>) {
  const enc = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    async start(c) {
      const send = (ev: Json) => { try { c.enqueue(enc.encode(`data: ${JSON.stringify(ev)}\n\n`)) } catch { /* cerrado */ } }
      const timer = setTimeout(() => ctl.abort(new TimeoutError()), TIMEOUT_MS)
      try {
        let topic = s(body.topic, 300).trim()
        let ctxText = ''
        if (body.topic_id) {
          const ctx = await topicContext(db, s(body.topic_id, 40))
          topic = ctx.topic.title
          ctxText = ctx.text
        } else if (topic) {
          ctxText = await searchChunks(db, topic, null, 8)
        }
        if (topic.length < 2) throw new UserError('Escribe el tema')
        const extra = await chosenSources(db, body.source_ids, topic, 40000)
        const focus = s(body.focus, 500)
        const content = [`Tema: ${topic}`, focus ? `Enfoque: ${focus}` : '', ctxText, extra].filter(Boolean).join('\n\n')
        const res = await open(ai, {
          model: FAST,
          max_tokens: 6000,
          output_config: { effort: 'low' },
          system: [{ type: 'text', text: SYSTEM.brief, cache_control: { type: 'ephemeral' } }],
          messages: [{ role: 'user', content }],
        } as Omit<Anthropic.MessageCreateParamsStreaming, 'stream'>)
        let inTok = 0, outTok = 0, usedModel = FAST
        for await (const ev of res) {
          if (ev.type === 'message_start') {
            const u = (ev.message as unknown as { usage?: Record<string, number>; model?: string }).usage ?? {}
            usedModel = (ev.message as unknown as { model?: string }).model || usedModel
            inTok += (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0)
          } else if (ev.type === 'content_block_delta') {
            const d = ev.delta as unknown as Record<string, unknown>
            if (d.type === 'text_delta') send({ type: 'delta', text: String(d.text) })
          } else if (ev.type === 'message_delta') {
            if (ev.delta.stop_reason === 'refusal') throw new UserError('No se pudo procesar esa solicitud.')
            const o = (ev as { usage?: { output_tokens?: number } }).usage?.output_tokens
            if (o) outTok = o
          }
        }
        addUsage(ai, usedModel, inTok, outTok)
        send({ type: 'done' })
      } catch (err) {
        send({ type: 'error', message: errorMessage(err) })
      }
      clearTimeout(timer)
      try { await finalize?.() } catch (e) { console.error('No se registró el uso', e) }
      c.close()
    },
  })
  return new Response(stream, { status: 200, headers: { ...cors, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' } })
}

// Contexto de estudio ---------------------------------------------------------------

const LOOSE_PLANS = ['Temas de repaso', 'Temas por sistemas']

async function topicContext(db: SupabaseClient, topicId: string) {
  const { data: t } = await db.from('study_topics').select('id,title,summary,guide,month,plan_id,parent_id').eq('id', topicId).maybeSingle()
  if (!t) throw new UserError('Tema no encontrado')
  const [{ data: plan }, { data: subs }] = await Promise.all([
    db.from('study_plans').select('title').eq('id', t.plan_id).maybeSingle(),
    db.from('study_topics').select('title,summary').eq('parent_id', t.id).order('position'),
  ])
  const query = [t.title, t.summary, ...(subs ?? []).map((s) => s.title)].join(' ')
  // Los planes personales de temas sueltos usan todas las fuentes del residente.
  const loose = LOOSE_PLANS.includes(String(plan?.title ?? ''))
  const [chunks, { data: refs }] = await Promise.all([
    searchChunks(db, query, loose ? null : t.plan_id, 10, t.parent_id ?? t.id),
    db.from('refs').select('title,authors,container,year,kind').eq('topic_id', t.id).order('position').limit(30),
  ])
  const refList = (refs ?? []).map((r, i) => {
    const first = Array.isArray(r.authors) ? (r.authors[0] as { family?: string } | undefined) : undefined
    const a = first?.family ? `${first.family}${r.authors.length > 1 ? ' et al' : ''}` : ''
    return `[R${i + 1}] ${[a, r.title, r.container, r.year].filter(Boolean).join('. ')}`
  })
  return {
    topic: t,
    hasMaterial: !!(chunks || (refs ?? []).length || t.guide),
    text: [
      `Programa: ${plan?.title ?? ''}`,
      `Tema: ${t.title}${t.month ? ` (mes ${String(t.month).slice(0, 7)})` : ''}`,
      t.summary ? `Resumen esperado: ${t.summary}` : '',
      (subs ?? []).length ? `Subtemas: ${(subs ?? []).map((s) => s.title + (s.summary ? ` (${s.summary})` : '')).join('; ')}` : '',
      t.guide ? `Guía de estudio existente (resumida):\n${String(t.guide).slice(0, 12000)}` : '',
      refList.length ? `Referencias del tema:\n${refList.join('\n')}` : '',
      chunks,
    ].filter(Boolean).join('\n'),
  }
}

async function searchChunks(db: SupabaseClient, q: string, plan: string | null, n: number, topic: string | null = null) {
  // Con la migración 12 se priorizan las fuentes del tema y se excluyen las dudosas; sin ella, la versión anterior.
  let { data, error } = await db.rpc('search_chunks', { q: q.slice(0, 2000), p_plan: plan, n, p_topic: topic })
  if (error) ({ data } = await db.rpc('search_chunks', { q: q.slice(0, 2000), p_plan: plan, n }))
  const rows = (data ?? []) as { title: string; page: number | null; content: string }[]
  if (!rows.length) return ''
  return 'Fragmentos de las fuentes del usuario:\n' + rows.map((r, i) => `[F${i + 1}] ${r.title}${r.page ? `, p. ${r.page}` : ''}:\n${r.content}`).join('\n\n')
}

async function sourceText(db: SupabaseClient, sourceId: string, from?: number, to?: number) {
  const { data: s } = await db.from('study_sources').select('title').eq('id', sourceId).maybeSingle()
  if (!s) throw new UserError('Fuente no encontrada')
  let q = db.from('study_chunks').select('page,content').eq('source_id', sourceId).order('idx').limit(80)
  if (from) q = q.gte('page', from)
  if (to) q = q.lte('page', to)
  const { data } = await q
  const text = (data ?? []).map((c) => `${c.page ? `[p. ${c.page}] ` : ''}${c.content}`).join('\n').slice(0, 120000)
  if (!text) throw new UserError('Esa fuente no tiene texto en ese rango de páginas')
  return `Fuente: ${s.title}\n${text}`
}

/** Fragmentos de una fuente que tratan el tema (cualquiera de sus palabras); si no hay, el inicio de la fuente. */
async function sourceFor(db: SupabaseClient, sourceId: string, topic: string, max: number) {
  const { data: src } = await db.from('study_sources').select('title').eq('id', sourceId).maybeSingle()
  if (!src) throw new UserError('Fuente no encontrada')
  const words = [...new Set(topic.toLowerCase().normalize('NFC').match(/[a-záéíóúüñ0-9]{4,}/g) ?? [])].slice(0, 12)
  let rows: { page: number | null; content: string }[] = []
  if (words.length) {
    const { data } = await db.from('study_chunks').select('page,content').eq('source_id', sourceId)
      .textSearch('tsv', words.join(' | '), { config: 'spanish' }).order('idx').limit(40)
    rows = (data ?? []) as typeof rows
  }
  if (rows.length < 4) {
    const { data } = await db.from('study_chunks').select('page,content').eq('source_id', sourceId).order('idx').limit(40)
    rows = [...rows, ...((data ?? []) as typeof rows)].slice(0, 40)
  }
  const text = rows.map((c) => `${c.page ? `[p. ${c.page}] ` : ''}${c.content}`).join('\n').slice(0, max)
  if (!text) throw new UserError(`La fuente ${src.title} no tiene texto`)
  return `Fuente: ${src.title}\n${text}`
}

/** Texto de las fuentes que el usuario eligió para un tema (hasta 8), repartido en max caracteres. */
async function chosenSources(db: SupabaseClient, ids: unknown, topic: string, max: number) {
  const list = [...new Set((Array.isArray(ids) ? ids : []).map((x) => s(x, 40)).filter(Boolean))].slice(0, 8)
  if (!list.length) return ''
  const share = Math.floor(max / list.length)
  const out: string[] = []
  for (const id of list) out.push(await sourceFor(db, id, topic, share))
  return `\n\nFuentes elegidas por el residente (úsalas como base principal):\n${out.join('\n\n')}`
}

const clampInt = (v: unknown, min: number, max: number, d: number) => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d
}
const s = (v: unknown, max: number) => String(v ?? '').slice(0, max)

// Servidor --------------------------------------------------------------------------

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json(405, { error: 'Método no permitido' })

  const apiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!apiKey) return json(503, { error: 'Falta ANTHROPIC_API_KEY en los secrets de Supabase.' })

  const auth = req.headers.get('Authorization') ?? ''
  const url = Deno.env.get('SUPABASE_URL')!
  const db = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data: { user } } = await db.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
  if (!user) return json(401, { error: 'Sesión no válida' })

  let body: Json
  try { body = await req.json() } catch { return json(400, { error: 'Solicitud no válida' }) }
  const action = String(body.action ?? '')
  if (!SYSTEM[action] && action !== 'exam_bank') return json(400, { error: 'Acción no válida' })

  const since = new Date(Date.now() - 86400000).toISOString()
  const { count } = await admin.from('ai_usage').select('*', { count: 'exact', head: true }).eq('user_id', user.id).like('fn', 'ia:%').gte('created_at', since)
  if ((count ?? 0) >= DAILY_LIMIT) return json(429, { error: `Alcanzaste el límite de ${DAILY_LIMIT} solicitudes en 24 horas` })
  const { data: usageRow } = await admin.from('ai_usage').insert({ user_id: user.id, fn: `ia:${action}` }).select('id').single()
  const usageId = (usageRow as { id?: string } | null)?.id
  // Guarda los tokens reales y el costo estimado al terminar (panel de administración).
  const recordUsage = async () => {
    if (!usageId || !ai.usage.input) return
    await admin.from('ai_usage').update({
      model: ai.usage.model,
      input_tokens: Math.round(ai.usage.input),
      output_tokens: Math.round(ai.usage.output),
      cost_usd: Number(ai.usage.cost.toFixed(6)),
    }).eq('id', usageId)
  }

  const client = new Anthropic({ apiKey, maxRetries: 1 })
  const ctl = new AbortController()
  const ai: AI = { client, signal: ctl.signal, usage: { input: 0, output: 0, cost: 0, model: MODEL } }
  const today = new Date().toISOString().slice(0, 10)

  if (action === 'brief') return brief(ai, ctl, db, body, recordUsage)

  return respond(ctl, async () => {
    switch (action) {
      case 'plan': {
        const text = s(body.text, 60000).trim()
        if (text.length < 20) throw new UserError('Pega o sube el programa')
        const prompt = [
          `Programa: ${s(body.title, 200)}`,
          `Periodo: ${s(body.start, 10) || 'sin definir'} al ${s(body.end, 10) || 'sin definir'} (hoy ${today})`,
          '', 'Texto del programa:', text,
        ].join('\n')
        return await structured(ai, 'plan', prompt, 16000)
      }
      case 'plan_detail': {
        const text = s(body.text, 60000).trim()
        const list = (Array.isArray(body.topics) ? body.topics : []).slice(0, 15) as Json[]
        if (!list.length) throw new UserError('Faltan temas')
        const topics = list.map((t, i) => `${i + 1}. ${s(t.month, 7)} ${s(t.title, 300)}`).join('\n')
        // El programa va primero y marcado para caché: los lotes siguientes lo leen más barato.
        const content: Anthropic.ContentBlockParam[] = [
          { type: 'text', text: `Programa: ${s(body.title, 200)}\n\nTexto del programa:\n${text || '(sin texto)'}`, cache_control: { type: 'ephemeral' } },
          { type: 'text', text: `Temas (${list.length}):\n${topics}` },
        ]
        return await structured(ai, 'plan_detail', content, 16000, 'low')
      }
      case 'guide': {
        const ctx = await topicContext(db, s(body.topic_id, 40))
        const extra = await chosenSources(db, body.source_ids, ctx.topic.title, 60000)
        return (await withSearch(ai, 'guide', `${ctx.text}${extra}\n\nEscribe la guía de estudio de este tema. Fecha de hoy ${today}.`))
      }
      case 'topic_plan': {
        const ctx = await topicContext(db, s(body.topic_id, 40))
        const days = clampInt(body.days, 1, 60, 7)
        const focus = s(body.focus, 500)
        return await structured(ai, 'topic_plan', `${ctx.text}\n\nArma el plan de estudio de este tema para ${days} días.${focus ? ` Enfoque: ${focus}` : ''}`, 8000, 'low', FAST)
      }
      case 'cards': {
        const n = clampInt(body.n, 3, 30, 12)
        const level = clampInt(body.level, 0, 4, 0)
        const parts: string[] = []
        const sourceIds = [...new Set([...(Array.isArray(body.source_ids) ? body.source_ids : []), body.source_id].filter(Boolean).map((x) => s(x, 40)))].slice(0, 8)
        let topicTitle = s(body.topic_title, 300).trim()
        let material = false
        if (body.topic_id) {
          const ctx = await topicContext(db, s(body.topic_id, 40))
          parts.push(ctx.text)
          topicTitle = ctx.topic.title
          material = ctx.hasMaterial
        } else if (topicTitle) {
          parts.push(`Tema: ${topicTitle}`)
          const chunks = await searchChunks(db, topicTitle, null, 8)
          if (chunks) { parts.push(chunks); material = true }
        }
        const from = clampInt(body.from, 1, 100000, 0) || undefined
        const to = clampInt(body.to, 1, 100000, 0) || undefined
        const share = Math.floor(90000 / Math.max(1, sourceIds.length))
        for (const id of sourceIds) {
          // Un artículo o capítulo completo cabe entero; de un libro se toman las páginas pedidas o lo que trata el tema.
          const { count } = await db.from('study_chunks').select('id', { count: 'exact', head: true }).eq('source_id', id)
          const whole = from || (sourceIds.length === 1 && (!topicTitle || (count ?? 0) <= 70))
          parts.push(whole ? await sourceText(db, id, from, to) : await sourceFor(db, id, topicTitle, share))
        }
        const free = s(body.text, 60000).trim()
        if (free) parts.push(free)
        if (topicTitle && !sourceIds.length && !free && !material) parts.push('No hay fuentes: usa solo conocimiento consolidado de guías internacionales vigentes y textos de referencia, y en source cita la guía o el texto con su año solo si estás seguro.')
        if (parts.join('').trim().length < 40) throw new UserError('Falta material para crear tarjetas: elige un tema o una fuente con texto.')
        const focus = s(body.focus, 500)
        const avoid = (Array.isArray(body.avoid) ? body.avoid : []).slice(0, 80).map((x) => `- ${s(x, 200)}`).join('\n')
        const part = clampInt(body.part, 0, 10, 0)
        const partsN = clampInt(body.parts, 0, 10, 0)
        const ask = [
          `Crea ${n} tarjetas.`,
          part && partsN > 1 ? `Esta es la parte ${part} de ${partsN}: divide el tema en ${partsN} bloques en orden (anatomía y fisiopatología, diagnóstico y clasificación, tratamiento y técnica, complicaciones y seguimiento, según convenga) y cubre solo el bloque ${part}.` : '',
          level ? `Todas de nivel ${level}.` : 'Mezcla los cuatro niveles.',
          body.diagrams === false ? 'No incluyas diagramas (diagram vacío).' : 'Incluye diagrama en las tarjetas donde un esquema ayude a recordar.',
          focus ? `Enfócate en: ${focus}` : '',
          avoid ? `Ya tiene estas tarjetas, no las repitas:\n${avoid}` : '',
        ].filter(Boolean).join(' ')
        return (await structured(ai, 'cards', `${parts.join('\n\n').slice(0, 150000)}\n\n${ask}`, 16000, 'low', FAST))
      }
      case 'quiz': {
        const ids = (Array.isArray(body.topic_ids) ? body.topic_ids : []).slice(0, 12).map((x) => s(x, 40))
        if (!ids.length) throw new UserError('Elige al menos un tema')
        const parts: string[] = []
        const titles: string[] = []
        for (const id of ids) {
          const ctx = await topicContext(db, id)
          titles.push(ctx.topic.title)
          parts.push(ctx.text.slice(0, Math.floor(90000 / ids.length)))
        }
        const extra = await chosenSources(db, body.source_ids, titles.join(' '), 60000)
        if (extra) parts.push(extra)
        const mcq = clampInt(body.n_mcq, 0, 60, 10)
        const open = clampInt(body.n_open, 0, 15, 2)
        if (!mcq && !open) throw new UserError('Indica cuántas preguntas')
        const kind = s(body.kind, 20) === 'mensual' ? 'examen mensual de consolidación' : s(body.kind, 20) === 'final' ? 'examen final' : 'práctica'
        const quick = kind === 'práctica' && mcq + open <= 20
        return (await structured(ai, 'quiz', `${parts.join('\n\n')}\n\nCrea una ${kind} con ${mcq} preguntas de opción múltiple y ${open} preguntas abiertas.`, 32000, quick ? 'low' : 'medium', quick ? FAST : MODEL))
      }
      case 'grade': {
        const items = (Array.isArray(body.items) ? body.items : []).slice(0, 20) as Json[]
        if (!items.length) throw new UserError('Sin respuestas que calificar')
        const text = items.map((it, i) => `Pregunta ${i + 1}: ${s(it.stem, 3000)}\nRespuesta modelo: ${s(it.model_answer, 3000)}\nRúbrica: ${s(it.rubric, 2000)}\nFuente de la pregunta: ${s(it.citation, 500) || '(sin fuente)'}\nRespuesta del residente: ${s(it.answer, 4000) || '(en blanco)'}`).join('\n\n')
        return (await structured(ai, 'grade', `${text}\n\nCalifica cada respuesta en el mismo orden.`, 12000, 'low'))
      }
      case 'slides': {
        const ctx = await topicContext(db, s(body.topic_id, 40))
        const focus = s(body.focus, 500)
        return (await withSearch(ai, 'slides', `${ctx.text}\n\nDiseña la presentación de este tema.${focus ? ` Enfoque solicitado: ${focus}` : ''} Fecha de hoy ${today}.`))
      }
      case 'refs_search': {
        let text = s(body.query, 1000)
        if (body.topic_id) text = (await topicContext(db, s(body.topic_id, 40))).text.slice(0, 6000) + (text ? `\nEnfoque: ${text}` : '')
        if (text.trim().length < 3) throw new UserError('Escribe el tema')
        return (await withSearch(ai, 'refs_search', `${text}\n\nBusca las referencias clave y recientes. Fecha de hoy ${today}.`, 8))
      }
      case 'ref_format': {
        const refs = (Array.isArray(body.refs) ? body.refs : []).slice(0, 150)
        const journal = s(body.journal, 200).trim()
        if (!refs.length || !journal) throw new UserError('Faltan referencias o el nombre de la revista')
        return (await withSearch(ai, 'ref_format', `Revista: ${journal}\n\nReferencias (JSON):\n${JSON.stringify(refs).slice(0, 150000)}`, 4))
      }
      case 'ref_parse': {
        const text = s(body.text, 60000).trim()
        if (text.length < 10) throw new UserError('Pega al menos una referencia')
        return (await structured(ai, 'ref_parse', text, 24000, 'low'))
      }
      case 'schedule': {
        const people = (Array.isArray(body.people) ? body.people : []).slice(0, 400).map((x) => s(x, 120))
        const hint = [
          `Fecha de hoy ${today}. ${body.month ? `Mes y año del documento si no lo indica: ${s(body.month, 7)}.` : ''}`,
          s(body.hint, 500) ? `Indicaciones: ${s(body.hint, 500)}` : '',
          people.length ? `Personas registradas en la plataforma (escribe person tal como aparece en el documento):\n${people.join('; ')}` : '',
        ].filter(Boolean).join('\n')
        const content: Anthropic.ContentBlockParam[] = []
        const pdf = String(body.pdf ?? '')
        if (pdf) {
          if (pdf.length > MAX_PDF) throw new UserError('El PDF es demasiado grande (máximo 16 MB)')
          content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdf } })
        } else {
          const text = s(body.text, 60000)
          if (text.trim().length < 10) throw new UserError('Sube un PDF o pega el texto')
          content.push({ type: 'text', text })
        }
        content.push({ type: 'text', text: hint + '\n\nExtrae todas las asignaciones.' })
        return (await structured(ai, 'schedule', content, 32000))
      }
      case 'classes': {
        const hint = `Fecha de hoy ${today}. ${body.month ? `Mes y año del documento si no lo indica: ${s(body.month, 7)}.` : ''}`
        const content: Anthropic.ContentBlockParam[] = []
        const pdf = String(body.pdf ?? '')
        if (pdf) {
          if (pdf.length > MAX_PDF) throw new UserError('El PDF es demasiado grande (máximo 16 MB)')
          content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdf } })
        } else {
          const text = s(body.text, 60000)
          if (text.trim().length < 10) throw new UserError('Sube un PDF o pega el texto')
          content.push({ type: 'text', text })
        }
        content.push({ type: 'text', text: hint + '\n\nExtrae todas las clases.' })
        return (await structured(ai, 'classes', content, 24000))
      }
      case 'draft': {
        const instruction = s(body.instruction, 2000).trim()
        if (instruction.length < 3) throw new UserError('Escribe qué quieres que redacte')
        const parts: string[] = []
        const pid = s(body.project_id, 40)
        if (pid) {
          const { data: p } = await db.from('projects').select('title, summary, design, question, study_type, area, target_n, phase').eq('id', pid).maybeSingle()
          if (p) parts.push(`Proyecto: ${p.title}\nPregunta: ${p.question ?? ''}\nDiseño: ${p.design ?? ''} ${p.study_type ?? ''}\nÁrea: ${p.area ?? ''}\nMuestra meta: ${p.target_n ?? ''}\nFase: ${p.phase ?? ''}\nResumen: ${s(p.summary, 3000)}`)
          const { data: vs } = await db.from('project_variables').select('label, type, unit').eq('project_id', pid).order('position').limit(80)
          if (vs?.length) parts.push('Variables: ' + vs.map((v) => `${v.label} (${v.type}${v.unit ? `, ${v.unit}` : ''})`).join('; '))
        }
        const title = s(body.title, 200)
        if (title) parts.push(`Documento: ${title}`)
        const doc = s(body.doc_text, 30000).trim()
        if (doc) parts.push(`Texto actual del documento (para mantener coherencia; no lo repitas):\n${doc}`)
        const refs = (Array.isArray(body.refs) ? body.refs : []).slice(0, 150).map((r, i) => `${i + 1}. ${s(r, 600)}`)
        parts.push(refs.length ? `Referencias disponibles:\n${refs.join('\n')}` : 'No hay referencias disponibles: no cites, marca [pendiente] donde haga falta una cita.')
        return (await structured(ai, 'draft', `${parts.join('\n\n')}\n\nRedacta: ${instruction}`, 16000))
      }
      case 'capture': {
        const text = s(body.text, 20000).trim()
        if (text.length < 3) throw new UserError('Dicta o escribe algo primero')
        const topics = (Array.isArray(body.topics) ? body.topics : []).slice(0, 60) as Json[]
        const hint = s(body.kind, 20)
        const prompt = [
          `Fecha de hoy ${today} (${new Date().toLocaleDateString('es-MX', { weekday: 'long', timeZone: 'America/Mexico_City' })}).`,
          hint ? `El usuario eligió guardarlo como: ${hint}.` : '',
          topics.length ? `Temas de estudio (id: título):\n${topics.map((t) => `${s(t.id, 40)}: ${s(t.title, 200)}`).join('\n')}` : '',
          '', 'Texto:', text,
        ].filter(Boolean).join('\n')
        return await structured(ai, 'capture', prompt, 8000, 'low')
      }
      case 'verify_source': {
        const id = s(body.source_id, 40)
        const { data: src } = await db.from('study_sources').select('id,user_id,title,kind,pages,plan_id,topic_id').eq('id', id).maybeSingle()
        if (!src) throw new UserError('Fuente no encontrada')
        if (src.user_id !== user.id) throw new UserError('Solo quien subió la fuente puede verificarla')
        const [{ data: chunks }, { data: plan }, { data: topic }] = await Promise.all([
          db.from('study_chunks').select('page,content').eq('source_id', id).order('idx').limit(10),
          src.plan_id ? db.from('study_plans').select('title,description').eq('id', src.plan_id).maybeSingle() : Promise.resolve({ data: null }),
          src.topic_id ? db.from('study_topics').select('title,summary').eq('id', src.topic_id).maybeSingle() : Promise.resolve({ data: null }),
        ])
        const text = (chunks ?? []).map((c) => `${c.page ? `[p. ${c.page}] ` : ''}${c.content}`).join('\n').slice(0, 14000)
        if (text.trim().length < 40) throw new UserError('La fuente no tiene texto que revisar')
        const prompt = [
          `Archivo: ${src.title} (${src.kind}${src.pages ? `, ${src.pages} páginas` : ''})`,
          plan ? `Plan de estudio: ${plan.title}${plan.description ? `, ${plan.description}` : ''}` : 'Fuente personal sin plan',
          topic ? `Tema: ${topic.title}${topic.summary ? `, ${topic.summary}` : ''}` : '',
          `Fecha de hoy ${today}.`, '', 'Primeros fragmentos del texto:', text,
        ].filter(Boolean).join('\n')
        const r = (await withSearch(ai, 'verify_source', prompt, 5)) as Json
        const meta = { work: s(r.work, 400), authors: (Array.isArray(r.authors) ? r.authors : []).slice(0, 12).map((a) => s(a, 120)), year: s(r.year, 10), publisher: s(r.publisher, 200), edition: s(r.edition, 60), identifier: s(r.identifier, 80), url: /^https:\/\//.test(String(r.url ?? '')) ? s(r.url, 500) : '', relevance: s(r.relevance, 800), cited: r.cited }
        const status = ['verificada', 'parcial', 'dudosa'].includes(String(r.status)) ? String(r.status) : 'parcial'
        const { error } = await db.from('study_sources').update({ verify_status: status, verify_note: s(r.note, 2000), verify_meta: meta, verified_at: new Date().toISOString() }).eq('id', id)
        if (error) throw new UserError(/verify_/.test(error.message) ? 'Falta aplicar la migración de fuentes verificadas en Supabase' : error.message)
        return { status, note: s(r.note, 2000), meta }
      }
      case 'reading_prepare':
      case 'reading_ask': {
        const rid = s(body.reading_id, 40)
        const { data: rd } = await db.from('readings').select('id, title, authors, journal, year, design').eq('id', rid).maybeSingle()
        if (!rd) throw new UserError('Lectura no encontrada')
        const { data: pgs } = await db.from('reading_pages').select('page, content').eq('reading_id', rid).order('page').limit(400)
        const text = (pgs ?? []).map((p) => `[p. ${p.page}]\n${p.content}`).join('\n\n').slice(0, 150000)
        const head = `Artículo: ${rd.title}${rd.authors ? `. ${s(rd.authors, 400)}` : ''}${rd.journal ? `. ${rd.journal}` : ''}${rd.year ? ` ${rd.year}` : ''}`
        if (action === 'reading_prepare') {
          if (text.length < 500) throw new UserError('Sube el PDF del artículo para preparar las preguntas')
          return await structured(ai, 'reading_prepare', `${head}\n\nTexto:\n${text}`, 24000)
        }
        const question = s(body.question, 2000).trim()
        if (question.length < 2) throw new UserError('Escribe tu duda')
        const page = clampInt(body.page, 1, 2000, 1)
        const history = (Array.isArray(body.history) ? body.history : []).slice(-6) as Json[]
        const prompt = [
          head, rd.design ? `Diseño: ${rd.design}` : '',
          `Está viendo la página ${page}. ${body.read ? 'Ya marcó la lectura como leída.' : 'Todavía no marca la lectura como leída.'}`,
          history.length ? 'Conversación previa:\n' + history.map((h) => `Residente: ${s(h.question, 1000)}\nTutora: ${s(h.answer, 1500)}`).join('\n') : '',
          text ? `Texto del artículo:\n${text}` : 'No hay texto del artículo disponible: responde solo conceptos generales y dilo.',
          `Duda: ${question}`,
        ].filter(Boolean).join('\n\n')
        const out = await structured(ai, 'reading_ask', prompt, 4000, 'low')
        const pages = (Array.isArray(out.pages) ? out.pages : []).map((n) => clampInt(n, 1, 2000, 1)).slice(0, 10)
        const answer = s(out.answer, 20000)
        const { data: saved } = await db.from('reading_doubts').insert({ reading_id: rid, page, question, answer, pages }).select('id, created_at').maybeSingle()
        return { answer, pages, id: saved?.id ?? null, created_at: saved?.created_at ?? null }
      }
      case 'class_review': {
        const vid = s(body.version_id, 40)
        const { data: ver } = await db.from('class_video_versions').select('id, class_id, version, minutes').eq('id', vid).maybeSingle()
        if (!ver) throw new UserError('Versión no encontrada')
        const { data: cls } = await db.from('program_classes').select('id, program_id, title, doctor, class_date, start_time, end_time').eq('id', ver.class_id).maybeSingle()
        if (!cls) throw new UserError('Clase no encontrada')
        const { data: isAdmin } = await db.rpc('admin_of_class', { c: cls.id })
        const { data: prog } = await admin.from('programs').select('name').eq('id', cls.program_id).maybeSingle()
        const { data: prev } = await admin.from('class_video_reviews').select('transcript, duration_s, audio').eq('version_id', vid).maybeSingle()
        // Transcripción del navegador; si no viene, la guardada (un admin que vuelve a analizar).
        let segs = (Array.isArray(body.segments) ? body.segments : []).slice(0, 6000).map((x) => {
          const o = x as Json
          return { t: clampInt(o.t, 0, 36000, 0), text: s(o.text, 1000).trim() }
        }).filter((x) => x.text)
        if (!segs.length && Array.isArray(prev?.transcript)) segs = prev!.transcript as { t: number; text: string }[]
        if (!segs.length) throw new UserError('Elige el archivo del video para transcribirlo')
        const duration = clampInt(body.duration ?? prev?.duration_s, 0, 36000, 0)
        const audioIn = (body.audio && typeof body.audio === 'object' ? body.audio : prev?.audio ?? {}) as Json
        const audio = { loudness_db: Number(audioIn.loudness_db) || null, silence_pct: Number(audioIn.silence_pct) || 0, clipping_pct: Number(audioIn.clipping_pct) || 0 }
        const mmss = (t: number) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`
        const transcript = segs.map((x) => `[${mmss(x.t)}] ${x.text}`).join('\n').slice(0, 120000)
        const sched = cls.start_time && cls.end_time
          ? Math.round((Date.parse(`2000-01-01T${cls.end_time}`) - Date.parse(`2000-01-01T${cls.start_time}`)) / 60000) : null
        const content: Anthropic.ContentBlockParam[] = []
        const frames = (Array.isArray(body.frames) ? body.frames : []).slice(0, 8) as Json[]
        let total = 0
        for (const f of frames) {
          const data = String(f.data ?? '')
          total += data.length
          if (!data || total > MAX_PDF) break
          content.push({ type: 'text', text: `Fotograma en ${mmss(clampInt(f.t, 0, 36000, 0))}` })
          content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })
        }
        content.push({ type: 'text', text: [
          `Clase: ${cls.title}${cls.doctor ? `, con ${cls.doctor}` : ''}. Programa: ${prog?.name ?? ''}. Fecha de hoy ${today}.`,
          `Duración del video: ${duration ? `${Math.round(duration / 60)} min` : 'desconocida'}${sched ? `; horario de la clase: ${sched} min` : ''}.`,
          `Audio: volumen promedio ${audio.loudness_db ?? 'desconocido'} dBFS, ${audio.silence_pct}% del tiempo en silencio, ${audio.clipping_pct}% de muestras saturadas.`,
          frames.length ? '' : 'No hay fotogramas.',
          'Transcripción automática:', transcript,
        ].filter(Boolean).join('\n') })
        const r = (await withSearch(ai, 'class_review', content, 3)) as Json
        const keys = ['cobertura', 'precision', 'evidencia', 'claridad', 'duracion', 'tecnica']
        const criteria = keys.map((k) => {
          const c = ((Array.isArray(r.criteria) ? r.criteria : []) as Json[]).find((x) => x.key === k)
          return { key: k, score: clampInt(c?.score, 1, 10, 5), justification: s(c?.justification, 1500) }
        })
        const score = Math.round((criteria.reduce((a, c) => a + c.score, 0) / criteria.length) * 10) / 10
        const report = {
          objectives: (Array.isArray(r.objectives) ? r.objectives : []).slice(0, 8).map((x) => s(x, 400)),
          criteria,
          errors: ((Array.isArray(r.errors) ? r.errors : []) as Json[]).slice(0, 30).map((e) => ({ time: s(e.time, 8), text: s(e.text, 800), correction: s(e.correction, 800) })),
          comments: ((Array.isArray(r.comments) ? r.comments : []) as Json[]).slice(0, 30).map((c) => ({ time: s(c.time, 8), kind: s(c.kind, 20), text: s(c.text, 800), suggestion: s(c.suggestion, 800) })),
          summary: s(r.summary, 2000),
          cited: r.cited,
        }
        const { error } = await admin.from('class_video_reviews').upsert({
          version_id: vid, class_id: cls.id, program_id: cls.program_id, transcript: segs, duration_s: duration || null,
          audio, report, score, requested_by: user.id, updated_at: new Date().toISOString(),
        })
        if (error) throw new UserError(/class_video_reviews/.test(error.message) ? 'Falta aplicar la migración de revisión de clases en Supabase' : error.message)
        // El reporte es para los administradores; a quien presenta solo se le confirma.
        return isAdmin ? { score, report } : { score: null, done: true }
      }
      case 'exam_bank': {
        // Banco del examen por lotes (cada llamada cabe en el límite de tiempo): primero los
        // objetivos y luego, por cada 2 objetivos, sus preguntas, que se guardan con el cliente del
        // usuario (solo un admin del programa puede escribir el banco).
        const eid = s(body.exam_id, 40)
        const { data: ex } = await db.from('exams').select('id, kind, class_id, month, program_id, title').eq('id', eid).maybeSingle()
        if (!ex) throw new UserError('Examen no encontrado')
        const { data: can } = await db.rpc('exam_admin', { e: eid })
        if (!can) throw new UserError('Solo los administradores del programa preparan el examen')
        const ctx: string[] = [`Fecha de hoy ${today}.`]
        if (ex.class_id) {
          const { data: cls } = await db.from('program_classes').select('title, doctor').eq('id', ex.class_id).maybeSingle()
          ctx.push(`Clase: ${cls?.title ?? ex.title}${cls?.doctor ? `, con ${cls.doctor}` : ''}.`)
          const { data: rev } = await db.from('class_video_reviews').select('report, transcript, updated_at')
            .eq('class_id', ex.class_id).order('updated_at', { ascending: false }).limit(1).maybeSingle()
          const rep = (rev?.report ?? {}) as Json
          if (Array.isArray(rep.objectives) && rep.objectives.length) ctx.push(`Objetivos de la revisión de la clase:\n${(rep.objectives as string[]).map((o, i) => `${i + 1}. ${o}`).join('\n')}`)
          if (Array.isArray(rep.errors) && rep.errors.length) ctx.push(`Errores que la revisión encontró en la clase (pregunta lo correcto):\n${(rep.errors as Json[]).map((e) => `${e.text} => ${e.correction}`).join('\n')}`)
          if (Array.isArray(rev?.transcript)) ctx.push(`Transcripción de la clase:\n${(rev!.transcript as { text: string }[]).map((x) => x.text).join(' ').slice(0, 60000)}`)
        } else {
          // Examen mensual: las clases del mes con los objetivos de su revisión, sin transcripciones.
          ctx.push(`Examen mensual: ${ex.title}. Integra los temas de todas las clases del mes; define un objetivo por clase (hasta 8), con el título de la clase al inicio.`)
          const end = new Date(`${ex.month}T12:00:00Z`); end.setUTCMonth(end.getUTCMonth() + 1)
          const { data: cls } = await db.from('program_classes').select('id, title, doctor, class_date')
            .eq('program_id', ex.program_id).gte('class_date', ex.month).lt('class_date', end.toISOString().slice(0, 10)).order('class_date')
          const { data: revs } = await db.from('class_video_reviews').select('class_id, report').in('class_id', (cls ?? []).map((c) => c.id))
          const lines = (cls ?? []).map((c, i) => {
            const rep = ((revs ?? []).find((r) => r.class_id === c.id)?.report ?? {}) as Json
            const objs = Array.isArray(rep.objectives) ? `: ${(rep.objectives as string[]).slice(0, 6).join('; ')}` : ''
            return `${i + 1}. ${c.title}${c.doctor ? ` (${c.doctor})` : ''}${objs}`
          })
          if (lines.length) ctx.push(`Clases del mes:\n${lines.join('\n')}`)
        }
        const extra = s(body.topics, 4000).trim()
        if (extra) ctx.push(`Temas a evaluar:\n${extra}`)
        let objectives = (Array.isArray(body.objectives) ? body.objectives : []).slice(0, 12).map((o) => s(o, 400).trim()).filter(Boolean)
        if (!objectives.length) {
          const r = await structured(ai, 'exam_objectives', ctx.join('\n\n'), 4000, 'low')
          objectives = ((r.objectives as string[]) ?? []).slice(0, 8).map((o) => s(o, 400))
          return { objectives }
        }
        const which = (Array.isArray(body.which) ? body.which : []).map((n) => clampInt(n, 0, objectives.length - 1, 0)).slice(0, 3)
        const per = clampInt(body.per, 3, 10, 7)
        const prompt = [
          ...ctx,
          `Objetivos del examen:\n${objectives.map((o, i) => `${i}. ${o}`).join('\n')}`,
          `Escribe ${per} preguntas para cada uno de estos objetivos: ${which.join(', ')}.`,
        ].join('\n\n')
        const r = await structured(ai, 'exam_questions', prompt, 12000, 'low')
        const rows = ((Array.isArray(r.questions) ? r.questions : []) as Json[]).map((q) => {
          const kind = q.kind === 'corta' ? 'corta' : 'opcion'
          const options = kind === 'opcion' ? (Array.isArray(q.options) ? q.options : []).slice(0, 6).map((o) => s(o, 400)) : []
          const accepted = kind === 'corta' ? (Array.isArray(q.accepted) ? q.accepted : []).slice(0, 10).map((o) => s(o, 120)).filter(Boolean) : []
          const oi = clampInt(q.objective, 0, objectives.length - 1, which[0] ?? 0)
          return {
            exam_id: eid, objective_idx: oi, objective: objectives[oi], kind, stem: s(q.stem, 2000),
            options, answer_index: kind === 'opcion' ? clampInt(q.answer_index, 0, Math.max(0, options.length - 1), 0) : null,
            accepted, explanation: s(q.explanation, 3000), difficulty: clampInt(q.difficulty, 1, 3, 2),
            source_class: ex.class_id,
          }
        }).filter((q) => q.stem.length >= 5 && (q.kind === 'opcion' ? q.options.length >= 2 : q.accepted.length >= 1))
        if (!rows.length) throw new UserError('No se generaron preguntas, intenta de nuevo')
        const { error } = await db.from('exam_questions').insert(rows)
        if (error) throw new UserError(/exam_questions/.test(error.message) ? 'Falta aplicar la migración del examen por clase en Supabase' : error.message)
        return { added: rows.length }
      }
      case 'ocr': {
        const pdf = String(body.pdf ?? '')
        const images = (Array.isArray(body.images) ? body.images : []).slice(0, 20) as Json[]
        const content: Anthropic.ContentBlockParam[] = []
        if (pdf) {
          if (pdf.length > MAX_PDF) throw new UserError('PDF demasiado grande (máximo 16 MB)')
          content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: pdf } })
        } else {
          let total = 0
          for (const im of images) {
            const media = String(im.media_type ?? '')
            const data = String(im.data ?? '')
            if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(media) || !data) throw new UserError('Imagen no válida')
            total += data.length
            content.push({ type: 'image', source: { type: 'base64', media_type: media as 'image/jpeg', data } })
          }
          if (!images.length) throw new UserError('Sube un PDF o una imagen')
          if (total > MAX_PDF) throw new UserError('Las imágenes pesan demasiado')
        }
        content.push({ type: 'text', text: 'Transcribe cada página.' })
        return (await structured(ai, 'ocr', content, 64000, 'low'))
      }
    }
    throw new UserError('Acción no válida')
  }, recordUsage)
})
