export type Role = 'residente' | 'coordinador'
export type Gender = 'femenino' | 'masculino' | 'no_binario' | 'prefiero_no_decir'
export type ProjectStatus = 'abierto' | 'en_curso' | 'cerrado'
export type MemberStatus = 'invitado' | 'solicitado' | 'aceptado' | 'rechazado'
export type ProjectPhase = 'idea' | 'protocolo' | 'comite' | 'recoleccion' | 'analisis' | 'redaccion' | 'envio' | 'revision' | 'publicado'
export type AgendaCategory = 'investigacion' | 'clase' | 'evolucion' | 'dia'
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
  question?: string | null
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

export interface AdvisorThread { id: string; user_id: string; project_id: string | null; title: string; created_at: string; updated_at: string }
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
}

export interface CongressPlan { user_id: string; congress_id: string; decision: 'por_decidir' | 'si' | 'no' }

export interface Contact { user_id: string; full_name: string; phone: string | null; residency_year: number | null; role: Role }
