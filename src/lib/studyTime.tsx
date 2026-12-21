import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { supabase } from './supabase'
import { isoDate, today } from './format'

/**
 * Temporizador de estudio. Sigue corriendo al cambiar de pantalla o recargar (se guarda en
 * localStorage) y al terminar guarda los minutos en study_sessions. Una sesión se corta en
 * 4 horas por si se quedó encendido.
 */
export interface TimerTarget { plan_id?: string | null; topic_id?: string | null; title?: string; kind?: 'estudio' | 'repaso' | 'investigacion' }
interface Saved { startedAt: number | null; elapsed: number; target: TimerTarget }
interface Ctx {
  running: boolean
  seconds: number
  target: TimerTarget
  todayMinutes: number
  goal: number
  ready: boolean
  start: (t?: TimerTarget) => void
  pause: () => void
  stop: () => Promise<string | undefined>
  setGoal: (m: number) => Promise<string | undefined>
  refresh: () => void
}

const KEY = 'temporizador'
const MAX = 4 * 3600
const TimerCtx = createContext<Ctx | null>(null)

const read = (): Saved => {
  try { return { startedAt: null, elapsed: 0, target: {}, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') } } catch { return { startedAt: null, elapsed: 0, target: {} } }
}

export function StudyTimerProvider({ uid, goal: initialGoal, children }: { uid: string; goal: number | null | undefined; children: ReactNode }) {
  const [saved, setSaved] = useState<Saved>(read)
  const [now, setNow] = useState(Date.now())
  const [todayMinutes, setToday] = useState(0)
  const [goal, setGoalState] = useState(initialGoal ?? 30)
  const [ready, setReady] = useState(true)

  useEffect(() => setGoalState(initialGoal ?? 30), [initialGoal])
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(saved)) }, [saved])
  useEffect(() => {
    if (!saved.startedAt) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [saved.startedAt])

  const refresh = useCallback(() => {
    supabase.from('study_sessions').select('minutes').eq('user_id', uid).eq('day', isoDate(today())).then(({ data, error }) => {
      if (error) { setReady(false); return } // sin la migración 13
      setReady(true)
      setToday(((data ?? []) as { minutes: number }[]).reduce((a, r) => a + r.minutes, 0))
    })
  }, [uid])
  useEffect(refresh, [refresh])

  const seconds = Math.min(MAX, saved.elapsed + (saved.startedAt ? Math.floor((now - saved.startedAt) / 1000) : 0))

  const value = useMemo<Ctx>(() => ({
    running: !!saved.startedAt,
    seconds,
    target: saved.target,
    todayMinutes: todayMinutes + Math.floor(seconds / 60),
    goal,
    ready,
    start: (t) => { setNow(Date.now()); setSaved((s) => ({ startedAt: s.startedAt ?? Date.now(), elapsed: s.elapsed, target: t ?? s.target })) },
    pause: () => setSaved((s) => ({ ...s, startedAt: null, elapsed: Math.min(MAX, s.elapsed + (s.startedAt ? Math.floor((Date.now() - s.startedAt) / 1000) : 0)) })),
    stop: async () => {
      const minutes = Math.floor(seconds / 60)
      const t = saved.target
      setSaved({ startedAt: null, elapsed: 0, target: {} })
      if (minutes < 1) return undefined
      const { error } = await supabase.from('study_sessions').insert({
        minutes, day: isoDate(today()), plan_id: t.plan_id ?? null, topic_id: t.topic_id ?? null, kind: t.kind ?? 'estudio', note: (t.title ?? '').slice(0, 300),
      })
      if (error) return /study_sessions/.test(error.message) ? 'Falta aplicar la migración de tiempo de estudio en Supabase' : error.message
      setToday((m) => m + minutes)
      return undefined
    },
    setGoal: async (m) => {
      setGoalState(m)
      const { error } = await supabase.from('profiles').update({ daily_goal_minutes: m }).eq('id', uid)
      return error?.message
    },
    refresh,
  }), [saved, seconds, todayMinutes, goal, ready, uid, refresh])

  return <TimerCtx.Provider value={value}>{children}</TimerCtx.Provider>
}

export function useStudyTimer() {
  const c = useContext(TimerCtx)
  if (!c) throw new Error('useStudyTimer fuera de StudyTimerProvider')
  return c
}

/** 1:05:09 o 25:09 */
export function clock(s: number) {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60
  return `${h ? `${h}:` : ''}${String(m).padStart(h ? 2 : 1, '0')}:${String(x).padStart(2, '0')}`
}
