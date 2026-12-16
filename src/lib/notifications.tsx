import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from './supabase'
import { useToast } from '../components/ui'

export interface Notice {
  id: number
  user_id: string
  actor_id: string | null
  kind: string
  project_id: string | null
  program_id: string | null
  title: string
  body: string
  link: string
  n: number
  created_at: string
  read_at: string | null
}

interface Value {
  items: Notice[] | null
  unread: number
  markRead: (ids: number[]) => Promise<void>
  markAll: () => Promise<void>
  remove: (id: number) => Promise<void>
  reload: () => void
}

const Ctx = createContext<Value>({ items: null, unread: 0, markRead: async () => {}, markAll: async () => {}, remove: async () => {}, reload: () => {} })
export const useNotifications = () => useContext(Ctx)

// Avisos que merecen aparecer de inmediato; el resto espera en Avisos.
const LOUD = new Set(['invitacion', 'asignado', 'coordinacion', 'autoria'])

/** Avisos del usuario (invitaciones, movimientos de sus proyectos y programas) en tiempo real. */
export function NotificationsProvider({ uid, children }: { uid: string; children: ReactNode }) {
  const toast = useToast()
  const [items, setItems] = useState<Notice[] | null>(null)

  const reload = useCallback(() => {
    supabase.from('notifications').select('*').eq('user_id', uid).order('created_at', { ascending: false }).limit(200)
      .then(({ data }) => setItems((data as Notice[]) ?? []))
  }, [uid])

  useEffect(() => {
    reload()
    const ch = supabase.channel(`avisos-${uid}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${uid}` }, (p) => {
        const n = p.new as Notice
        setItems((xs) => [n, ...(xs ?? []).filter((x) => x.id !== n.id)])
        if (LOUD.has(n.kind)) toast(n.title)
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'notifications', filter: `user_id=eq.${uid}` }, (p) => {
        const n = p.new as Notice
        setItems((xs) => [n, ...(xs ?? []).filter((x) => x.id !== n.id)].sort((a, b) => b.created_at.localeCompare(a.created_at)))
      })
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [uid, reload, toast])

  const markRead = useCallback(async (ids: number[]) => {
    if (!ids.length) return
    const at = new Date().toISOString()
    setItems((xs) => (xs ?? []).map((x) => (ids.includes(x.id) ? { ...x, read_at: x.read_at ?? at } : x)))
    await supabase.from('notifications').update({ read_at: at }).in('id', ids).is('read_at', null)
  }, [])

  const markAll = useCallback(async () => {
    const at = new Date().toISOString()
    setItems((xs) => (xs ?? []).map((x) => ({ ...x, read_at: x.read_at ?? at })))
    await supabase.from('notifications').update({ read_at: at }).eq('user_id', uid).is('read_at', null)
  }, [uid])

  const remove = useCallback(async (id: number) => {
    setItems((xs) => (xs ?? []).filter((x) => x.id !== id))
    await supabase.from('notifications').delete().eq('id', id)
  }, [])

  const unread = (items ?? []).filter((x) => !x.read_at).length
  return <Ctx.Provider value={{ items, unread, markRead, markAll, remove, reload }}>{children}</Ctx.Provider>
}

/** Cambios en vivo de un proyecto: llama a onChange cuando alguien mueve tareas, integrantes o datos. */
export function useProjectLive(projectId: string | undefined, onChange: () => void) {
  useEffect(() => {
    if (!projectId) return
    let t: number | undefined
    const fire = () => { window.clearTimeout(t); t = window.setTimeout(onChange, 400) }
    const ch = supabase.channel(`proyecto-${projectId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'project_tasks', filter: `project_id=eq.${projectId}` }, fire)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'project_members', filter: `project_id=eq.${projectId}` }, fire)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'projects', filter: `id=eq.${projectId}` }, fire)
      .subscribe()
    return () => { window.clearTimeout(t); supabase.removeChannel(ch) }
  }, [projectId, onChange])
}
