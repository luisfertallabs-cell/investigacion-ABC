import { supabase } from './supabase'

/** Fila por usuario del panel de administración (RPC admin_users, solo admin). */
export interface AdminUser {
  id: string
  full_name: string
  email: string
  role: string
  specialty_id: number | null
  subspecialty_id: number | null
  residency_year: number | null
  last_seen: string | null
  created_at: string
  study_min_total: number
  study_min_7d: number
  ai_calls_total: number
  ai_calls_30d: number
  ai_cost_total: number
  ai_cost_30d: number
  cards: number
  reviews_7d: number
  last_activity: string | null
}

export interface AdminOverview {
  users: number
  active_7d: number
  study_min_total: number
  study_min_7d: number
  ai_calls_total: number
  ai_calls_30d: number
  ai_cost_total: number
  ai_cost_30d: number
  cost_by_day: { day: string; cost: number; calls: number }[]
}

export interface AdminUserDetail {
  profile: {
    id: string; full_name: string; email: string; role: string
    specialty_id: number | null; subspecialty_id: number | null; residency_year: number | null
    phone: string | null; last_seen: string | null; created_at: string; daily_goal_minutes: number
  }
  study: { min_total: number; min_7d: number; min_30d: number; by_day: { day: string; min: number }[] }
  cards: { total: number; due: number; reviews_total: number; reviews_7d: number }
  plans: { id: string; title: string; topics: number; mastered: number }[]
  projects: number
  agenda_open: number
  ai: {
    calls_total: number; calls_30d: number; cost_total: number; cost_30d: number
    by_fn: { fn: string; calls: number; cost: number }[]
  }
}

export async function loadAdminUsers() {
  const [{ data: users, error }, { data: overview }] = await Promise.all([
    supabase.rpc('admin_users'),
    supabase.rpc('admin_overview'),
  ])
  if (error) throw error
  return { users: (users as AdminUser[]) ?? [], overview: (overview as AdminOverview) ?? null }
}

export async function loadAdminUserDetail(id: string) {
  const { data, error } = await supabase.rpc('admin_user_detail', { uid: id })
  if (error) throw error
  return data as AdminUserDetail
}

/** Costo en dólares con la precisión que convenga (centavos o milésimas para montos chicos). */
export function usd(n: number) {
  const v = Number(n) || 0
  if (v === 0) return '$0.00'
  if (v < 0.01) return `$${v.toFixed(4)}`
  return `$${v.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/** Minutos a un texto corto (por ejemplo "3 h 20 min"). */
export function mins(n: number) {
  const v = Math.round(Number(n) || 0)
  if (v < 60) return `${v} min`
  const h = Math.floor(v / 60)
  const m = v % 60
  return m ? `${h} h ${m} min` : `${h} h`
}
