// Plantillas de documentos de Google prellenadas con los datos del proyecto.
// Se generan como HTML y Drive las convierte en documento editable.

import { fmtDate } from './format'
import type { Project, Task, Variable } from './types'

export type TemplateId = 'protocolo' | 'resumen' | 'articulo' | 'consentimiento' | 'recoleccion' | 'carta' | 'blanco'

export const TEMPLATES: { id: TemplateId; label: string; hint: string }[] = [
  { id: 'protocolo', label: 'Protocolo', hint: 'Para comité de ética e investigación' },
  { id: 'resumen', label: 'Resumen para congreso', hint: 'Estructurado, 250 a 300 palabras' },
  { id: 'articulo', label: 'Artículo original', hint: 'Introducción, métodos, resultados y discusión' },
  { id: 'consentimiento', label: 'Carta de consentimiento', hint: 'Para participar o para publicar un caso' },
  { id: 'recoleccion', label: 'Hoja de recolección', hint: 'Con las variables del proyecto, solo por folio' },
  { id: 'carta', label: 'Carta al editor', hint: 'Para acompañar el envío a la revista' },
  { id: 'blanco', label: 'En blanco', hint: 'Solo título y autores' },
]

export interface TemplateData {
  project: Project
  authors: string[]
  variables: Variable[]
  tasks: Task[]
  congress?: string | null
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const h = (level: 1 | 2 | 3, text: string) => `<h${level}>${esc(text)}</h${level}>`
const p = (text: string) => `<p>${esc(text)}</p>`
const hint = (text: string) => `<p style="color:#6b7a90"><i>${esc(text)}</i></p>`
const sections = (items: [string, string][]) => items.map(([t, x]) => h(2, t) + hint(x)).join('')

const TYPE_LABEL: Record<string, string> = {
  texto: 'Texto', numero: 'Numérica continua', entero: 'Numérica discreta', fecha: 'Fecha',
  si_no: 'Dicotómica', opcion: 'Categórica', multiple: 'Categórica múltiple',
}

function variablesTable(vs: Variable[]) {
  if (!vs.length) return hint('Agregar la operacionalización de variables.')
  const cell = 'border:1px solid #c9d3df;padding:4px 8px'
  const rows = vs.map((v) =>
    `<tr><td style="${cell}">${esc(v.label)}</td><td style="${cell}">${esc(TYPE_LABEL[v.type] ?? v.type)}</td>` +
    `<td style="${cell}">${esc(v.unit ?? (v.options.length ? v.options.join(', ') : ''))}</td></tr>`).join('')
  return `<table style="border-collapse:collapse"><tr><th style="${cell}">Variable</th><th style="${cell}">Tipo</th><th style="${cell}">Unidad o categorías</th></tr>${rows}</table>`
}

function timeline(ts: Task[]) {
  if (!ts.length) return hint('Agregar el cronograma de actividades.')
  return `<ol>${ts.map((t) => `<li>${esc(t.title)}, ${esc(fmtDate(t.due_date))}</li>`).join('')}</ol>`
}

const cellStyle = 'border:1px solid #c9d3df;padding:6px 8px'
const blankRow = (n: number) => `<tr>${Array.from({ length: n }, () => `<td style="${cellStyle}">&nbsp;</td>`).join('')}</tr>`
const signatures = (who: string[]) =>
  `<table style="border-collapse:collapse;width:100%">${who.map((w) => `<tr><td style="${cellStyle};width:45%">${esc(w)}</td><td style="${cellStyle}">Nombre y firma</td><td style="${cellStyle};width:20%">Fecha</td></tr>`).join('')}</table>`

function consentStudy(d: TemplateData) {
  const { project } = d
  return h(2, 'Carta de consentimiento informado para participar en un estudio de investigación') +
    p(`Título del estudio: ${project.title}`) +
    p(`Investigador principal: ${d.authors[0] ?? '[pendiente]'}`) +
    hint('Ajustar al formato del Comité de Ética en Investigación del Centro Médico ABC y al Reglamento de la Ley General de Salud en Materia de Investigación para la Salud. Usar lenguaje sencillo.') +
    sections([
      ['Propósito del estudio', 'Qué se quiere saber y por qué se le invita a participar.'],
      ['Procedimientos', 'Qué se hará: revisión de expediente, cuestionarios, estudios adicionales, visitas de seguimiento y su duración.'],
      ['Riesgos y molestias', 'Clasificación del riesgo (sin riesgo, mínimo o mayor que el mínimo) y molestias posibles.'],
      ['Beneficios', 'Beneficios directos, si los hay, y beneficios para otros pacientes.'],
      ['Confidencialidad', 'Sus datos se identifican solo con un folio; su nombre y expediente no aparecen en la base de datos ni en publicaciones (LFPDPPP).'],
      ['Participación voluntaria', 'Puede negarse o retirarse en cualquier momento sin que cambie su atención médica.'],
      ['Costos y pagos', 'Participar no tiene costo ni pago.'],
      ['Dudas y contacto', 'Investigador principal y Comité de Ética en Investigación del Centro Médico ABC, con teléfono y correo.'],
    ]) +
    p('He leído y comprendido la información, mis preguntas fueron respondidas y acepto participar de manera voluntaria.') +
    signatures(['Paciente o representante legal', 'Testigo 1', 'Testigo 2', 'Investigador que obtiene el consentimiento'])
}

function consentCase(d: TemplateData) {
  const { project } = d
  return h(2, 'Consentimiento informado para publicar un reporte de caso') +
    p(`Título provisional: ${project.title}`) +
    p(`Autor responsable: ${d.authors[0] ?? '[pendiente]'}`) +
    hint('Muchas revistas piden su propio formato; revisar las instrucciones para autores antes de usar este.') +
    sections([
      ['Qué se publicará', 'Descripción del padecimiento, tratamiento y evolución, y las imágenes o estudios que se incluirán.'],
      ['Protección de su identidad', 'No se publicará su nombre, iniciales, número de expediente ni fotografías del rostro. Aun así, alguien cercano podría reconocer el caso.'],
      ['Dónde se publicará', 'Una revista médica que puede ser de acceso abierto y consultarse en todo el mundo.'],
      ['Participación voluntaria', 'Negarse no cambia su atención médica. Puede retirar su autorización antes de que el artículo se envíe a la revista.'],
      ['Sin pago', 'No recibirá pago ni tendrá costo.'],
    ]) +
    p('He leído esta información, tuve oportunidad de preguntar y autorizo la publicación del caso en los términos descritos.') +
    signatures(['Paciente o representante legal', 'Testigo', 'Médico que obtiene el consentimiento'])
}

function collectionSheet(vs: Variable[]) {
  const intro = h(2, 'Hoja de recolección de datos') +
    hint('Identificar a cada paciente solo con folio. No escribir nombre, iniciales ni número de expediente; la relación folio paciente se guarda aparte y bajo resguardo.')
  if (!vs.length) return intro + hint('Agregar las variables en la pestaña Variables del proyecto y volver a generar esta hoja.')
  const cols = ['Folio', ...vs.map((v) => v.label + (v.unit ? ` (${v.unit})` : ''))]
  if (vs.length <= 6) {
    const head = `<tr>${cols.map((c) => `<th style="${cellStyle}">${esc(c)}</th>`).join('')}</tr>`
    return intro + `<table style="border-collapse:collapse;width:100%">${head}${Array.from({ length: 15 }, () => blankRow(cols.length)).join('')}</table>`
  }
  const rows = vs.map((v) => `<tr><td style="${cellStyle}">${esc(v.label)}${v.required ? ' *' : ''}</td><td style="${cellStyle}">${esc(v.unit ?? (v.options.length ? v.options.join(', ') : TYPE_LABEL[v.type] ?? v.type))}</td><td style="${cellStyle};width:35%">&nbsp;</td></tr>`).join('')
  return intro + p('Folio: ________    Fecha de captura: ________    Capturó: ________') +
    `<table style="border-collapse:collapse;width:100%"><tr><th style="${cellStyle}">Variable</th><th style="${cellStyle}">Unidad u opciones</th><th style="${cellStyle}">Valor</th></tr>${rows}</table>` +
    hint('* Obligatoria. Una hoja por paciente.')
}

function coverLetter(d: TemplateData) {
  const { project } = d
  const isCase = project.study_type === 'rc'
  return p(new Date().toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })) +
    p('Editor en jefe') + p('[Nombre de la revista]') +
    p('Estimado editor:') +
    p(`Le sometemos el manuscrito titulado «${project.title}» para su consideración como ${isCase ? 'reporte de caso' : 'artículo original'} en [revista].`) +
    hint(isCase ? 'Una o dos oraciones: qué hace único al caso y qué aprenderá el lector.' : 'Una o dos oraciones: pregunta, hallazgo principal y por qué importa a los lectores de esta revista.') +
    p('El manuscrito es original, no ha sido publicado y no está en consideración en otra revista. Todos los autores leyeron y aprobaron la versión final y cumplen los criterios de autoría del ICMJE.') +
    p(isCase ? 'Contamos con el consentimiento informado del paciente para la publicación.' : 'El estudio fue aprobado por los Comités de Investigación y de Ética en Investigación del Centro Médico ABC (registro [pendiente]).') +
    p('Los autores declaran no tener conflictos de interés [ajustar si los hay] y el trabajo no recibió financiamiento [ajustar].') +
    p('Agradecemos de antemano su atención.') +
    p('Atentamente,') +
    p(d.authors[0] ?? '[Autor de correspondencia]') +
    p('Departamento de Cirugía, Centro Médico ABC') + p('[correo y teléfono]')
}

export function buildDocument(id: TemplateId, d: TemplateData) {
  const { project } = d
  const head = id === 'carta' ? '' :
    h(1, project.title) +
    (d.authors.length ? p(d.authors.join(', ')) : '') +
    p('Departamento de Cirugía, Centro Médico ABC')
  const intro = project.summary ? p(project.summary) : ''
  const privacy = hint('No incluir nombres ni expedientes de pacientes; usar solo folio.')

  let body = ''
  if (id === 'protocolo') {
    body =
      h(2, 'Antecedentes') + (intro || hint('Marco teórico y estado actual del conocimiento.')) +
      sections([
        ['Planteamiento del problema', 'Qué se desconoce y por qué importa.'],
        ['Pregunta de investigación', 'Formato PICO: población, intervención o exposición, comparación y desenlace.'],
        ['Justificación', 'Magnitud, trascendencia, factibilidad y vulnerabilidad.'],
        ['Hipótesis', 'Nula y alterna, si el diseño lo requiere.'],
        ['Objetivos', 'General y específicos.'],
      ]) +
      h(2, 'Material y métodos') +
      h(3, 'Diseño') + (project.design ? p(project.design) : hint('Tipo de estudio.')) +
      sections([
        ['Población y lugar', 'Centro Médico ABC, periodo de estudio.'],
        ['Criterios de selección', 'Inclusión, exclusión y eliminación.'],
      ]).replace(/<h2>/g, '<h3>').replace(/<\/h2>/g, '</h3>') +
      h(3, 'Tamaño de muestra') + (project.target_n ? p(`${project.target_n} pacientes.`) : hint('Cálculo y supuestos.')) +
      h(3, 'Variables') + variablesTable(d.variables) +
      h(3, 'Análisis estadístico') + hint('Pruebas, software y nivel de significancia.') +
      h(2, 'Consideraciones éticas') + hint('Riesgo de la investigación, consentimiento informado y confidencialidad (LFPDPPP).') + privacy +
      h(2, 'Cronograma') + timeline(d.tasks) +
      sections([['Referencias', 'Estilo Vancouver.']])
  } else if (id === 'resumen') {
    body =
      (d.congress ? hint(`Congreso: ${d.congress}`) : '') +
      h(2, 'Introducción') + (intro || hint('Contexto en dos o tres oraciones.')) +
      sections([
        ['Objetivo', 'Una oración.'],
        ['Material y métodos', `Diseño${project.design ? ` (${project.design})` : ''}, población, periodo y análisis.`],
        ['Resultados', 'Cifras principales con medidas de asociación e intervalos de confianza.'],
        ['Conclusiones', 'Respuesta directa a la pregunta de investigación.'],
      ]) + privacy
  } else if (id === 'articulo') {
    body =
      sections([['Resumen', 'Estructurado según la revista.'], ['Palabras clave', 'Términos MeSH.']]) +
      h(2, 'Introducción') + (intro || hint('Antecedentes, vacío de conocimiento y objetivo.')) +
      h(2, 'Métodos') + (project.design ? p(`Diseño: ${project.design}.`) : '') + hint('Seguir la guía EQUATOR que corresponda al diseño.') +
      h(3, 'Variables') + variablesTable(d.variables) +
      sections([
        ['Resultados', 'Flujo de pacientes, características basales, desenlaces.'],
        ['Discusión', 'Hallazgos principales, comparación con la literatura, fortalezas y limitaciones.'],
        ['Conclusiones', 'Breves y sustentadas en los resultados.'],
        ['Referencias', 'Estilo de la revista.'],
      ]) + privacy
  } else if (id === 'consentimiento') {
    body = project.study_type === 'rc' ? consentCase(d) : consentStudy(d)
  } else if (id === 'recoleccion') {
    body = collectionSheet(d.variables)
  } else if (id === 'carta') {
    body = coverLetter(d)
  } else {
    body = privacy
  }

  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="font-family:Arial">${head}${body}</body></html>`
}
