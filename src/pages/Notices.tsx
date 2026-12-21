import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useNotifications, type Notice } from '../lib/notifications'
import { lastSeenLabel } from '../lib/presence'
import { Empty, Segmented, Skeleton } from '../components/ui'
import { Icon } from '../components/Icon'

const KIND_ICON: Record<string, string> = {
  invitacion: 'mail', solicitud: 'users', integrante: 'users', autoria: 'user', pendiente: 'tasks', asignado: 'tasks',
  hecho: 'check', fase: 'pulse', envio: 'send', chat: 'chat', documento: 'doc', coordinacion: 'star', programa: 'users', logro: 'star', lectura: 'book', plan: 'book', video: 'play', examen: 'quiz', convocatoria: 'calendar', idea: 'bulb', pausa: 'compass',
}

/** Avisos agrupados por proyecto o programa, con lo no leído primero. */
export default function Notices() {
  const { items, unread, markRead, markAll, remove } = useNotifications()
  const nav = useNavigate()
  const [view, setView] = useState<'sin' | 'todos'>('sin')
  const [names, setNames] = useState<Map<string, string>>(new Map())
  const [only, setOnly] = useState<string>('')

  const keys = useMemo(() => [...new Set((items ?? []).map((n) => n.project_id ?? n.program_id).filter(Boolean) as string[])], [items])
  useEffect(() => {
    const projects = [...new Set((items ?? []).map((n) => n.project_id).filter(Boolean) as string[])]
    const programs = [...new Set((items ?? []).map((n) => n.program_id).filter(Boolean) as string[])]
    Promise.all([
      projects.length ? supabase.from('projects').select('id,title').in('id', projects) : Promise.resolve({ data: [] }),
      programs.length ? supabase.from('programs').select('id,name').in('id', programs) : Promise.resolve({ data: [] }),
    ]).then(([a, b]) => {
      const m = new Map<string, string>()
      for (const p of (a.data ?? []) as { id: string; title: string }[]) m.set(p.id, p.title)
      for (const p of (b.data ?? []) as { id: string; name: string }[]) m.set(p.id, p.name)
      setNames(m)
    })
  }, [keys.join()]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!items) return <Skeleton n={4} h={56} />

  const shown = items.filter((n) => (view === 'todos' || !n.read_at) && (!only || (n.project_id ?? n.program_id) === only))
  const groups = new Map<string, Notice[]>()
  for (const n of shown) {
    const k = n.project_id ?? n.program_id ?? 'general'
    groups.set(k, [...(groups.get(k) ?? []), n])
  }

  const open = (n: Notice) => {
    markRead([n.id])
    if (n.link) nav(n.link)
  }

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Investigación y programas</div>
          <h1>Avisos</h1>
          <p className="small muted" style={{ marginTop: 6 }}>Invitaciones y movimientos de tus proyectos y programas, en tiempo real</p>
        </div>
        {unread > 0 && <button className="btn ghost" onClick={markAll}><Icon name="check" />Marcar todo como leído</button>}
      </div>

      <div className="row wrap" style={{ marginBottom: 18, gap: 10 }}>
        <Segmented value={view} onChange={(v) => setView(v as 'sin' | 'todos')} options={[{ value: 'sin', label: `Sin leer${unread ? ` ${unread}` : ''}` }, { value: 'todos', label: 'Todos' }]} />
        {keys.length > 1 && (
          <select className="select" style={{ maxWidth: 320 }} value={only} onChange={(e) => setOnly(e.target.value)}>
            <option value="">Todos los proyectos y programas</option>
            {keys.map((k) => <option key={k} value={k}>{names.get(k) ?? 'Cargando'}</option>)}
          </select>
        )}
      </div>

      {!shown.length ? <Empty icon="bell">{view === 'sin' ? 'Estás al día' : 'Sin avisos'}</Empty> : (
        <div className="stack" style={{ gap: 22 }}>
          {[...groups.entries()].map(([k, ns]) => (
            <section key={k}>
              <div className="section-head" style={{ marginBottom: 8 }}>
                <h2 className="clamp">{k === 'general' ? 'General' : names.get(k) ?? 'Proyecto'}</h2>
                {ns.some((n) => !n.read_at) && <button className="btn quiet sm" onClick={() => markRead(ns.map((n) => n.id))}>Marcar leídos</button>}
              </div>
              <div className="list stagger">
                {ns.map((n) => (
                  <div key={n.id} className={`list-row notice${n.read_at ? '' : ' unread'}`}>
                    <span className="notice-icon"><Icon name={KIND_ICON[n.kind] ?? 'bell'} /></span>
                    <button className="notice-main" onClick={() => open(n)}>
                      <span className="strong small">{n.title}</span>
                      {n.body && <span className="small muted clamp">{n.body}</span>}
                      <span className="tiny muted">{lastSeenLabel(n.created_at).replace('Activo ', '').replace(/^./, (c) => c.toUpperCase())}</span>
                    </button>
                    <button className="icon-btn" aria-label="Quitar aviso" onClick={() => remove(n.id)}><Icon name="x" /></button>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  )
}
