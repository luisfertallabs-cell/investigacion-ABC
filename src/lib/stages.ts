// Etapas de un proyecto de investigación: ruta completa (10) y ruta corta de reporte de caso.
// Cada etapa trae qué es, por qué importa, su lista de verificación y las plantillas útiles.
// Las marcas de la lista se guardan en project_checklist con la llave `etapa.punto`.

import type { Project, ProjectPhase } from './types'
import type { TemplateId } from './templates'

export interface StageItem { key: string; label: string; tab?: string }
export interface Stage {
  key: ProjectPhase
  label: string
  short: string
  what: string
  why: string
  items: StageItem[]
  templates?: TemplateId[]
  guide?: { name: string; url: string }
}

const EQ = 'https://www.equator-network.org/reporting-guidelines/'

const PREGUNTA: Stage = {
  key: 'pregunta', label: 'Pregunta', short: 'Pregunta',
  what: 'Convertir la idea en una pregunta clara y contestable, en formato PICO: población, intervención o exposición, comparación y desenlace.',
  why: 'La pregunta decide el diseño, la muestra y el análisis. Una pregunta vaga complica todo lo demás; una precisa ahorra meses.',
  items: [
    { key: 'pico', label: 'Pregunta escrita en formato PICO' },
    { key: 'desenlace', label: 'Desenlace principal definido' },
    { key: 'factible', label: 'Factibilidad revisada en el ABC: pacientes, tiempo y recursos' },
    { key: 'equipo', label: 'Equipo y orden de autores acordados', tab: 'equipo' },
    { key: 'meta', label: 'Revista o congreso objetivo elegido' },
  ],
}

const LITERATURA: Stage = {
  key: 'literatura', label: 'Revisión de literatura', short: 'Literatura',
  what: 'Buscar lo que ya se publicó sobre la pregunta y resumirlo en una tabla de evidencia.',
  why: 'Evita repetir lo que ya se sabe, afina la pregunta y da la base de la introducción y la discusión.',
  items: [
    { key: 'busqueda', label: 'Búsqueda en PubMed con términos MeSH' },
    { key: 'refs', label: 'Artículos clave guardados en Referencias', tab: 'referencias' },
    { key: 'tabla', label: 'Tabla de evidencia: autor, año, diseño, n y hallazgo' },
    { key: 'vacio', label: 'Vacío de conocimiento escrito en un párrafo' },
  ],
}

const DISENO: Stage = {
  key: 'diseno', label: 'Diseño', short: 'Diseño',
  what: 'Elegir el tipo de estudio, la población, las variables, el tamaño de muestra y el plan de análisis.',
  why: 'El diseño determina qué tan fuerte será la conclusión. Corregirlo después de recolectar sale caro.',
  items: [
    { key: 'tipo', label: 'Tipo de estudio elegido y justificado' },
    { key: 'criterios', label: 'Criterios de inclusión, exclusión y eliminación' },
    { key: 'variables', label: 'Variables definidas en la pestaña Variables', tab: 'variables' },
    { key: 'muestra', label: 'Tamaño de muestra calculado (Conversaciones, Herramientas)' },
    { key: 'plan', label: 'Plan de análisis estadístico preliminar' },
    { key: 'guia', label: 'Guía EQUATOR del diseño identificada (STROBE, CONSORT, PRISMA)' },
  ],
  guide: { name: 'Guías EQUATOR', url: EQ },
}

const PROTOCOLO: Stage = {
  key: 'protocolo', label: 'Protocolo', short: 'Protocolo',
  what: 'Escribir el documento formal del estudio en el formato institucional, con su hoja de recolección y, si aplica, la carta de consentimiento.',
  why: 'Los comités lo exigen y es el mapa del equipo: si alguien se suma después, el protocolo le dice qué hacer.',
  items: [
    { key: 'documento', label: 'Protocolo redactado', tab: 'documentos' },
    { key: 'hoja', label: 'Hoja de recolección de datos lista' },
    { key: 'consentimiento', label: 'Carta de consentimiento o justificación de su dispensa' },
    { key: 'cronograma', label: 'Cronograma realista', tab: 'plan' },
    { key: 'revision', label: 'Revisado por todos los coautores' },
  ],
  templates: ['protocolo', 'recoleccion', 'consentimiento'],
}

const COMITE: Stage = {
  key: 'comite', label: 'Comité de ética e investigación', short: 'Comité',
  what: 'Someter el protocolo a los Comités de Investigación y de Ética en Investigación y responder sus observaciones.',
  why: 'Ningún dato se recolecta sin dictamen aprobatorio. Protege a los pacientes y a ustedes, y las revistas lo piden.',
  items: [
    { key: 'sometido', label: 'Protocolo sometido' },
    { key: 'observaciones', label: 'Observaciones respondidas' },
    { key: 'dictamen', label: 'Dictamen aprobatorio recibido' },
    { key: 'registro', label: 'Número de registro anotado en el proyecto' },
  ],
}

const RECOLECCION: Stage = {
  key: 'recoleccion', label: 'Recolección', short: 'Recolección',
  what: 'Capturar los datos de cada paciente por folio en la base del proyecto.',
  why: 'Datos completos y limpios son la mitad del análisis. Capturar bien desde el inicio evita repetir semanas de trabajo.',
  items: [
    { key: 'base', label: 'Base de datos armada', tab: 'datos' },
    { key: 'folio', label: 'Captura solo por folio, sin nombres ni expedientes' },
    { key: 'calidad', label: 'Doble captura de una muestra para control de calidad' },
    { key: 'meta', label: 'Muestra meta alcanzada o cierre justificado' },
  ],
  templates: ['recoleccion'],
}

const ANALISIS: Stage = {
  key: 'analisis', label: 'Análisis', short: 'Análisis',
  what: 'Depurar la base y responder la pregunta con el plan de análisis.',
  why: 'Seguir el plan definido antes de ver los datos hace que los resultados sean creíbles.',
  items: [
    { key: 'depurar', label: 'Base depurada: faltantes e inconsistencias' },
    { key: 'descriptiva', label: 'Estadística descriptiva' },
    { key: 'principal', label: 'Análisis principal según el plan' },
    { key: 'tablas', label: 'Tablas y figuras' },
  ],
}

const REDACCION: Stage = {
  key: 'redaccion', label: 'Redacción', short: 'Redacción',
  what: 'Escribir el manuscrito: introducción, métodos, resultados y discusión, siguiendo la guía de reporte del diseño.',
  why: 'Un manuscrito ordenado según la guía (STROBE, CONSORT, PRISMA) pasa más rápido la revisión editorial.',
  items: [
    { key: 'metodos', label: 'Métodos y resultados', tab: 'documentos' },
    { key: 'discusion', label: 'Introducción y discusión' },
    { key: 'resumen', label: 'Resumen' },
    { key: 'guia', label: 'Lista de verificación de la guía de reporte' },
    { key: 'revision', label: 'Revisado por todos los coautores' },
  ],
  templates: ['articulo', 'resumen'],
  guide: { name: 'Guías EQUATOR', url: EQ },
}

const ENVIO: Stage = {
  key: 'envio', label: 'Envío', short: 'Envío',
  what: 'Ajustar el manuscrito al formato de la revista o congreso, escribir la carta al editor y enviarlo.',
  why: 'Cada revista tiene reglas propias; cumplirlas evita el rechazo sin revisión. Registrar el envío ayuda a dar seguimiento.',
  items: [
    { key: 'formato', label: 'Formato de la revista o congreso ajustado' },
    { key: 'carta', label: 'Carta al editor' },
    { key: 'autoria', label: 'Contribuciones de autores y conflictos de interés' },
    { key: 'enviado', label: 'Enviado y registrado en Envíos', tab: 'envios' },
    { key: 'revisores', label: 'Respuesta a revisores, si la piden' },
  ],
  templates: ['carta'],
}

const PUBLICADO: Stage = {
  key: 'publicado', label: 'Publicado o presentado', short: 'Publicado',
  what: 'El trabajo ya está publicado o se presentó en un congreso.',
  why: 'Es el fruto del trabajo del equipo. Registrarlo lo suma al portafolio de cada autor.',
  items: [
    { key: 'cita', label: 'Cita o presentación registrada en Envíos', tab: 'envios' },
    { key: 'compartir', label: 'Compartido con el equipo y el servicio' },
    { key: 'siguiente', label: 'Siguiente idea anotada en el banco de ideas' },
  ],
}

const CASO: Stage = {
  key: 'caso', label: 'Caso', short: 'Caso',
  what: 'Elegir el caso y decir en una oración qué enseña a otros cirujanos.',
  why: 'Un reporte de caso se publica cuando tiene un mensaje claro: algo raro, atípico o una técnica novedosa.',
  items: [
    { key: 'mensaje', label: 'Mensaje del caso escrito en una oración' },
    { key: 'material', label: 'Expediente, imágenes y estudios reunidos, sin datos que identifiquen' },
    { key: 'revista', label: 'Revista elegida e instrucciones para autores leídas' },
    { key: 'equipo', label: 'Equipo y orden de autores acordados', tab: 'equipo' },
  ],
}

const CONSENTIMIENTO: Stage = {
  key: 'consentimiento', label: 'Consentimiento', short: 'Consentimiento',
  what: 'Obtener el consentimiento informado del paciente, o de su representante, para publicar el caso.',
  why: 'Las revistas lo exigen y es un derecho del paciente. Sin consentimiento no se puede enviar.',
  items: [
    { key: 'firmado', label: 'Consentimiento firmado por el paciente o su representante' },
    { key: 'imagenes', label: 'Imágenes revisadas: sin nombre, rostro ni números de expediente' },
    { key: 'comite', label: 'Consulta al comité si la institución lo pide' },
  ],
  templates: ['consentimiento'],
}

const LITERATURA_CASO: Stage = {
  ...LITERATURA,
  what: 'Buscar casos similares publicados para mostrar qué aporta el suyo.',
  why: 'La discusión de un reporte de caso compara con lo publicado; sin esa comparación el mensaje se pierde.',
  items: [
    { key: 'busqueda', label: 'Casos similares buscados en PubMed' },
    { key: 'refs', label: 'Artículos guardados en Referencias', tab: 'referencias' },
    { key: 'tabla', label: 'Tabla de casos previos' },
    { key: 'aporte', label: 'Qué aporta este caso, en un párrafo' },
  ],
}

const REDACCION_CASO: Stage = {
  ...REDACCION,
  label: 'Redacción (CARE)',
  what: 'Escribir el reporte siguiendo la guía CARE: introducción, presentación del caso con línea de tiempo y discusión.',
  why: 'CARE es la guía que piden las revistas para reportes de caso; seguirla desde el inicio evita reescribir.',
  items: [
    { key: 'caso', label: 'Presentación del caso con línea de tiempo', tab: 'documentos' },
    { key: 'discusion', label: 'Introducción y discusión' },
    { key: 'figuras', label: 'Figuras sin datos que identifiquen al paciente' },
    { key: 'guia', label: 'Lista de verificación CARE' },
    { key: 'revision', label: 'Revisado por todos los coautores' },
  ],
  templates: ['articulo'],
  guide: { name: 'CARE', url: EQ + 'care/' },
}

export const FULL_ROUTE: Stage[] = [PREGUNTA, LITERATURA, DISENO, PROTOCOLO, COMITE, RECOLECCION, ANALISIS, REDACCION, ENVIO, PUBLICADO]
export const CASE_ROUTE: Stage[] = [CASO, CONSENTIMIENTO, LITERATURA_CASO, REDACCION_CASO, ENVIO, PUBLICADO]

export const ALL_STAGES: Stage[] = [...FULL_ROUTE, CASO, CONSENTIMIENTO]

export const isCaseRoute = (p: Pick<Project, 'study_type'> | null | undefined) => p?.study_type === 'rc'
export const routeFor = (p: Pick<Project, 'study_type'> | null | undefined) => (isCaseRoute(p) ? CASE_ROUTE : FULL_ROUTE)
export const firstStage = (studyType: string | null | undefined): ProjectPhase => (studyType === 'rc' ? 'caso' : 'pregunta')

export const stageLabel = (k: ProjectPhase | null | undefined) => ALL_STAGES.find((s) => s.key === k)?.label ?? ''
export const stageIndex = (p: Pick<Project, 'study_type' | 'phase'>) => Math.max(0, routeFor(p).findIndex((s) => s.key === p.phase))

/** La etapa equivalente al cambiar de ruta (por ejemplo, al volver reporte de caso un proyecto). */
export function stageForRoute(phase: ProjectPhase, studyType: string | null | undefined): ProjectPhase {
  const route = studyType === 'rc' ? CASE_ROUTE : FULL_ROUTE
  if (route.some((s) => s.key === phase)) return phase
  const toCase: Partial<Record<ProjectPhase, ProjectPhase>> = { pregunta: 'caso', diseno: 'caso', protocolo: 'consentimiento', comite: 'consentimiento', recoleccion: 'literatura', analisis: 'literatura' }
  const toFull: Partial<Record<ProjectPhase, ProjectPhase>> = { caso: 'pregunta', consentimiento: 'protocolo' }
  return (studyType === 'rc' ? toCase[phase] : toFull[phase]) ?? route[0].key
}

export const itemKey = (stage: ProjectPhase, item: string) => `${stage}.${item}`

/**
 * Avance del equipo: etapas cumplidas más la parte marcada de la etapa actual.
 * Va de 0 a 100; publicado cuenta como 100.
 */
export function routeProgress(p: Pick<Project, 'study_type' | 'phase'>, done: Set<string>) {
  const route = routeFor(p)
  const i = stageIndex(p)
  if (route[i]?.key === 'publicado') return 100
  const st = route[i]
  const part = st ? st.items.filter((it) => done.has(itemKey(st.key, it.key))).length / st.items.length : 0
  return Math.round(((i + part) / (route.length - 1)) * 100)
}

/** Texto para la asesora: qué es la etapa y sus puntos (el servidor agrega cuáles ya están marcados). */
export function stageContext(p: Pick<Project, 'study_type'>, key: ProjectPhase) {
  const s = routeFor(p).find((x) => x.key === key) ?? ALL_STAGES.find((x) => x.key === key)
  if (!s) return ''
  return [
    `${s.label}: ${s.what}`,
    `Por qué importa: ${s.why}`,
    `Puntos de la lista (llave: punto): ${s.items.map((it) => `${itemKey(s.key, it.key)}: ${it.label}`).join('; ')}`,
  ].join('\n')
}

/** Guía de reporte sugerida para revisar borradores según el tipo de estudio. */
export const REPORTING = ['CARE', 'SCARE', 'STROBE', 'PROCESS', 'PRISMA', 'CONSORT'] as const
export type Reporting = (typeof REPORTING)[number]
export function reportingFor(studyType: string | null | undefined): Reporting {
  if (studyType === 'rc') return 'CARE'
  if (studyType === 'sc') return 'PROCESS'
  if (studyType === 'rs' || studyType === 'rs-ma') return 'PRISMA'
  return 'STROBE'
}
