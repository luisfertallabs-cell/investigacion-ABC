import { stageLabel } from './stages'
import type { AgendaCategory, EventKind, Gender, MemberStatus, ProjectPhase, ProjectStatus, VariableType } from './types'
import { addDays, isoDate, today } from './format'

export const GENDERS: { value: Gender; label: string }[] = [
  { value: 'femenino', label: 'Femenino' },
  { value: 'masculino', label: 'Masculino' },
  { value: 'no_binario', label: 'No binario' },
  { value: 'prefiero_no_decir', label: 'Prefiero no decir' },
]

export const PROJECT_STATUS: Record<ProjectStatus, string> = {
  abierto: 'Abierto',
  en_curso: 'En curso',
  cerrado: 'Cerrado',
}

// Expediente: tipos de nota en el orden clínico habitual.
export const NOTE_KINDS: { value: import('./types').NoteKind; label: string; hint: string }[] = [
  { value: 'urgencias', label: 'Urgencias', hint: 'Signos vitales, padecimiento, exploración, estudios, diagnóstico y plan' },
  { value: 'ingreso', label: 'Ingreso', hint: 'Se arma con las notas de urgencias; agrega lo nuevo de hoy' },
  { value: 'evolucion', label: 'Evolución', hint: 'Lo de hoy: subjetivo, signos, drenajes, laboratorios, exploración y plan' },
  { value: 'operatoria', label: 'Operatoria', hint: 'Cirugía, hallazgos, sangrado, conteo, equipo quirúrgico y plan' },
]
export const noteLabel = (k: string) => NOTE_KINDS.find((n) => n.value === k)?.label ?? k

// Paleta para personalizar proyectos y tareas; evita rojo y ámbar (urgencia).
export const COLORS: { value: string; label: string }[] = [
  { value: '#0072CE', label: 'Azul' },
  { value: '#0B4F8A', label: 'Marino' },
  { value: '#138A8A', label: 'Turquesa' },
  { value: '#2F8F5B', label: 'Verde' },
  { value: '#7A5AF5', label: 'Violeta' },
  { value: '#C2417A', label: 'Rosa' },
  { value: '#B08A3E', label: 'Arena' },
  { value: '#55657A', label: 'Grafito' },
]

/** Nombre de la etapa (ver src/lib/stages.ts). */
export const phaseLabel = (p: ProjectPhase | null | undefined) => stageLabel(p)

// Sugerencias; el coordinador puede escribir cualquier rol.
export const MEMBER_ROLES = [
  'Investigador principal',
  'Primer autor',
  'Autor de correspondencia',
  'Coautor',
  'Revisión de literatura',
  'Recolección de datos',
  'Análisis estadístico',
  'Redacción',
  'Asesor metodológico',
  'Revisión final',
]

export const AGENDA_CATEGORIES: { value: AgendaCategory; label: string; hint: string }[] = [
  { value: 'investigacion', label: 'Investigación', hint: 'Lecturas, captura, redacción' },
  { value: 'clase', label: 'Clase', hint: 'Sesiones, temas, exámenes' },
  { value: 'dia', label: 'Notas del día', hint: 'Pendientes generales' },
  { value: 'guardia', label: 'Guardia', hint: 'Turno, servicio y sede' },
]

export const EVENT_KINDS: { value: EventKind; label: string }[] = [
  { value: 'clase', label: 'Clase' },
  { value: 'sesion', label: 'Sesión' },
  { value: 'guardia', label: 'Guardia' },
  { value: 'examen', label: 'Examen' },
  { value: 'investigacion', label: 'Investigación' },
  { value: 'reunion', label: 'Reunión' },
  { value: 'otro', label: 'Otro' },
]

export const MEMBER_STATUS: Record<MemberStatus, string> = {
  invitado: 'Invitación',
  solicitado: 'Solicitud',
  aceptado: 'Integrante',
  rechazado: 'Rechazado',
}

export const VARIABLE_TYPES: { value: VariableType; label: string }[] = [
  { value: 'texto', label: 'Texto' },
  { value: 'numero', label: 'Número decimal' },
  { value: 'entero', label: 'Número entero' },
  { value: 'fecha', label: 'Fecha' },
  { value: 'si_no', label: 'Sí o no' },
  { value: 'opcion', label: 'Opción única' },
  { value: 'multiple', label: 'Opción múltiple' },
]

export const DESIGNS = [
  'Cohorte retrospectiva',
  'Cohorte prospectiva',
  'Casos y controles',
  'Transversal',
  'Serie de casos',
  'Reporte de caso',
  'Ensayo clínico',
  'Revisión sistemática',
]

export interface VariableTemplate {
  key: string
  label: string
  type: VariableType
  options?: string[]
  unit?: string
  group: string
}

export const VARIABLE_LIBRARY: VariableTemplate[] = [
  { group: 'Demografía', key: 'edad', label: 'Edad', type: 'entero', unit: 'años' },
  { group: 'Demografía', key: 'sexo', label: 'Sexo', type: 'opcion', options: ['Femenino', 'Masculino'] },
  { group: 'Demografía', key: 'imc', label: 'IMC', type: 'numero', unit: 'kg/m²' },
  { group: 'Demografía', key: 'asa', label: 'ASA', type: 'opcion', options: ['I', 'II', 'III', 'IV', 'V'] },
  { group: 'Demografía', key: 'comorbilidades', label: 'Comorbilidades', type: 'multiple', options: ['Diabetes tipo 2', 'Hipertensión', 'Obesidad', 'Enfermedad renal crónica', 'EPOC', 'Cardiopatía', 'Tabaquismo'] },
  { group: 'Cirugía', key: 'diagnostico', label: 'Diagnóstico', type: 'texto' },
  { group: 'Cirugía', key: 'fecha_cirugia', label: 'Fecha de cirugía', type: 'fecha' },
  { group: 'Cirugía', key: 'procedimiento', label: 'Procedimiento', type: 'texto' },
  { group: 'Cirugía', key: 'tipo_cirugia', label: 'Tipo de cirugía', type: 'opcion', options: ['Electiva', 'Urgencia'] },
  { group: 'Cirugía', key: 'abordaje', label: 'Abordaje', type: 'opcion', options: ['Abierto', 'Laparoscópico', 'Robótico', 'Conversión'] },
  { group: 'Cirugía', key: 'tiempo_quirurgico', label: 'Tiempo quirúrgico', type: 'entero', unit: 'min' },
  { group: 'Cirugía', key: 'sangrado', label: 'Sangrado', type: 'entero', unit: 'mL' },
  { group: 'Desenlaces', key: 'estancia', label: 'Estancia hospitalaria', type: 'entero', unit: 'días' },
  { group: 'Desenlaces', key: 'complicacion', label: 'Complicación', type: 'si_no' },
  { group: 'Desenlaces', key: 'clavien_dindo', label: 'Clavien Dindo', type: 'opcion', options: ['I', 'II', 'IIIa', 'IIIb', 'IVa', 'IVb', 'V'] },
  { group: 'Desenlaces', key: 'reintervencion', label: 'Reintervención', type: 'si_no' },
  { group: 'Desenlaces', key: 'readmision_30', label: 'Readmisión a 30 días', type: 'si_no' },
  { group: 'Desenlaces', key: 'mortalidad_30', label: 'Mortalidad a 30 días', type: 'si_no' },
  { group: 'Desenlaces', key: 'seguimiento', label: 'Seguimiento', type: 'entero', unit: 'meses' },
]

const PLAN = [
  { title: 'Revisión de literatura', weight: 10, description: 'Buscar en PubMed y Cochrane los últimos 5 años\nReunir de 10 a 20 artículos clave\nDefinir pregunta de investigación con el coordinador' },
  { title: 'Protocolo y comité', weight: 15, description: 'Redactar objetivo, hipótesis y criterios de inclusión\nConfirmar variables en la plataforma\nSometer a Comité de Ética e Investigación' },
  { title: 'Recolección de datos', weight: 35, description: 'Identificar casos en el expediente\nCapturar cada paciente con folio, nunca con nombre\nRevisar campos obligatorios' },
  { title: 'Análisis estadístico', weight: 15, description: 'Exportar la base en CSV\nDepurar datos faltantes o atípicos\nCorrer análisis descriptivo e inferencial' },
  { title: 'Redacción', weight: 15, description: 'Escribir resumen según formato del congreso o revista\nPreparar tablas y figuras\nCompartir borrador' },
  { title: 'Revisión del coordinador', weight: 7, description: 'Integrar comentarios\nVerificar autores y afiliaciones' },
  { title: 'Envío', weight: 3, description: 'Enviar en la plataforma del congreso o revista\nSubir comprobante al equipo' },
]

export function defaultPlan(deadline: string) {
  const start = today()
  const end = new Date(deadline + 'T00:00:00')
  const total = Math.max(7, Math.round((end.getTime() - start.getTime()) / 86400000))
  let acc = 0
  return PLAN.map((p, i) => {
    acc += p.weight
    const due = i === PLAN.length - 1 ? end : addDays(start, Math.round((total * acc) / 100))
    return { title: p.title, description: p.description, due_date: isoDate(due), position: i }
  })
}

// Banco de ideas: qué se publica, tema quirúrgico y tipo de estudio (migración 16).
export const IDEA_KINDS = [
  { value: 'idea', label: 'Idea' },
  { value: 'caso', label: 'Caso interesante' },
  { value: 'pregunta', label: 'Pregunta clínica' },
] as const
export const IDEA_TOPICS = [
  { value: 'colorrectal', label: 'Colorrectal' },
  { value: 'hpb', label: 'Hepatopancreatobiliar' },
  { value: 'vascular', label: 'Vascular' },
  { value: 'trauma', label: 'Trauma' },
  { value: 'pared', label: 'Pared abdominal' },
  { value: 'bariatrica', label: 'Bariátrica' },
  { value: 'endocrina', label: 'Endocrina' },
  { value: 'mama', label: 'Mama' },
  { value: 'esofago', label: 'Esófago y estómago' },
  { value: 'oncologia', label: 'Oncología quirúrgica' },
  { value: 'urgencias', label: 'Urgencias' },
  { value: 'educacion', label: 'Educación quirúrgica' },
  { value: 'otro', label: 'Otro' },
] as const
export const IDEA_STUDY_KINDS = [
  { value: 'caso_clinico', label: 'Caso clínico', study: 'rc' },
  { value: 'serie_casos', label: 'Serie de casos', study: 'sc' },
  { value: 'retrospectivo', label: 'Retrospectivo', study: 'cr' },
  { value: 'prospectivo', label: 'Prospectivo', study: 'pp' },
  { value: 'revision', label: 'Revisión', study: 'rs' },
  { value: 'otro', label: 'Otro', study: 'otro' },
] as const
export type IdeaKind = (typeof IDEA_KINDS)[number]['value']
export type IdeaTopic = (typeof IDEA_TOPICS)[number]['value']
export type IdeaStudyKind = (typeof IDEA_STUDY_KINDS)[number]['value']
export const ideaLabel = <T extends { value: string; label: string }>(list: readonly T[], v: string | null | undefined) => list.find((x) => x.value === v)?.label ?? ''
