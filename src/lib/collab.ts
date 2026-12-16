// Edición en tiempo real de documentos propios sobre Supabase.
// El contenido es un documento Yjs: cada cambio local se agrupa unos 300 ms y se guarda
// en doc_updates; los demás lo reciben por Realtime (postgres_changes) y lo aplican.
// Quién está y dónde escribe (awareness) viaja por un canal privado "doc:<id>".

import * as Y from 'yjs'
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from 'y-protocols/awareness'
import type { RealtimeChannel } from '@supabase/supabase-js'
import { supabase } from './supabase'

const REMOTE = Symbol('remote')
const COMPACT_AT = 80

export function toB64(u: Uint8Array) {
  let s = ''
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000))
  return btoa(s)
}
export function fromB64(b: string) {
  const s = atob(b)
  const u = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i)
  return u
}

export type SyncState = 'cargando' | 'guardando' | 'guardado' | 'sin conexion'

export class SupabaseProvider {
  doc: Y.Doc
  awareness: Awareness
  private id: string
  private pending: Uint8Array[] = []
  private timer: number | undefined
  private changes: RealtimeChannel | null = null
  private room: RealtimeChannel | null = null
  private lastId = 0
  private destroyed = false
  onState: (s: SyncState) => void = () => {}
  onReady: (empty: boolean) => void = () => {}
  onLocalChange: () => void = () => {}

  constructor(id: string, doc: Y.Doc) {
    this.id = id
    this.doc = doc
    this.awareness = new Awareness(doc)
    doc.on('update', this.onLocal)
    this.awareness.on('update', this.onAwareness)
  }

  async connect() {
    this.onState('cargando')
    // Primero la suscripción para no perder cambios entre la carga y el canal.
    this.changes = supabase
      .channel(`doc-updates-${this.id}-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'doc_updates', filter: `doc_id=eq.${this.id}` }, (p) => {
        const row = p.new as { id: number; data: string }
        this.apply(row.data)
        if (row.id > this.lastId) this.lastId = row.id
      })
      .subscribe()

    let from = 0
    let rows = 0
    for (;;) {
      const { data, error } = await supabase.from('doc_updates').select('id, data').eq('doc_id', this.id).order('id').range(from, from + 199)
      if (error) { this.onState('sin conexion'); break }
      for (const r of data ?? []) { this.apply(r.data as string); this.lastId = Math.max(this.lastId, r.id as number) }
      rows += data?.length ?? 0
      if (!data || data.length < 200) break
      from += 200
    }
    if (this.destroyed) return
    const empty = this.doc.share.size === 0 || [...this.doc.share.values()].every((t) => (t as unknown as Y.XmlFragment).length === 0)
    this.onReady(empty)
    this.onState('guardado')
    if (rows >= COMPACT_AT) this.compact()

    this.room = supabase.channel(`doc:${this.id}`, { config: { private: true, broadcast: { self: false } } })
    this.room
      .on('broadcast', { event: 'aw' }, ({ payload }) => {
        try { applyAwarenessUpdate(this.awareness, fromB64((payload as { u: string }).u), REMOTE) } catch { /* estado inválido */ }
      })
      .on('broadcast', { event: 'hola' }, () => this.sendAwareness([this.doc.clientID]))
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          this.room?.send({ type: 'broadcast', event: 'hola', payload: {} })
          this.sendAwareness([this.doc.clientID])
        }
      })
    window.addEventListener('beforeunload', this.flushNow)
  }

  private apply(b64: string) {
    try { Y.applyUpdate(this.doc, fromB64(b64), REMOTE) } catch { /* actualización dañada */ }
  }

  private onLocal = (update: Uint8Array, origin: unknown) => {
    if (origin === REMOTE) return
    this.pending.push(update)
    this.onLocalChange()
    this.onState('guardando')
    window.clearTimeout(this.timer)
    this.timer = window.setTimeout(this.flush, 300)
  }

  private flush = async () => {
    if (!this.pending.length) return
    const batch = this.pending
    this.pending = []
    const merged = batch.length === 1 ? batch[0] : Y.mergeUpdates(batch)
    const { error } = await supabase.from('doc_updates').insert({ doc_id: this.id, data: toB64(merged) })
    if (error) {
      // Se conserva para reintentar.
      this.pending.unshift(merged)
      this.onState('sin conexion')
      window.clearTimeout(this.timer)
      if (!this.destroyed) this.timer = window.setTimeout(this.flush, 4000)
      return
    }
    if (!this.pending.length) this.onState('guardado')
  }

  private flushNow = () => { window.clearTimeout(this.timer); this.flush() }

  private async compact() {
    const state = toB64(Y.encodeStateAsUpdate(this.doc))
    await supabase.rpc('compact_doc', { d: this.id, state, upto: this.lastId })
  }

  private onAwareness = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
    if (origin === REMOTE) return
    this.sendAwareness([...added, ...updated, ...removed])
  }

  private sendAwareness(clients: number[]) {
    if (!this.room) return
    this.room.send({ type: 'broadcast', event: 'aw', payload: { u: toB64(encodeAwarenessUpdate(this.awareness, clients)) } })
  }

  async destroy() {
    this.destroyed = true
    window.removeEventListener('beforeunload', this.flushNow)
    window.clearTimeout(this.timer)
    await this.flush()
    removeAwarenessStates(this.awareness, [this.doc.clientID], 'salir')
    this.doc.off('update', this.onLocal)
    this.awareness.off('update', this.onAwareness)
    if (this.changes) supabase.removeChannel(this.changes)
    if (this.room) supabase.removeChannel(this.room)
    this.awareness.destroy()
  }
}
