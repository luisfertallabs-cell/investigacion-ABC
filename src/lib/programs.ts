import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { Program, ProgramMember } from './types'

export interface MyProgram extends Program { my: ProgramMember | null }

/** Todos los programas, con la inscripción del usuario si existe. */
export function usePrograms(uid: string | undefined) {
  const [items, setItems] = useState<MyProgram[] | null>(null)
  const load = useCallback(async () => {
    if (!uid) return
    const [{ data: ps }, { data: ms }] = await Promise.all([
      supabase.from('programs').select('*').order('created_at', { ascending: false }),
      supabase.from('program_members').select('*').eq('user_id', uid),
    ])
    const mine = new Map(((ms ?? []) as ProgramMember[]).map((m) => [m.program_id, m]))
    setItems(((ps ?? []) as Program[]).map((p) => ({ ...p, my: mine.get(p.id) ?? null })))
  }, [uid])
  useEffect(() => { load() }, [load])
  return { items, reload: load }
}

export const isAdmin = (p: MyProgram, isCoordinator: boolean) => isCoordinator || (p.my?.role === 'admin' && p.my.status === 'aceptado')
export const isIn = (p: MyProgram) => p.my?.status === 'aceptado'

const fnUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined
const fnKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

/** Pide un código para administrar el programa; llega por correo al dueño de la plataforma. */
export async function requestAdminCode(programId: string): Promise<{ ok: true; expires_at: string } | { error: string }> {
  const { data } = await supabase.auth.getSession()
  try {
    const res = await fetch(`${fnUrl}/functions/v1/codigo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token}`, apikey: fnKey ?? '' },
      body: JSON.stringify({ program_id: programId }),
    })
    const j = (await res.json().catch(() => ({}))) as { error?: string; expires_at?: string }
    if (!res.ok || j.error) return { error: j.error ?? (res.status === 404 ? 'La función codigo aún no está desplegada en Supabase.' : 'No se pudo pedir el código.') }
    return { ok: true, expires_at: j.expires_at ?? '' }
  } catch {
    return { error: 'No se pudo conectar. Verifica que la función codigo esté desplegada.' }
  }
}

const REDEEM: Record<string, string> = {
  ok: 'Listo, ya administras el programa',
  incorrecto: 'El código no coincide; revisa los 6 dígitos',
  vencido: 'El código venció; pide uno nuevo',
  bloqueado: 'Se agotaron los intentos; pide un código nuevo',
  sin_solicitud: 'No tienes una solicitud vigente en este programa',
}

/** Canjea el código autorizado. */
export async function redeemAdminCode(programId: string, code: string) {
  const { data, error } = await supabase.rpc('redeem_admin_code', { p_program: programId, p_code: code })
  if (error) return { ok: false, message: error.message }
  return { ok: data === 'ok', message: REDEEM[String(data)] ?? String(data) }
}

export interface PublicAdmin { program_id: string; user_id: string; full_name: string; designated_at: string | null }

/** Lista pública de administradores de todos los programas (por programa). */
export function useProgramAdmins() {
  const [map, setMap] = useState<Map<string, PublicAdmin[]>>(new Map())
  const load = useCallback(async () => {
    const { data } = await supabase.rpc('program_admins')
    const m = new Map<string, PublicAdmin[]>()
    for (const a of (data ?? []) as PublicAdmin[]) m.set(a.program_id, [...(m.get(a.program_id) ?? []), a])
    setMap(m)
  }, [])
  useEffect(() => { load() }, [load])
  return { admins: map, reload: load }
}

export interface ClassPerson { id: string; year: number | null; wants: boolean | null }
interface Busy { user_id: string; start_date: string; end_date: string; kind: string }
interface ClassSlot { class_date: string; presenter_id: string | null }

/** Quién puede dar clases: R1 y R2 siempre; R3 y R4 solo si quieren. */
export const canTeach = (p: ClassPerson) => p.year === 1 || p.year === 2 || ((p.year === 3 || p.year === 4) && p.wants === true)

/**
 * Reparte las clases sin presentador entre quienes pueden darlas, por partes iguales:
 * a cada clase le toca a quien lleva menos (contando las ya asignadas), sin rotación ni
 * vacaciones ese día y, si se puede, sin presentar dos días seguidos.
 */
export function distributeClasses<T extends ClassSlot>(classes: T[], people: ClassPerson[], busy: Busy[]): T[] {
  const pool = people.filter(canTeach)
  if (!pool.length) return classes
  const load = new Map(pool.map((p) => [p.id, 0]))
  const last = new Map<string, string>()
  for (const c of classes) if (c.presenter_id && load.has(c.presenter_id)) {
    load.set(c.presenter_id, load.get(c.presenter_id)! + 1)
    if ((last.get(c.presenter_id) ?? '') < c.class_date) last.set(c.presenter_id, c.class_date)
  }
  const away = (uid: string, d: string) => busy.some((b) => b.user_id === uid && (b.kind === 'rotacion' || b.kind === 'vacaciones') && b.start_date <= d && b.end_date >= d)
  const dayGap = (a: string, b: string) => Math.abs((Date.parse(a) - Date.parse(b)) / 86400000)
  const order = [...classes.keys()].sort((a, b) => classes[a].class_date.localeCompare(classes[b].class_date))
  const out = [...classes]
  let turn = 0
  for (const i of order) {
    const c = out[i]
    if (c.presenter_id) continue
    const free = pool.filter((p) => !away(p.id, c.class_date))
    if (!free.length) continue
    const score = (p: ClassPerson) => load.get(p.id)! * 10 + (last.get(p.id) && dayGap(last.get(p.id)!, c.class_date) < 2 ? 5 : 0)
    const min = Math.min(...free.map(score))
    const tied = free.filter((p) => score(p) === min)
    const pick = tied[turn++ % tied.length]
    out[i] = { ...c, presenter_id: pick.id }
    load.set(pick.id, load.get(pick.id)! + 1)
    last.set(pick.id, c.class_date)
  }
  return out
}
