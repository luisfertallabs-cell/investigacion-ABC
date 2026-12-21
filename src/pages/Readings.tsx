import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { usePrograms } from '../lib/programs'
import { stateOf, STATE_LABEL, weekOf } from '../lib/readings'
import { fmtDate, isoDate, today } from '../lib/format'
import type { Reading, ReadingProgress } from '../lib/types'
import ReadingModal from '../components/readings/ReadingModal'
import { Deadline, Empty, Progress, Skeleton } from '../components/ui'
import { Icon } from '../components/Icon'

type Tab = 'semana' | 'archivo' | 'admin'
interface Hit { reading_id: string; page: number; snippet: string }

/** Lectura guiada semanal: lo que toca leer, el archivo con búsqueda y, para admins, la asignación. */
export default function Readings() {
  const { profile, isCoordinator } = useAuth()
  const { items: programs } = usePrograms(profile?.id)
  const navigate = useNavigate()
  const [tab, setTab] = useState<Tab>('semana')
  const [items, setItems] = useState<Reading[] | null>(null)
  const [progress, setProgress] = useState<ReadingProgress[]>([])
  const [all, setAll] = useState<ReadingProgress[]>([])
  const [members, setMembers] = useState<Record<string, number>>({})
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Hit[] | null>(null)
  const [creating, setCreating] = useState(false)
  const adminOf = (programs ?? []).filter((p) => p.my?.role === 'admin' && p.my.status === 'aceptado')
  const isAdmin = isCoordinator || adminOf.length > 0

  const load = async () => {
    if (!profile) return
    const { data, error } = await supabase.from('readings').select('*').order('due_date', { ascending: false }).limit(500)
    setItems(error ? [] : (data as Reading[]) ?? [])
    const { data: p } = await supabase.from('reading_progress').select('*').limit(5000)
    const rows = (p as ReadingProgress[] | null) ?? []
    setProgress(rows.filter((r) => r.user_id === profile.id))
    setAll(rows)
  }
  useEffect(() => { load() }, [profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!adminOf.length) return
    supabase.from('program_members').select('program_id').in('program_id', adminOf.map((p) => p.id)).eq('status', 'aceptado')
      .then(({ data }) => setMembers(((data ?? []) as { program_id: string }[]).reduce<Record<string, number>>((m, r) => { m[r.program_id] = (m[r.program_id] ?? 0) + 1; return m }, {})))
  }, [adminOf.length]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const term = q.trim()
    if (term.length < 3) { setHits(null); return }
    const t = window.setTimeout(() => {
      supabase.rpc('search_readings', { q: term }).then(({ data }) => setHits((data as Hit[] | null) ?? []))
    }, 350)
    return () => window.clearTimeout(t)
  }, [q])

  const mine = (id: string) => progress.find((p) => p.reading_id === id)
  const published = useMemo(() => (items ?? []).filter((r) => r.status === 'publicada' && (isCoordinator || (programs ?? []).some((p) => p.id === r.program_id && p.my?.status === 'aceptado'))), [items, programs, isCoordinator])
  if (!profile || !items) return <Skeleton />

  const now = isoDate(today())
  const pending = published.filter((r) => !mine(r.id)?.completed_at).sort((a, b) => a.due_date.localeCompare(b.due_date))
  const recent = published.filter((r) => mine(r.id)?.completed_at && r.due_date >= isoDate(new Date(Date.now() - 14 * 86400000)))
  const progName = (id: string) => (programs ?? []).find((p) => p.id === id)?.name ?? ''

  const card = (r: Reading) => {
    const p = mine(r.id)
    const st = stateOf(p)
    return (
      <Link key={r.id} to={`/lecturas/${r.id}`} className="card reading-card">
        <div className="row" style={{ justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
          <span className={`chip${st === 'completada' ? ' ok' : st === 'nueva' ? '' : ' brand'}`}>{STATE_LABEL[st]}</span>
          <Deadline date={r.due_date} done={st === 'completada'} />
        </div>
        <div className="reading-card-title">{r.title}</div>
        <div className="tiny muted">{[r.journal, r.year, r.design].filter(Boolean).join(', ')}</div>
        {st !== 'nueva' && st !== 'completada' && <Progress value={p?.read_at ? 100 : p?.pct ?? 0} />}
      </Link>
    )
  }

  const term = q.trim().toLowerCase()
  const hitIds = new Set((hits ?? []).map((h) => h.reading_id))
  const archive = published.filter((r) => !term || [r.title, r.authors, r.journal, r.design].join(' ').toLowerCase().includes(term) || hitIds.has(r.id))
  const weeks = archive.reduce<Record<string, Reading[]>>((m, r) => { const w = weekOf(r.due_date); (m[w] ??= []).push(r); return m }, {})

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Investigación</div>
          <h1>Lectura guiada</h1>
          <p className="muted">Un artículo a la semana, leído con calma: dudas resueltas con la página, lectura crítica y lo que cambia en la práctica.</p>
        </div>
        {isAdmin && <button className="btn primary" onClick={() => setCreating(true)}><Icon name="plus" />Asignar lectura</button>}
      </div>
      <div className="tabs">
        <button className={tab === 'semana' ? 'on' : ''} onClick={() => setTab('semana')}>Para leer{pending.length ? ` (${pending.length})` : ''}</button>
        <button className={tab === 'archivo' ? 'on' : ''} onClick={() => setTab('archivo')}>Archivo</button>
        {isAdmin && <button className={tab === 'admin' ? 'on' : ''} onClick={() => setTab('admin')}>Asignadas</button>}
      </div>

      {tab === 'semana' && (
        <div className="stack" style={{ gap: 24 }}>
          {!pending.length && !recent.length && <Empty icon="book">No tienes lecturas pendientes. Cuando tu programa asigne una, aparecerá aquí.</Empty>}
          {pending.length > 0 && <div className="grid auto stagger">{pending.map(card)}</div>}
          {recent.length > 0 && (
            <div>
              <h3 className="stage-sub">Completadas recientemente</h3>
              <div className="grid auto stagger">{recent.map(card)}</div>
            </div>
          )}
        </div>
      )}

      {tab === 'archivo' && (
        <div className="stack" style={{ gap: 18 }}>
          <input className="input" placeholder="Buscar por título, autor, revista o dentro del texto" value={q} onChange={(e) => setQ(e.target.value)} />
          {hits && hits.length > 0 && (
            <div className="card flat stack" style={{ gap: 8 }}>
              <div className="tiny muted">En el texto</div>
              {hits.slice(0, 8).map((h, i) => {
                const r = published.find((x) => x.id === h.reading_id)
                return r ? (
                  <button key={i} type="button" className="hit" onClick={() => navigate(`/lecturas/${r.id}`)}>
                    <span className="small strong">{r.title}</span><span className="tiny muted">, p. {h.page}</span>
                    <div className="tiny muted">{h.snippet}</div>
                  </button>
                ) : null
              })}
            </div>
          )}
          {!archive.length ? <Empty icon="search">{term ? 'Nada con esa búsqueda' : 'El archivo se llena con cada lectura publicada'}</Empty> : (
            Object.entries(weeks).sort((a, b) => b[0].localeCompare(a[0])).map(([w, rs]) => (
              <div key={w}>
                <h3 className="stage-sub">Semana del {fmtDate(w, { day: 'numeric', month: 'long', year: 'numeric' })}</h3>
                <div className="grid auto">{rs.map(card)}</div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'admin' && isAdmin && (
        <div className="card flush">
          {!items.length ? <div style={{ padding: 20 }}><Empty icon="book">Aún no asignas lecturas</Empty></div> : items.map((r) => {
            const rows = all.filter((p) => p.reading_id === r.id)
            const total = members[r.program_id] ?? 0
            return (
              <Link key={r.id} to={`/lecturas/${r.id}`} className="dates-row">
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="strong">{r.title}</div>
                  <div className="tiny muted">{[progName(r.program_id), r.status === 'borrador' ? 'Borrador' : `${rows.filter((p) => p.read_at).length} leyeron, ${rows.filter((p) => p.completed_at).length} completaron${total ? ` de ${total}` : ''}`].filter(Boolean).join(', ')}</div>
                </div>
                {r.status === 'borrador' ? <span className="chip soon">Borrador</span> : <Deadline date={r.due_date} done={r.due_date < now} />}
              </Link>
            )
          })}
        </div>
      )}

      {creating && <ReadingModal reading={{}} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); load() }} />}
    </>
  )
}
