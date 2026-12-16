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
