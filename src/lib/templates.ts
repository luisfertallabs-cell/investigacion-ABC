// Plantillas de documentos de Google prellenadas con los datos del proyecto.
// Se generan como HTML y Drive las convierte en documento editable.

import { fmtDate } from './format'
import type { Project, Task, Variable } from './types'

export type TemplateId = 'protocolo' | 'resumen' | 'articulo' | 'blanco'

export const TEMPLATES: { id: TemplateId; label: string; hint: string }[] = [
  { id: 'protocolo', label: 'Protocolo', hint: 'Para comité de ética e investigación' },
  { id: 'resumen', label: 'Resumen para congreso', hint: 'Estructurado, 250 a 300 palabras' },
  { id: 'articulo', label: 'Artículo original', hint: 'Introducción, métodos, resultados y discusión' },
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

export function buildDocument(id: TemplateId, d: TemplateData) {
  const { project } = d
  const head =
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
  } else {
    body = privacy
  }

  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="font-family:Arial">${head}${body}</body></html>`
}
