// Ruta guiada de investigación: plantillas por tipo de estudio, guía para
// aprender cada tarea y reparto día a día entre el inicio y la fecha meta.
import type { ProjectPhase, Task } from './types'
import { addDays, isoDate, parseDate, today } from './format'

export type StudyKey = 'rs-ma' | 'rs' | 'rc' | 'sc' | 'cr' | 'pp' | 'ta' | 'bd' | 'otro'

export interface StepTpl { t: string; d?: number }
export interface PhaseTpl { n: string; s: number; p: ProjectPhase; t: StepTpl[] }
export interface StudyType {
  key: StudyKey
  name: string
  design: string
  when: string
  guideline?: { name: string; url: string }
  phases: PhaseTpl[]
}

const EQ = 'https://www.equator-network.org/reporting-guidelines/'
const SUBMIT: PhaseTpl = { n: 'Revisión de coautores y envío', s: 2, p: 'envio', t: [{ t: 'Revisión por todos los coautores', d: 3 }, { t: 'Ajustar al formato de la revista' }, { t: 'Carta al editor' }, { t: 'Enviar a la revista' }] }
const SEARCH_PHASES: PhaseTpl[] = [
  { n: 'Pregunta y factibilidad', s: 1, p: 'pregunta', t: [{ t: 'Definir la pregunta PICO', d: 2 }, { t: 'Definir equipo y orden de autores' }, { t: 'Elegir revista objetivo' }] },
  { n: 'Revisiones previas', s: 1, p: 'literatura', t: [{ t: 'Buscar revisiones previas en PubMed, Cochrane y PROSPERO', d: 3 }, { t: 'Confirmar que la pregunta no está ya contestada', d: 2 }] },
  { n: 'Protocolo y registro en PROSPERO', s: 2, p: 'protocolo', t: [{ t: 'Redactar el protocolo: criterios de inclusión y exclusión, desenlaces', d: 4 }, { t: 'Diseñar la estrategia de búsqueda para cada base', d: 3 }, { t: 'Registrar en PROSPERO', d: 2 }] },
  { n: 'Búsqueda en bases de datos', s: 1, p: 'recoleccion', t: [{ t: 'Correr la búsqueda en PubMed' }, { t: 'Correr la búsqueda en Web of Science' }, { t: 'Correr la búsqueda en Scopus o ScienceDirect' }, { t: 'Correr la búsqueda en Cochrane o Embase si hay acceso' }, { t: 'Exportar todo al gestor de referencias' }] },
  { n: 'Duplicados y cribado por título y resumen', s: 2, p: 'recoleccion', t: [{ t: 'Eliminar duplicados' }, { t: 'Cribado por dos revisores independientes', d: 6 }, { t: 'Resolver discrepancias con un tercer revisor', d: 2 }] },
  { n: 'Lectura de texto completo', s: 2, p: 'recoleccion', t: [{ t: 'Conseguir los textos completos', d: 2 }, { t: 'Aplicar criterios y registrar el motivo de exclusión', d: 6 }, { t: 'Completar el diagrama de flujo PRISMA', d: 2 }] },
]

export const STUDY_TYPES: StudyType[] = [
  {
    key: 'rs-ma', name: 'Revisión sistemática con metaanálisis', design: 'Revisión sistemática',
    when: 'Hay varios estudios comparables sobre la misma pregunta y quieres combinar sus resultados. No requiere pacientes propios ni comité de ética.',
    guideline: { name: 'PRISMA 2020', url: EQ + 'prisma/' },
    phases: [
      ...SEARCH_PHASES,
      { n: 'Extracción de datos y riesgo de sesgo', s: 3, p: 'recoleccion', t: [{ t: 'Diseñar la hoja de extracción y probarla con 3 artículos', d: 2 }, { t: 'Vaciar los datos por pares', d: 6 }, { t: 'Evaluar riesgo de sesgo (RoB 2, ROBINS-I o Newcastle Ottawa)', d: 4 }, { t: 'Evaluar la certeza de la evidencia (GRADE)', d: 3 }] },
      { n: 'Análisis estadístico', s: 2, p: 'analisis', t: [{ t: 'Metaanálisis y gráficos de bosque', d: 4 }, { t: 'Heterogeneidad y análisis de sensibilidad', d: 3 }, { t: 'Evaluar sesgo de publicación', d: 2 }] },
      { n: 'Redacción del manuscrito', s: 3, p: 'redaccion', t: [{ t: 'Métodos y resultados', d: 5 }, { t: 'Introducción y discusión', d: 5 }, { t: 'Tablas y figuras', d: 3 }, { t: 'Lista de verificación PRISMA 2020' }] },
      SUBMIT,
    ],
  },
  {
    key: 'rs', name: 'Revisión sistemática sin metaanálisis', design: 'Revisión sistemática',
    when: 'La literatura es heterogénea y no permite combinar resultados; se sintetiza de forma narrativa.',
    guideline: { name: 'PRISMA 2020 y SWiM', url: EQ + 'prisma/' },
    phases: [
      ...SEARCH_PHASES,
      { n: 'Extracción de datos y riesgo de sesgo', s: 3, p: 'recoleccion', t: [{ t: 'Diseñar la hoja de extracción y probarla con 3 artículos', d: 2 }, { t: 'Vaciar los datos por pares', d: 6 }, { t: 'Evaluar riesgo de sesgo (RoB 2, ROBINS-I o Newcastle Ottawa)', d: 4 }] },
      { n: 'Síntesis de resultados', s: 1, p: 'analisis', t: [{ t: 'Síntesis narrativa por desenlace', d: 3 }, { t: 'Tablas de características de los estudios', d: 2 }] },
      { n: 'Redacción del manuscrito', s: 3, p: 'redaccion', t: [{ t: 'Métodos y resultados', d: 5 }, { t: 'Introducción y discusión', d: 5 }, { t: 'Tablas y figuras', d: 3 }, { t: 'Lista de verificación PRISMA 2020' }] },
      SUBMIT,
    ],
  },
  {
    key: 'rc', name: 'Reporte de caso', design: 'Reporte de caso',
    when: 'Un caso raro, una presentación atípica o una técnica novedosa con un mensaje claro para otros cirujanos. Es la ruta más corta a la primera publicación.',
    guideline: { name: 'CARE', url: EQ + 'care/' },
    phases: [
      { n: 'Caso', s: 1, p: 'caso', t: [{ t: 'Escribir en una oración qué enseña el caso' }, { t: 'Reunir expediente, imágenes y estudios', d: 2 }, { t: 'Elegir revista y leer sus instrucciones para autores' }] },
      { n: 'Consentimiento', s: 1, p: 'consentimiento', t: [{ t: 'Obtener el consentimiento informado del paciente', d: 2 }, { t: 'Revisar que las imágenes no identifiquen al paciente' }] },
      { n: 'Revisión de la literatura', s: 1, p: 'literatura', t: [{ t: 'Buscar casos similares publicados', d: 3 }, { t: 'Armar tabla de casos previos', d: 2 }] },
      { n: 'Redacción', s: 2, p: 'redaccion', t: [{ t: 'Presentación del caso', d: 3 }, { t: 'Introducción y discusión', d: 4 }, { t: 'Figuras sin datos que identifiquen al paciente', d: 2 }, { t: 'Lista de verificación CARE' }] },
      { n: 'Revisión de coautores y envío', s: 1, p: 'envio', t: [{ t: 'Revisión por todos los coautores', d: 2 }, { t: 'Contribuciones de autores y conflictos de interés' }, { t: 'Carta al editor' }, { t: 'Enviar a la revista' }] },
    ],
  },
  {
    key: 'sc', name: 'Serie de casos', design: 'Serie de casos',
    when: 'Describir la experiencia del servicio con un procedimiento o padecimiento, sin grupo de comparación.',
    guideline: { name: 'PROCESS', url: EQ + 'process-guidelines/' },
    phases: [
      { n: 'Pregunta', s: 1, p: 'pregunta', t: [{ t: 'Definir la pregunta', d: 2 }, { t: 'Estimar cuántos casos hay disponibles', d: 2 }, { t: 'Elegir revista objetivo' }] },
      { n: 'Revisión de la literatura', s: 1, p: 'literatura', t: [{ t: 'Buscar series publicadas', d: 3 }, { t: 'Tabla de evidencia', d: 2 }] },
      { n: 'Diseño', s: 1, p: 'diseno', t: [{ t: 'Criterios de inclusión y exclusión', d: 2 }, { t: 'Definir variables a recolectar', d: 2 }] },
      { n: 'Protocolo', s: 1, p: 'protocolo', t: [{ t: 'Redactar el protocolo en el formato institucional', d: 5 }] },
      { n: 'Comités', s: 2, p: 'comite', t: [{ t: 'Someter a los comités de Investigación y de Ética en Investigación', d: 2 }, { t: 'Obtener el dictamen', d: 8 }] },
      { n: 'Recolección de datos', s: 3, p: 'recoleccion', t: [{ t: 'Diseñar la base de datos', d: 2 }, { t: 'Revisar expedientes', d: 10 }, { t: 'Verificar la captura', d: 3 }] },
      { n: 'Análisis', s: 1, p: 'analisis', t: [{ t: 'Estadística descriptiva', d: 3 }, { t: 'Tablas y figuras', d: 2 }] },
      { n: 'Redacción', s: 3, p: 'redaccion', t: [{ t: 'Métodos y resultados', d: 7 }, { t: 'Introducción y discusión', d: 8 }] },
      { n: 'Revisión de coautores y envío', s: 1, p: 'envio', t: [{ t: 'Revisión por todos los coautores', d: 3 }, { t: 'Carta al editor' }, { t: 'Enviar a la revista' }] },
    ],
  },
  {
    key: 'cr', name: 'Cohorte retrospectiva', design: 'Cohorte retrospectiva',
    when: 'Comparar desenlaces entre grupos con datos que ya existen en el expediente. El diseño más común en residencias quirúrgicas.',
    guideline: { name: 'STROBE y STROCSS', url: EQ + 'strobe/' },
    phases: [
      { n: 'Pregunta y factibilidad', s: 1, p: 'pregunta', t: [{ t: 'Definir la pregunta y el desenlace principal', d: 2 }, { t: 'Estimar el número de pacientes disponibles', d: 2 }] },
      { n: 'Revisión de la literatura', s: 1, p: 'literatura', t: [{ t: 'Búsqueda en PubMed', d: 3 }, { t: 'Tabla de evidencia y vacío de conocimiento', d: 2 }] },
      { n: 'Diseño', s: 1, p: 'diseno', t: [{ t: 'Criterios de selección y variables', d: 2 }, { t: 'Calcular el tamaño de muestra', d: 2 }, { t: 'Plan de análisis estadístico' }] },
      { n: 'Protocolo', s: 2, p: 'protocolo', t: [{ t: 'Redactar el protocolo en el formato institucional', d: 6 }, { t: 'Diseñar la hoja de recolección', d: 2 }] },
      { n: 'Comités de Investigación y de Ética en Investigación', s: 4, p: 'comite', t: [{ t: 'Someter el protocolo', d: 2 }, { t: 'Responder observaciones', d: 4 }, { t: 'Obtener el dictamen', d: 14 }] },
      { n: 'Recolección de datos', s: 4, p: 'recoleccion', t: [{ t: 'Armar la base de datos', d: 2 }, { t: 'Revisar expedientes', d: 15 }, { t: 'Doble captura del 10 % para control de calidad', d: 3 }] },
      { n: 'Análisis estadístico', s: 2, p: 'analisis', t: [{ t: 'Estadística descriptiva', d: 3 }, { t: 'Análisis bivariado', d: 3 }, { t: 'Análisis multivariado', d: 4 }] },
      { n: 'Redacción del manuscrito', s: 3, p: 'redaccion', t: [{ t: 'Métodos y resultados', d: 5 }, { t: 'Introducción y discusión', d: 5 }, { t: 'Tablas y figuras', d: 3 }, { t: 'Lista de verificación STROBE' }] },
      SUBMIT,
    ],
  },
  {
    key: 'pp', name: 'Estudio prospectivo', design: 'Cohorte prospectiva',
    when: 'Seguir pacientes desde hoy con un protocolo de medición propio. Da la mejor calidad de datos, pero toma meses.',
    guideline: { name: 'STROBE o CONSORT', url: EQ + 'strobe/' },
    phases: [
      { n: 'Pregunta y factibilidad', s: 1, p: 'pregunta', t: [{ t: 'Definir la pregunta y el desenlace principal', d: 2 }, { t: 'Estimar el volumen de pacientes', d: 2 }, { t: 'Revisar recursos y costos' }] },
      { n: 'Revisión de la literatura', s: 1, p: 'literatura', t: [{ t: 'Búsqueda en PubMed', d: 3 }, { t: 'Tabla de evidencia y vacío de conocimiento', d: 2 }] },
      { n: 'Diseño', s: 1, p: 'diseno', t: [{ t: 'Criterios de selección y variables', d: 2 }, { t: 'Calcular el tamaño de muestra', d: 2 }, { t: 'Plan de análisis estadístico' }] },
      { n: 'Protocolo', s: 3, p: 'protocolo', t: [{ t: 'Redactar el protocolo en el formato institucional', d: 7 }, { t: 'Diseñar la hoja de recolección', d: 3 }, { t: 'Carta de consentimiento informado', d: 3 }] },
      { n: 'Comités de Investigación y de Ética en Investigación', s: 6, p: 'comite', t: [{ t: 'Someter el protocolo', d: 2 }, { t: 'Responder observaciones', d: 6 }, { t: 'Obtener el dictamen', d: 22 }] },
      { n: 'Reclutamiento y seguimiento', s: 26, p: 'recoleccion', t: [{ t: 'Capacitar al equipo en la recolección', d: 3 }, { t: 'Reclutar pacientes', d: 117 }, { t: 'Revisión mensual de la base de datos', d: 10 }] },
      { n: 'Análisis estadístico', s: 3, p: 'analisis', t: [{ t: 'Depurar la base', d: 4 }, { t: 'Análisis principal', d: 6 }, { t: 'Análisis secundarios', d: 5 }] },
      { n: 'Redacción del manuscrito', s: 4, p: 'redaccion', t: [{ t: 'Métodos y resultados', d: 7 }, { t: 'Introducción y discusión', d: 7 }, { t: 'Tablas y figuras', d: 4 }, { t: 'Lista de verificación (STROBE o CONSORT)', d: 2 }] },
      { n: 'Revisión de coautores y envío', s: 2, p: 'envio', t: [{ t: 'Revisión por todos los coautores', d: 5 }, { t: 'Carta al editor' }, { t: 'Enviar a la revista' }] },
    ],
  },
  {
    key: 'ta', name: 'Tesis a artículo', design: 'Cohorte retrospectiva',
    when: 'Ya tienes una tesis terminada y quieres convertirla en publicación. Los datos y el dictamen ya existen.',
    phases: [
      { n: 'Revisión de la tesis', s: 1, p: 'pregunta', t: [{ t: 'Leer la tesis completa', d: 2 }, { t: 'Definir el mensaje principal del artículo' }, { t: 'Elegir revista y tipo de artículo' }, { t: 'Acordar autores y orden' }] },
      { n: 'Adaptar al formato de la revista', s: 2, p: 'redaccion', t: [{ t: 'Recortar al límite de palabras', d: 5 }, { t: 'Resumen estructurado', d: 2 }, { t: 'Seleccionar tablas y figuras', d: 3 }] },
      { n: 'Actualizar literatura y discusión', s: 1, p: 'literatura', t: [{ t: 'Buscar publicaciones recientes', d: 2 }, { t: 'Reescribir la discusión', d: 3 }] },
      { n: 'Traducción y corrección de estilo', s: 1, p: 'redaccion', t: [{ t: 'Traducir al inglés', d: 3 }, { t: 'Corrección de estilo', d: 2 }] },
      { n: 'Revisión de coautores y envío', s: 1, p: 'envio', t: [{ t: 'Revisión por todos los coautores', d: 2 }, { t: 'Carta al editor' }, { t: 'Enviar a la revista' }] },
    ],
  },
  {
    key: 'bd', name: 'Base de datos existente a artículo', design: 'Cohorte retrospectiva',
    when: 'El servicio ya tiene una base capturada y falta convertirla en una pregunta, un resumen y un artículo.',
    guideline: { name: 'STROBE', url: EQ + 'strobe/' },
    phases: [
      { n: 'Definir la pregunta', s: 1, p: 'pregunta', t: [{ t: 'Revisar qué variables tiene la base', d: 2 }, { t: 'Definir la pregunta y el desenlace', d: 2 }, { t: 'Verificar si requiere dictamen de los comités' }] },
      { n: 'Limpieza de la base', s: 2, p: 'recoleccion', t: [{ t: 'Depurar datos faltantes e inconsistentes', d: 7 }, { t: 'Diccionario de variables', d: 3 }] },
      { n: 'Análisis estadístico', s: 2, p: 'analisis', t: [{ t: 'Estadística descriptiva', d: 4 }, { t: 'Análisis principal', d: 6 }] },
      { n: 'Resumen para congreso', s: 1, p: 'redaccion', t: [{ t: 'Redactar el resumen', d: 4 }, { t: 'Enviar el resumen' }] },
      { n: 'Redacción del manuscrito', s: 3, p: 'redaccion', t: [{ t: 'Métodos y resultados', d: 5 }, { t: 'Introducción y discusión', d: 6 }, { t: 'Tablas y figuras', d: 4 }] },
      { n: 'Revisión de coautores y envío', s: 2, p: 'envio', t: [{ t: 'Revisión por todos los coautores', d: 6 }, { t: 'Carta al editor', d: 2 }, { t: 'Enviar a la revista', d: 2 }] },
    ],
  },
  {
    key: 'otro', name: 'Otro', design: '',
    when: 'Cualquier otro producto: capítulo de libro, video quirúrgico, guía local o ensayo clínico con plan propio.',
    phases: [
      { n: 'Planeación', s: 2, p: 'pregunta', t: [{ t: 'Definir objetivo y producto final', d: 5 }, { t: 'Definir equipo', d: 5 }] },
      { n: 'Desarrollo', s: 4, p: 'recoleccion', t: [{ t: 'Desarrollar el contenido', d: 20 }] },
      { n: 'Redacción', s: 3, p: 'redaccion', t: [{ t: 'Redactar el borrador completo', d: 15 }] },
      { n: 'Revisión de coautores y envío', s: 2, p: 'envio', t: [{ t: 'Revisión por todos los coautores', d: 8 }, { t: 'Enviar', d: 2 }] },
    ],
  },
]

export const studyType = (k: string | null | undefined) => STUDY_TYPES.find((s) => s.key === k)
export const typicalWeeks = (s: StudyType) => s.phases.reduce((a, p) => a + p.s, 0)

// Guía corta para aprender a hacer cada tarea. Las URL se vuelven enlaces.
export const GUIDE: Record<string, string> = {
  'Definir la pregunta PICO': 'Escribe en una línea Paciente o población, Intervención, Comparación y Outcome (desenlace). Revísala con los criterios FINER: factible, interesante, novedosa, ética y relevante. Si cabe en una oración clara, está lista.',
  'Buscar revisiones previas en PubMed, Cochrane y PROSPERO': 'Busca tu pregunta en PubMed con el filtro Systematic Review, en la Biblioteca Cochrane y en PROSPERO (registros en curso). Si ya existe una revisión de menos de 3 años con la misma pregunta, ajusta la población o el desenlace. https://www.crd.york.ac.uk/prospero/',
  'Definir equipo y orden de autores': 'Acuerda desde hoy quién hace qué y el orden de autoría según los criterios ICMJE. Regístralo en la pestaña Equipo y roles. https://www.icmje.org/recommendations/browse/roles-and-responsibilities/defining-the-role-of-authors-and-contributors.html',
  'Elegir revista objetivo': 'Elige 2 o 3 revistas que publiquen tu tipo de estudio, revisa su factor de impacto, tiempo de respuesta, cobro por publicación (APC) y que no sean depredadoras. Lee sus instrucciones para autores antes de escribir.',
  'Redactar el protocolo: criterios de inclusión y exclusión, desenlaces': 'Sigue la estructura PRISMA P: pregunta, criterios de elegibilidad, bases a consultar, desenlaces primario y secundarios, evaluación de sesgo y plan de síntesis. https://www.prisma-statement.org/protocols',
  'Diseñar la estrategia de búsqueda para cada base': 'Combina términos MeSH y palabras libres con OR dentro de cada concepto y AND entre conceptos. Prueba la estrategia en PubMed y adáptala a cada base. Guarda la cadena exacta y la fecha. https://www.ncbi.nlm.nih.gov/mesh/',
  'Registrar en PROSPERO': 'Registra antes de empezar el cribado. El formulario pide lo mismo que tu protocolo; guarda el número CRD para el manuscrito. https://www.crd.york.ac.uk/prospero/',
  'Correr la búsqueda en PubMed': 'Pega la estrategia, anota la fecha y el número de resultados y exporta en formato compatible con tu gestor (RIS o nbib).',
  'Correr la búsqueda en Web of Science': 'Adapta la sintaxis (TS= para tema), anota fecha y resultados y exporta en RIS.',
  'Correr la búsqueda en Scopus o ScienceDirect': 'Usa TITLE-ABS-KEY y la misma lógica de conceptos. Anota fecha y resultados y exporta en RIS.',
  'Correr la búsqueda en Cochrane o Embase si hay acceso': 'Busca ensayos en CENTRAL. Si el hospital tiene Embase, usa términos Emtree. Si no hay acceso, regístralo como limitación.',
  'Exportar todo al gestor de referencias': 'Junta todas las exportaciones en Zotero, Mendeley o Rayyan. Anota cuántos registros salieron de cada base para el diagrama PRISMA. https://www.rayyan.ai/',
  'Eliminar duplicados': 'Usa la detección de duplicados del gestor o de Rayyan y revisa a mano los dudosos. Anota cuántos quitaste.',
  'Cribado por dos revisores independientes': 'Dos personas leen título y resumen sin ver las decisiones del otro (modo ciego en Rayyan). Ante la duda, incluye para leer texto completo. Meta diaria: el total dividido entre los días de esta tarea.',
  'Resolver discrepancias con un tercer revisor': 'Una tercera persona decide los conflictos. Calcula el acuerdo entre revisores (kappa) para reportarlo.',
  'Conseguir los textos completos': 'Descarga los PDF por la biblioteca del hospital, Unpaywall o escribiendo al autor de correspondencia.',
  'Aplicar criterios y registrar el motivo de exclusión': 'Por cada artículo excluido anota un solo motivo principal (población, diseño, desenlace). Los necesitas para el diagrama PRISMA.',
  'Completar el diagrama de flujo PRISMA': 'Usa la plantilla oficial con los números de cada etapa. https://www.prisma-statement.org/prisma-2020-flow-diagram',
  'Diseñar la hoja de extracción y probarla con 3 artículos': 'Crea una hoja con autor, año, país, diseño, población, intervención, comparador y desenlaces. Pruébala con 3 artículos entre dos personas y ajusta lo que no quede claro.',
  'Vaciar los datos por pares': 'Dos personas extraen de forma independiente y comparan. Las diferencias se resuelven revisando el artículo juntos.',
  'Evaluar riesgo de sesgo (RoB 2, ROBINS-I o Newcastle Ottawa)': 'RoB 2 para ensayos aleatorizados, ROBINS-I o Newcastle Ottawa para observacionales. Hazlo por pares y resume en una figura de semáforo. https://www.riskofbias.info/',
  'Evaluar la certeza de la evidencia (GRADE)': 'Califica cada desenlace como alta, moderada, baja o muy baja considerando sesgo, inconsistencia, imprecisión, evidencia indirecta y sesgo de publicación. Arma la tabla de resumen de hallazgos. https://www.gradepro.org/',
  'Metaanálisis y gráficos de bosque': 'Usa efectos aleatorios cuando los estudios difieren en población o técnica. Reporta OR o RR para desenlaces binarios y diferencia de medias para continuos. R (paquete meta) o RevMan sirven.',
  'Heterogeneidad y análisis de sensibilidad': 'Reporta I cuadrada y tau cuadrada. Repite el análisis quitando estudios de alto riesgo de sesgo o uno por uno para ver si cambia la conclusión.',
  'Evaluar sesgo de publicación': 'Con 10 estudios o más, gráfico de embudo y prueba de Egger. Con menos, menciónalo como limitación.',
  'Síntesis narrativa por desenlace': 'Agrupa los estudios por desenlace y describe dirección y magnitud del efecto siguiendo SWiM. https://www.equator-network.org/reporting-guidelines/synthesis-without-meta-analysis-swim-in-systematic-reviews-reporting-guideline/',
  'Tablas de características de los estudios': 'Una fila por estudio: autor, año, país, diseño, n, población, intervención, desenlaces y riesgo de sesgo.',
  'Métodos y resultados': 'Empieza por aquí: es lo más concreto. Métodos en pasado y con detalle reproducible; resultados en el orden de tus tablas, sin interpretar.',
  'Introducción y discusión': 'Introducción en 3 párrafos: qué se sabe, qué falta, tu objetivo. Discusión: hallazgo principal, comparación con la literatura, fortalezas y limitaciones, implicaciones para la práctica.',
  'Tablas y figuras': 'Tabla 1 con características basales, tabla 2 con desenlaces. Que se entiendan sin leer el texto. Revisa el límite de la revista.',
  'Lista de verificación PRISMA 2020': 'Llena la lista y anota la página de cada punto; muchas revistas la piden al enviar. https://www.prisma-statement.org/prisma-2020-checklist',
  'Revisión por todos los coautores': 'Comparte el documento con permisos de comentario y una fecha límite clara. Integra cambios y confirma que todos aprueban la versión final.',
  'Ajustar al formato de la revista': 'Revisa límite de palabras, formato del resumen, estilo de referencias (Vancouver casi siempre) y número de tablas y figuras.',
  'Carta al editor': 'Una página: título, tipo de artículo, por qué es relevante para los lectores de esa revista, declaración de originalidad y conflictos de interés.',
  'Enviar a la revista': 'Sube manuscrito, figuras, lista de verificación y carta. Registra el envío en la pestaña Envíos para darle seguimiento.',
  'Obtener el consentimiento informado del paciente': 'Usa el formato de consentimiento para publicación de la revista o del hospital. Sin firma no se publica.',
  'Reunir expediente, imágenes y estudios': 'Junta cronología, laboratorios, imagen y fotos transoperatorias. Retira nombre, fechas exactas y cualquier dato que identifique al paciente.',
  'Elegir revista y leer sus instrucciones para autores': 'Busca revistas que acepten reportes de caso (no todas lo hacen) y revisa límite de palabras y número de figuras.',
  'Buscar casos similares publicados': 'Busca en PubMed el diagnóstico y el procedimiento. Anota cuántos casos existen; eso define qué tan raro es el tuyo.',
  'Armar tabla de casos previos': 'Una fila por caso publicado: autor, año, edad, sexo, presentación, tratamiento y desenlace.',
  'Presentación del caso': 'Cronológica, con datos objetivos, sin nombre ni fechas exactas. Sigue el orden de la lista CARE.',
  'Figuras sin datos que identifiquen al paciente': 'Recorta nombres, números de expediente y fechas de las imágenes. Agrega flechas y pies de figura claros.',
  'Lista de verificación CARE': 'Llena la lista CARE e inclúyela al enviar. https://www.care-statement.org/checklist',
  'Contribuciones de autores y conflictos de interés': 'Describe qué hizo cada autor (taxonomía CRediT) y llena el formato de conflictos de interés ICMJE.',
  'Definir la pregunta y los criterios de inclusión': 'Define con precisión qué pacientes entran (diagnóstico, procedimiento, periodo) y cuáles no. Los criterios deben poder aplicarse leyendo el expediente.',
  'Estimar cuántos casos hay disponibles': 'Pide al archivo o a la libreta de quirófano el número de casos en el periodo. Si son pocos, amplía el periodo.',
  'Redactar el protocolo en el formato institucional': 'Usa el formato del Comité de Investigación del hospital: antecedentes, planteamiento, justificación, objetivos, hipótesis, material y métodos, variables, análisis, aspectos éticos y cronograma. El asesor puede revisar cada sección.',
  'Someter a los comités de Investigación y de Ética en Investigación': 'Entrega el protocolo, carta de sometimiento, currículum de los investigadores y formato de consentimiento o su dispensa. Anota la fecha de recepción.',
  'Obtener el dictamen': 'Da seguimiento cada semana con la secretaría del comité. No recolectes datos antes del dictamen aprobatorio.',
  'Diseñar la base de datos': 'Captura en la pestaña Base de datos: cada variable con su tipo y definición operacional. Usa folio, nunca nombre ni expediente.',
  'Revisar expedientes': 'Captura por folio en la plataforma. Meta diaria: el total de expedientes dividido entre los días de esta tarea. Anota dudas para resolverlas en equipo.',
  'Verificar la captura': 'Revisa campos obligatorios vacíos, valores imposibles y fechas incoherentes antes de analizar.',
  'Estadística descriptiva': 'Variables continuas con media y desviación estándar o mediana y rango intercuartil según su distribución; categóricas con frecuencia y porcentaje.',
  'Definir la pregunta y el desenlace principal': 'Elige un solo desenlace principal, medible en el expediente (por ejemplo, complicación Clavien Dindo III o mayor a 30 días).',
  'Estimar el número de pacientes disponibles': 'Consulta la libreta de quirófano o el archivo para saber cuántos pacientes hay por año y confirma que alcanzan para la muestra.',
  'Definir variables a recolectar': 'Agrega variables en la pestaña Variables: exposición, desenlaces y posibles confusores. Menos es más: solo las que vas a analizar.',
  'Calcular el tamaño de muestra': 'Usa la calculadora en Asesor, Herramientas. Necesitas la proporción esperada en cada grupo, alfa de 0.05 y poder de 80 %.',
  'Diseñar la hoja de recolección': 'Las variables de la plataforma generan la hoja automáticamente. Escribe la definición operacional de cada una.',
  'Someter el protocolo': 'Entrega el protocolo completo al Comité de Investigación y al Comité de Ética en Investigación. Anota la fecha de recepción.',
  'Responder observaciones': 'Responde punto por punto en una carta y marca en el protocolo los cambios realizados.',
  'Armar la base de datos': 'Revisa que las variables de la plataforma correspondan al protocolo aprobado antes de capturar.',
  'Doble captura del 10 % para control de calidad': 'Otra persona vuelve a capturar 1 de cada 10 folios y se comparan. Si hay muchas diferencias, revisa las definiciones.',
  'Análisis bivariado': 'Compara grupos con chi cuadrada o exacta de Fisher (categóricas) y t de Student o U de Mann Whitney (continuas).',
  'Análisis multivariado': 'Regresión logística para desenlaces binarios, ajustando por confusores definidos antes de analizar. Regla práctica: 10 eventos por variable.',
  'Lista de verificación STROBE': 'Llena la lista STROBE y, si es cirugía, STROCSS. https://www.strobe-statement.org/checklists/',
  'Estimar el volumen de pacientes': 'Calcula cuántos pacientes elegibles ves por mes y cuántos aceptarían participar.',
  'Revisar recursos y costos': 'Lista estudios extra, insumos y tiempo del equipo que necesita el estudio y quién los cubre.',
  'Carta de consentimiento informado': 'Usa el formato del Comité de Ética en Investigación con lenguaje claro, riesgos, beneficios y derecho a retirarse.',
  'Capacitar al equipo en la recolección': 'Reúne al equipo, explica cada variable y practiquen con 2 pacientes ficticios.',
  'Reclutar pacientes': 'Registra cada paciente por folio en la plataforma. Revisa semanalmente cuántos llevas contra la muestra meta.',
  'Revisión mensual de la base de datos': 'Cada mes revisa faltantes, pérdidas al seguimiento y velocidad de reclutamiento.',
  'Depurar la base': 'Revisa faltantes, valores atípicos y errores de captura antes de analizar. Documenta cada cambio.',
  'Análisis principal': 'Corre el análisis definido en el protocolo para el desenlace principal, sin cambiarlo después de ver los datos.',
  'Análisis secundarios': 'Desenlaces secundarios y subgrupos planeados. Señala que son exploratorios.',
  'Lista de verificación (STROBE o CONSORT)': 'STROBE para observacionales, CONSORT para ensayos aleatorizados. https://www.equator-network.org/',
  'Leer la tesis completa': 'Lee con ojos de revisor: ¿cuál es el hallazgo más fuerte y qué sobra?',
  'Definir el mensaje principal del artículo': 'Escribe en una oración lo que el lector debe recordar. Todo lo demás gira alrededor de eso.',
  'Elegir revista y tipo de artículo': 'Artículo original, comunicación breve o carta. Ajusta la extensión al tipo.',
  'Acordar autores y orden': 'Incluye a quien cumple criterios ICMJE, no solo a quien firmó la tesis.',
  'Recortar al límite de palabras': 'Una tesis tiene 3 a 5 veces la extensión de un artículo: deja solo lo que sostiene el mensaje principal.',
  'Resumen estructurado': 'Antecedentes, objetivo, métodos, resultados con cifras e intervalos de confianza, y conclusión.',
  'Seleccionar tablas y figuras': 'Elige las 2 a 4 que cuentan la historia.',
  'Buscar publicaciones recientes': 'Actualiza la búsqueda a los últimos 2 años para que la discusión esté vigente.',
  'Reescribir la discusión': 'Breve, centrada en tu hallazgo y su comparación con lo publicado.',
  'Traducir al inglés': 'Traduce por secciones y revisa la terminología quirúrgica. El asesor puede ayudarte a pulirla.',
  'Corrección de estilo': 'Lee en voz alta, elimina repeticiones y revisa tiempos verbales.',
  'Revisar qué variables tiene la base': 'Haz una lista de variables y su porcentaje de datos faltantes. De ahí salen las preguntas posibles.',
  'Definir la pregunta y el desenlace': 'Elige la pregunta que la base contesta mejor, con un desenlace principal.',
  'Verificar si requiere dictamen de los comités': 'Usar datos ya capturados también requiere aprobación o dispensa del comité. Pregunta antes de analizar.',
  'Depurar datos faltantes e inconsistentes': 'Marca faltantes, corrige errores de captura y documenta cada decisión.',
  'Diccionario de variables': 'Una tabla con nombre, definición, unidad y valores posibles de cada variable.',
  'Redactar el resumen': 'Sigue el formato y límite de palabras del congreso: antecedentes, objetivo, métodos, resultados con cifras y conclusión.',
  'Enviar el resumen': 'Envía antes del cierre y registra el envío en la pestaña Envíos con su número de resumen.',
  'Definir objetivo y producto final': 'Escribe qué entregas, dónde se publica o presenta y para cuándo.',
  'Definir equipo': 'Acuerda quién hace qué y regístralo en Equipo y roles.',
  'Desarrollar el contenido': 'Avanza por partes y comparte avances con el equipo cada semana.',
  'Redactar el borrador completo': 'Escribe primero sin corregir; edita al final.',
  'Enviar': 'Envía y registra el envío en la pestaña Envíos.',
}

export const guideFor = (title: string) => GUIDE[title] ?? ''

export interface PlanStep { title: string; days?: number; guide?: string }
export interface PlanPhase { name: string; weeks: number; phase: ProjectPhase; steps: PlanStep[]; assignee: string | 'rotar' | null }

export function phasesFromType(key: StudyKey, assignee: string | 'rotar' | null = null): PlanPhase[] {
  const s = studyType(key) ?? STUDY_TYPES[STUDY_TYPES.length - 1]
  return s.phases.map((p) => ({
    name: p.n, weeks: p.s, phase: p.p, assignee,
    steps: p.t.map((t) => ({ title: t.t, days: t.d ?? 1, guide: guideFor(t.t) })),
  }))
}

// Días de trabajo ------------------------------------------------------------------

export function workdays(start: string, end: string, weekends: boolean) {
  const out: string[] = []
  let d = parseDate(start)
  const e = parseDate(end)
  while (d <= e) {
    const w = d.getDay()
    if (weekends || (w !== 0 && w !== 6)) out.push(isoDate(d))
    d = addDays(d, 1)
  }
  return out
}

export function typicalDays(phases: PlanPhase[], weekends: boolean) {
  return phases.reduce((a, p) => a + p.weeks, 0) * (weekends ? 7 : 5)
}

/** Fecha de fin si se sigue el ritmo típico de la plantilla. */
export function typicalEnd(start: string, phases: PlanPhase[], weekends: boolean) {
  const need = typicalDays(phases, weekends)
  let d = parseDate(start), n = 0
  while (true) {
    const w = d.getDay()
    if (weekends || (w !== 0 && w !== 6)) { n++; if (n >= need) return isoDate(d) }
    d = addDays(d, 1)
  }
}

export interface DraftTask {
  title: string
  description: string
  guide: string
  phase: ProjectPhase
  phaseName: string
  start_date: string
  due_date: string
  assignee_id: string | null
  position: number
}

/**
 * Reparte las tareas en los días disponibles. Cada tarea ocupa una parte
 * proporcional a sus días de trabajo; si dura 7 días o menos se divide en
 * pendientes diarios y si dura más, en bloques semanales.
 */
export function buildRoadmap(phases: PlanPhase[], opts: { start: string; end: string; weekends: boolean; team: string[] }): DraftTask[] {
  const days = workdays(opts.start, opts.end, opts.weekends)
  if (!days.length) return []
  const items: { ph: PlanPhase; st: PlanStep; w: number }[] = []
  for (const ph of phases) {
    const sum = ph.steps.reduce((a, s) => a + (s.days ?? 1), 0) || 1
    for (const st of ph.steps) items.push({ ph, st, w: (Math.max(ph.weeks, 0.2) * (st.days ?? 1)) / sum })
  }
  const total = items.reduce((a, i) => a + i.w, 0) || 1
  const perWeek = opts.weekends ? 7 : 5
  const out: DraftTask[] = []
  const rot = new Map<PlanPhase, number>()
  let acc = 0
  for (const it of items) {
    const a = Math.floor((acc / total) * days.length)
    acc += it.w
    const b = Math.max(a, Math.ceil((acc / total) * days.length) - 1)
    const span = days.slice(a, Math.min(b, days.length - 1) + 1)
    let assignee: string | null = null
    if (it.ph.assignee === 'rotar') {
      const i = rot.get(it.ph) ?? 0
      assignee = opts.team.length ? opts.team[i % opts.team.length] : null
      rot.set(it.ph, i + 1)
    } else assignee = it.ph.assignee
    const guide = it.st.guide ?? guideFor(it.st.title)
    const chunks: string[][] = []
    if (span.length <= 7) span.forEach((d) => chunks.push([d]))
    else for (let i = 0; i < span.length; i += perWeek) chunks.push(span.slice(i, i + perWeek))
    chunks.forEach((c, k) => {
      const n = chunks.length
      const unit = span.length <= 7 ? 'día' : 'semana'
      const pct = Math.round(((k + 1) / n) * 100)
      out.push({
        title: n > 1 ? `${it.st.title} (${unit} ${k + 1} de ${n})` : it.st.title,
        description: n > 1 ? `Meta: llevar el ${pct} % de esta tarea al terminar ${unit === 'día' ? 'el día' : 'la semana'}` : '',
        guide,
        phase: it.ph.phase,
        phaseName: it.ph.name,
        start_date: c[0],
        due_date: c[c.length - 1],
        assignee_id: assignee,
        position: out.length,
      })
    })
  }
  return out
}

/** Redistribuye las tareas pendientes entre hoy y la fecha meta conservando su orden y peso. */
export function reschedule(pending: Task[], end: string, weekends: boolean) {
  const start = isoDate(today())
  const days = workdays(start, end, weekends)
  if (!days.length || !pending.length) return []
  const sorted = [...pending].sort((a, b) => a.due_date.localeCompare(b.due_date) || a.position - b.position)
  const weight = (t: Task) => Math.max(1, workdays(t.start_date ?? t.due_date, t.due_date, weekends).length)
  const total = sorted.reduce((a, t) => a + weight(t), 0)
  let acc = 0
  return sorted.map((t) => {
    const a = Math.floor((acc / total) * days.length)
    acc += weight(t)
    const b = Math.max(a, Math.ceil((acc / total) * days.length) - 1)
    return { id: t.id, start_date: days[Math.min(a, days.length - 1)], due_date: days[Math.min(b, days.length - 1)] }
  })
}

/** Etapa en la que va el proyecto según sus tareas: la primera de la ruta con pendientes. */
export function currentPhaseFromTasks(tasks: Task[], route: ProjectPhase[]): ProjectPhase | null {
  const withPhase = tasks.filter((t) => t.phase)
  if (!withPhase.length) return null
  for (const p of route) {
    if (withPhase.some((t) => t.phase === p && !t.done_at)) return p
  }
  return null
}

// Plan de congresos: hitos internos contados hacia atrás desde el cierre.
export const MILESTONES: { key: string; label: string; offset: number; hint: string }[] = [
  { key: 'plan', label: 'Arrancar planeación', offset: -90, hint: 'Definir qué trabajos se mandan, quién los escribe y con qué datos' },
  { key: 'borrador', label: 'Primer borrador', offset: -30, hint: 'Resumen completo para revisar' },
  { key: 'revision', label: 'Entrega para revisión', offset: -14, hint: 'Revisión en equipo y con el asesor' },
  { key: 'envio', label: 'Enviar', offset: -3, hint: 'Envío final con margen' },
  { key: 'cierre', label: 'Cierre de la convocatoria', offset: 0, hint: '' },
]

export function milestones(deadline: string | null) {
  if (!deadline) return []
  return MILESTONES.map((m) => ({ ...m, date: isoDate(addDays(parseDate(deadline), m.offset)) }))
}

/** Aplica las tareas adaptadas por el asesor sobre las fases de la plantilla. */
export function phasesFromProposal(key: StudyKey, proposal: { phases?: { name: string; steps: { title: string; days: number; guide: string }[] }[] } | null, assignee: string | 'rotar' | null) {
  const base = phasesFromType(key, assignee)
  if (!proposal?.phases?.length) return base
  return base.map((p, i) => {
    const ai = proposal.phases!.find((x) => x.name.trim().toLowerCase() === p.name.toLowerCase()) ?? proposal.phases![i]
    const steps = (ai?.steps ?? []).filter((s) => s.title?.trim()).slice(0, 8)
    if (!steps.length) return p
    return { ...p, steps: steps.map((s) => ({ title: s.title.trim().slice(0, 160), days: Math.min(60, Math.max(1, Math.round(Number(s.days) || 1))), guide: (s.guide ?? '').slice(0, 1200) })) }
  })
}
