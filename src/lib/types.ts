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
