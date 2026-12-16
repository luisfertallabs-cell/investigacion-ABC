import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { supabase } from './supabase'

interface PresenceValue {
  online: Set<string>
  lastSeen: Map<string, string | null>
  unread: number
  refreshUnread: () => void
  /** Texto breve: En línea, Hace 5 min, Ayer, 12 dic. */
  statusOf: (id: string) => { online: boolean; label: string }
}

const Ctx = createContext<PresenceValue>({
  online: new Set(), lastSeen: new Map(), unread: 0, refreshUnread: () => {}, statusOf: () => ({ online: false, label: '' }),
})
export const usePresence = () => useContext(Ctx)

export function lastSeenLabel(iso: string | null | undefined) {
  if (!iso) return 'Sin conexión reciente'
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (mins < 5) return 'Activo hace un momento'
  if (mins < 60) return `Activo hace ${mins} min`
  const h = Math.round(mins / 60)
  if (h < 24) return `Activo hace ${h} h`
  const d = Math.round(h / 24)
  if (d === 1) return 'Activo ayer'
  if (d < 7) return `Activo hace ${d} días`
  return `Activo el ${new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })}`
}

/** Une al usuario al canal de presencia, registra su última conexión y cuenta mensajes sin leer. */
export function PresenceProvider({ uid, children }: { uid: string; children: ReactNode }) {
  const [online, setOnline] = useState<Set<string>>(new Set())
  const [lastSeen, setLastSeen] = useState<Map<string, string | null>>(new Map())
  const [unread, setUnread] = useState(0)
  const timer = useRef<number>()

  const refreshUnread = useCallback(() => {
    supabase.from('direct_messages').select('*', { count: 'exact', head: true }).eq('recipient_id', uid).is('read_at', null)
      .then(({ count }) => setUnread(count ?? 0))
  }, [uid])

  useEffect(() => {
    const touch = () => { supabase.rpc('touch_presence').then(() => {}) }
    const loadStatus = () => supabase.rpc('people_status').then(({ data }) => {
      setLastSeen(new Map(((data ?? []) as { id: string; last_seen_at: string | null }[]).map((r) => [r.id, r.last_seen_at])))
    })
    touch(); loadStatus(); refreshUnread()
    timer.current = window.setInterval(() => { if (document.visibilityState === 'visible') { touch(); loadStatus() } }, 180000)

    const channel = supabase.channel('presencia', { config: { presence: { key: uid } } })
    channel
      .on('presence', { event: 'sync' }, () => setOnline(new Set(Object.keys(channel.presenceState()))))
      .subscribe((status) => { if (status === 'SUBSCRIBED') channel.track({ at: new Date().toISOString() }) })

    const dm = supabase.channel(`dm-${uid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'direct_messages', filter: `recipient_id=eq.${uid}` }, () => refreshUnread())
      .subscribe()

    return () => {
      window.clearInterval(timer.current)
      supabase.removeChannel(channel)
      supabase.removeChannel(dm)
    }
  }, [uid, refreshUnread])

  const statusOf = useCallback((id: string) => {
    if (online.has(id)) return { online: true, label: 'En línea' }
    return { online: false, label: lastSeenLabel(lastSeen.get(id)) }
  }, [online, lastSeen])

  return <Ctx.Provider value={{ online, lastSeen, unread, refreshUnread, statusOf }}>{children}</Ctx.Provider>
}

/** Presencia de quienes están viendo el mismo documento o tema. */
export function useRoom(room: string, uid: string | undefined) {
  const [here, setHere] = useState<string[]>([])
  useEffect(() => {
    if (!uid || !room) return
    const ch = supabase.channel(`sala-${room}`, { config: { presence: { key: uid } } })
    ch.on('presence', { event: 'sync' }, () => setHere(Object.keys(ch.presenceState()).filter((k) => k !== uid)))
      .subscribe((s) => { if (s === 'SUBSCRIBED') ch.track({ at: Date.now() }) })
    return () => { supabase.removeChannel(ch) }
  }, [room, uid])
  return here
}
