export type Role = 'residente' | 'coordinador' | 'admin'
export type Gender = 'femenino' | 'masculino' | 'no_binario' | 'prefiero_no_decir'
export type ProjectStatus = 'abierto' | 'en_curso' | 'cerrado'
export type MemberStatus = 'invitado' | 'solicitado' | 'aceptado' | 'rechazado'
export type ProjectPhase = 'pregunta' | 'literatura' | 'diseno' | 'protocolo' | 'comite' | 'recoleccion' | 'analisis' | 'redaccion' | 'envio' | 'publicado' | 'caso' | 'consentimiento'
export type AgendaCategory = 'investigacion' | 'clase' | 'evolucion' | 'dia' | 'guardia'
export type EventKind = 'clase' | 'sesion' | 'guardia' | 'examen' | 'investigacion' | 'reunion' | 'otro'
export type VariableType = 'texto' | 'numero' | 'entero' | 'fecha' | 'si_no' | 'opcion' | 'multiple'

export interface Specialty { id: number; name: string; parent_id: number | null; position: number }

export interface Profile {
  id: string
  full_name: string
  gender: Gender | null
  birth_date: string | null
  specialty_id: number | null
  subspecialty_id: number | null
  residency_year: number | null
  role: Role
  congress_subspecialties: number[]
  phone?: string | null
  last_seen_at?: string | null
  follow_frequency?: 'semanal' | 'diario'
  /** Meta diaria de estudio en minutos (migración 13). */
  daily_goal_minutes?: number
  new_cards_per_day?: number
  drive_folder_id?: string | null
  created_at: string
}

export interface Congress {
  id: string
  name: string
  acronym: string | null
  society: string | null
  specialty_id: number | null
  city: string | null
  country: string | null
  start_date: string | null
  end_date: string | null
  abstract_deadline: string | null
  url: string | null
  confirmed: boolean
  created_by?: string | null
}

export interface ResearchCall {
  id: string
  title: string
  kind: 'convocatoria' | 'beca' | 'premio' | 'concurso' | 'curso' | 'otro'
  organizer: string | null
  deadline: string
  event_date: string | null
  url: string | null
  notes: string
  program_id: string | null
  specialty_id: number | null
  created_by: string | null
  created_at: string
}

export interface ReadingQuestion { stem: string; options: string[]; answer_index: number; explanation: string; page: number }
export interface ReadingStep { title: string; prompt: string; guide: string; page: number }
export interface ReadingApplication { prompt: string; guide: string }
export interface Reading {
  id: string
  program_id: string
  title: string
  authors: string
  journal: string
  year: number | null
  doi: string | null
  pmid: string | null
  url: string | null
  pdf_path: string | null
  pages: number | null
  design: string
  note: string
  due_date: string
  status: 'borrador' | 'publicada'
  questions: ReadingQuestion[]
  appraisal: ReadingStep[]
  application: ReadingApplication[]
  published_at: string | null
  created_by: string | null
  created_at: string
}
export interface ReadingProgress {
  reading_id: string
  user_id: string
  max_page: number
  pct: number
  started_at: string
  read_at: string | null
  answers: Record<string, number>
  appraisal: Record<string, string>
  application: Record<string, string>
  key_points: string[]
  completed_at: string | null
  updated_at: string
}
export interface ReadingDoubt { id: string; reading_id: string; page: number | null; question: string; answer: string; pages: number[]; created_at: string }

export interface ResearchTemplate {
  id: string
  program_id: string | null
  stage: ProjectPhase | null
  title: string
  url: string
  notes: string
  created_by: string | null
  created_at: string
}

export interface OverviewRow {
  id: string
  title: string
  study_type: string | null
  phase: ProjectPhase
  status: ProjectStatus
  color: string | null
  blocker: string | null
  created_at: string
  last_activity_at: string | null
  stall_weeks: number | null
  target_date: string | null
  admin_nudged_at: string | null
  tasks_total: number
  tasks_done: number
  tasks_overdue: number
  records: number
  team: { id: string; name: string; order: number | null; role: string | null }[]
  submission: string | null
}

export interface PortfolioItem {
  id: string
  user_id: string
  kind: 'publicacion' | 'presentacion' | 'capitulo' | 'premio' | 'curso' | 'otro'
  title: string
  authors: string
  venue: string
  year: number | null
  doi: string | null
  url: string | null
  notes: string
  created_at: string
}

export interface Project {
  id: string
  title: string
  summary: string
  design: string | null
  specialty_id: number | null
  congress_id: string | null
  target_n: number | null
  status: ProjectStatus
  phase: ProjectPhase
  color: string | null
  drive_folder_id: string | null
  drive_folder_url: string | null
  study_type?: string | null
  start_date?: string | null
  target_date?: string | null
  blocker?: string | null
  follow_up_weeks?: number | null
  stall_weeks?: number | null
  last_activity_at?: string
  question?: string | null
  ref_style?: string | null
  created_by: string | null
  created_at: string
}

export interface Member {
  project_id: string
  user_id: string
  status: MemberStatus
  role: string | null
  author_order: number | null
  created_at: string
  responded_at: string | null
}

export interface ExternalAuthor {
  id: string
  project_id: string
  full_name: string
  affiliation: string | null
  role: string | null
  author_order: number | null
  phone?: string | null
}

export interface Variable {
  id: string
  project_id: string
  key: string
  label: string
  type: VariableType
  options: string[]
  unit: string | null
  required: boolean
  position: number
}

export interface Task {
  id: string
  project_id: string
  title: string
  description: string
  due_date: string
  assignee_id: string | null
  position: number
  color: string | null
  created_by?: string | null
  phase?: ProjectPhase | null
  start_date?: string | null
  guide?: string
  done_at: string | null
  done_by?: string | null
  created_at?: string
}

export interface RecordRow {
  id: string
  project_id: string
  folio: string
  data: Record<string, unknown>
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface AgendaItem {
  id: string
  user_id: string
  category: AgendaCategory
  title: string
  notes: string
  due_date: string | null
  due_time: string | null
  done_at: string | null
  assigned_by?: string | null
  created_at: string
}

export interface Group { id: string; name: string; description: string; created_at: string }
export interface GroupMember { group_id: string; user_id: string }

export interface CalendarEvent {
  id: string
  group_id: string | null
  title: string
  description: string
  kind: EventKind
  event_date: string
  start_time: string | null
  end_time: string | null
  location: string | null
  created_by: string | null
}

export interface ProjectMessage { id: string; project_id: string; user_id: string | null; body: string; created_at: string }

export interface AdvisorThread { id: string; user_id: string; project_id: string | null; title: string; created_at: string; updated_at: string; stage?: string | null; kind?: 'libre' | 'atorado' | 'revision' | 'literatura' }
export interface AdvisorMessage { id: string; thread_id: string; role: 'user' | 'assistant'; content: string; author_id: string | null; created_at: string }

export type DocumentKind = 'carpeta' | 'documento' | 'hoja' | 'presentacion' | 'pdf' | 'enlace'
export interface ProjectDocument {
  id: string
  project_id: string
  title: string
  url: string
  kind: DocumentKind
  google_id: string | null
  created_by: string | null
  created_at: string
}

export type NoteKind = 'urgencias' | 'ingreso' | 'evolucion' | 'operatoria'
export interface Patient {
  id: string
  user_id: string
  group_id: string | null
  full_name: string
  ish: string | null
  bed: string | null
  age: number | null
  sex: 'F' | 'M' | null
  admission_date: string | null
  diagnosis: string
  status: 'activo' | 'egresado'
  discharge_date: string | null
  created_at: string
  updated_at: string
}
export interface ClinicalNote {
  id: string
  patient_id: string
  kind: NoteKind
  note_date: string
  input: string
  images: number
  content: string
  created_by: string | null
  created_at: string
  updated_at: string
}

export interface Nudge {
  id: string
  project_id: string
  to_user: string | null
  to_external: string | null
  tone: string
  sent_by: string | null
  sent_at: string
}

export type SubmissionStatus = 'Por enviar' | 'Enviado' | 'En revisión editorial' | 'En revisión por pares' | 'Cambios mayores' | 'Cambios menores' | 'Aceptado' | 'Rechazado' | 'Publicado' | 'Presentado'
export interface Submission {
  id: string
  project_id: string
  kind: 'revista' | 'congreso'
  venue: string
  congress_id: string | null
  status: SubmissionStatus
  submitted_on: string | null
  status_date: string | null
  response_due: string | null
  external_id: string | null
  alternatives: string | null
  format: 'Cartel' | 'Oral' | 'Video' | null
  event_date: string | null
  url: string | null
  notes: string
  history: { status: string; date: string }[]
  created_by: string | null
  created_at: string
}

export interface IdeaProposal {
  title?: string
  question: string
  design: string
  study_type: string
  feasibility: string
  risks: string[]
  first_steps: string[]
  learn: string[]
  phases?: { name: string; steps: { title: string; days: number; guide: string }[] }[]
}
export interface Idea {
  id: string
  user_id: string
  title: string
  description: string
  status: 'nueva' | 'evaluando' | 'convertida' | 'descartada'
  shared: boolean
  proposal: IdeaProposal | null
  project_id: string | null
  created_at: string
  kind: 'idea' | 'caso' | 'pregunta'
  topic: string | null
  study_kind: string | null
}

export interface IdeaMember {
  idea_id: string
  user_id: string
  status: 'solicitado' | 'aceptado'
  author_order: number | null
  role: string | null
  note: string
  created_at: string
}

export interface CongressPlan { user_id: string; congress_id: string; decision: 'por_decidir' | 'si' | 'no' }

export interface Contact { user_id: string; full_name: string; phone: string | null; residency_year: number | null; role: Role }

export interface Program {
  id: string
  name: string
  description: string
  specialty_id: number | null
  start_date: string | null
  end_date: string | null
  open: boolean
  self_coordinator?: boolean
  duration_years?: number
  created_by: string | null
  created_at: string
}

export interface ProgramMember {
  program_id: string
  user_id: string
  role: 'admin' | 'integrante'
  status: 'aceptado' | 'solicitado'
  joined_at: string
  designated_at?: string | null
  designated_by?: string | null
  wants_classes?: boolean | null
  graduated_at?: string | null
}

export interface ProgramAvailability {
  id: string
  program_id: string
  user_id: string
  kind: 'rotacion' | 'vacaciones' | 'disponible' | 'otro'
  start_date: string
  end_date: string
  place: string
  notes: string
  created_at: string
}

export interface ProgramClass {
  id: string
  program_id: string
  class_date: string
  start_time: string | null
  end_time: string | null
  title: string
  doctor: string
  place: string
  presenter_id: string | null
  created_by: string | null
  created_at: string
}

export interface DirectMessage {
  id: string
  sender_id: string
  recipient_id: string
  body: string
  created_at: string
  read_at: string | null
}

export interface Activity {
  id: number
  user_id: string
  kind: 'tarea' | 'registro' | 'envio' | 'estudio' | 'evaluacion' | 'mensaje' | 'tiempo'
  detail: string
  n: number
  project_id: string | null
  created_at: string
}

export interface SharedDoc {
  id: string
  user_id: string
  program_id: string | null
  title: string
  url: string
  kind: 'carpeta' | 'documento' | 'hoja' | 'presentacion' | 'pdf' | 'enlace'
  google_id: string | null
  created_at: string
}

export interface StudyPlan {
  id: string
  user_id: string
  program_id: string | null
  title: string
  description: string
  start_date: string | null
  end_date: string | null
  source_text: string
  copied_from?: string | null
  copied_at?: string | null
  created_at: string
}

export interface PlanShare {
  id: string
  kind: 'envio' | 'solicitud'
  plan_id: string | null
  from_user: string
  to_user: string
  message: string
  status: 'pendiente' | 'aceptada' | 'rechazada'
  copy_plan_id: string | null
  created_at: string
  answered_at: string | null
}

export interface PlanPreview { title: string; description: string; start_date: string | null; end_date: string | null; topics: number; subtopics: number; months: number; sample: string[] }

export interface StudyTopic {
  id: string
  plan_id: string
  parent_id: string | null
  month: string | null
  title: string
  summary: string
  guide: string
  position: number
}

export interface StudySource {
  id: string
  user_id: string
  plan_id: string | null
  topic_id: string | null
  title: string
  kind: 'pdf' | 'docx' | 'pptx' | 'imagen' | 'texto' | 'web'
  pages: number | null
  chars: number | null
  /** Verificación por IA (migración 12); ausente si no se ha aplicado. */
  verify_status?: 'pendiente' | 'verificada' | 'parcial' | 'dudosa'
  verify_note?: string
  verify_meta?: { work?: string; authors?: string[]; year?: string; publisher?: string; edition?: string; identifier?: string; url?: string; relevance?: string }
  verified_at?: string | null
  drive_file_id?: string | null
  drive_url?: string | null
  created_at: string
}

export interface Flashcard {
  id: string
  user_id: string
  plan_id: string | null
  topic_id: string | null
  front: string
  back: string
  source: string
  ease: number
  interval_days: number
  reps: number
  lapses: number
  due: string
  suspended: boolean
  created_at: string
  level: number
  diagram: string
  source_id: string | null
  stability: number | null
  memory_difficulty: number | null
  last_review: string | null
}

export interface QuizQuestion {
  type: 'mcq' | 'open'
  topic: string
  stem: string
  options: string[]
  answer_index: number
  explanation: string
  model_answer: string
  rubric: string
  /** Fuente que sustenta la respuesta (título y página, o guía y año). */
  citation?: string
  /** Diagrama en sintaxis Mermaid que acompaña la explicación (vacío si no ayuda). */
  diagram?: string
}

export interface Quiz {
  id: string
  user_id: string
  plan_id: string
  topic_id: string | null
  title: string
  kind: 'practica' | 'mensual' | 'final'
  month: string | null
  shared: boolean
  questions: QuizQuestion[]
  created_at: string
}

export interface QuizAttempt {
  id: string
  quiz_id: string
  user_id: string
  answers: (number | string | null)[]
  feedback: { score: number; feedback: string; citation?: string }[]
  score: number | null
  created_at: string
}

export interface Slide { title: string; bullets: string[]; notes: string }

export interface Presentation {
  id: string
  user_id: string
  topic_id: string
  title: string
  shared: boolean
  slides: Slide[]
  sources: { title: string; url: string }[]
  created_at: string
}

export type VideoStatus = 'pendiente' | 'revision' | 'correcciones' | 'aprobado' | 'publicado'

export interface ClassVideo {
  class_id: string
  program_id: string
  presenter_id: string | null
  status: VideoStatus
  version: number
  published_url: string | null
  published_at: string | null
  decided_by: string | null
  decided_at: string | null
  feedback: string
  coauthor_id: string | null
  coauthor_name: string | null
  updated_at: string
}

export interface ClassVideoVersion {
  id: string
  class_id: string
  version: number
  url: string
  note: string
  minutes: number | null
  uploaded_by: string | null
  created_at: string
  decision: 'correcciones' | 'aprobado' | null
  feedback: string
  decided_by: string | null
  decided_at: string | null
}

export type CriterionKey = 'cobertura' | 'precision' | 'evidencia' | 'claridad' | 'duracion' | 'tecnica'
export interface ClassReviewReport {
  objectives: string[]
  criteria: { key: CriterionKey; score: number; justification: string }[]
  errors: { time: string; text: string; correction: string }[]
  comments: { time: string; kind: 'fortaleza' | 'mejora' | 'error' | 'tecnica'; text: string; suggestion: string }[]
  summary: string
  cited?: { url: string; title: string }[]
}
export interface ClassVideoReview {
  version_id: string
  class_id: string
  program_id: string
  transcript: { t: number; text: string }[]
  duration_s: number | null
  audio: { loudness_db?: number | null; silence_pct?: number; clipping_pct?: number }
  report: ClassReviewReport
  score: number | null
  requested_by: string | null
  created_at: string
  updated_at: string
}
export interface ClassVideoComment {
  id: string
  version_id: string
  class_id: string
  at_seconds: number | null
  body: string
  from_ai: boolean
  created_by: string | null
  created_at: string
}

export type ExamStatus = 'borrador' | 'abierto' | 'cerrado'
export interface Exam {
  id: string
  program_id: string
  kind: 'clase' | 'mensual'
  class_id: string | null
  month: string | null
  title: string
  status: ExamStatus
  n_questions: number
  fast_s: number
  slow_s: number
  mode: 'bono' | 'competencia'
  opened_at: string | null
  closed_at: string | null
  created_by: string | null
  created_at: string
}
export interface ExamQuestion {
  id: string
  exam_id: string
  objective_idx: number
  objective: string
  kind: 'opcion' | 'corta'
  stem: string
  options: string[]
  answer_index: number | null
  accepted: string[]
  explanation: string
  difficulty: 1 | 2 | 3
  source_class: string | null
  active: boolean
}
export interface ExamAttempt { id: string; exam_id: string; user_id: string; current: number; started_at: string; finished_at: string | null; focus_events: number; questions: unknown[] }
/** Pregunta en curso, tal como la entrega exam_next (sin la respuesta). */
export interface ExamLive { done: boolean; idx: number; total: number; kind: 'opcion' | 'corta'; stem: string; options: string[]; elapsed_ms: number; fast_s: number; slow_s: number }
export interface ExamResultItem { idx: number; stem: string; kind: 'opcion' | 'corta'; correct: boolean; ms: number | null; points: number; answer: string | null; right: string | null; explanation: string; objective: string }
export interface ExamMyResult { finished: boolean; closed?: boolean; current?: number; total?: number; score?: number; correct?: number; n?: number; total_ms?: number; mode?: 'bono' | 'competencia'; fast_s?: number; slow_s?: number; items?: ExamResultItem[] }
export interface ExamResultRow {
  user_id: string; full_name: string | null; started_at: string; finished_at: string | null; correct: number; n: number
  total_ms: number; score: number; focus_events: number
  answers: { idx: number; objective: string; objective_idx: number; difficulty: number; correct: boolean | null; ms: number | null; answer: string | null }[]
}
