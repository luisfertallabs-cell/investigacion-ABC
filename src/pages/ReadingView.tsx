import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { ia } from '../lib/ia'
import { usePrograms } from '../lib/programs'
import { useDirectory } from '../lib/directory'
import { pdfUrl, stateOf, STATE_LABEL } from '../lib/readings'
import { fmtDate } from '../lib/format'
import type { Reading, ReadingDoubt, ReadingProgress } from '../lib/types'
import PdfViewer, { type PdfHandle } from '../components/readings/PdfViewer'
import ReadingModal from '../components/readings/ReadingModal'
import { Markdown } from '../components/Markdown'
import CaptureTools, { appendText } from '../components/capture/CaptureTools'
import { Deadline, Empty, Progress, Skeleton, useToast } from '../components/ui'
import { Icon } from '../components/Icon'

type Panel = 'guia' | 'dudas' | 'grupo'

/** Lectura guiada: el artículo en la plataforma, dudas con página y el recorrido después de leer. */
export default function ReadingView() {
  const { id = '' } = useParams()
  const { profile, isCoordinator } = useAuth()
  const toast = useToast()
  const { items: programs } = usePrograms(profile?.id)
  const [reading, setReading] = useState<Reading | null | undefined>(undefined)
  const [prog, setProg] = useState<ReadingProgress | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  const [panel, setPanel] = useState<Panel>('guia')
  const [editing, setEditing] = useState(false)
  const [page, setPage] = useState(1)
  const viewer = useRef<PdfHandle>(null)
  const saveTimer = useRef<number>()
  const pending = useRef<Partial<ReadingProgress>>({})

  const isAdmin = !!reading && (isCoordinator || (programs ?? []).some((p) => p.id === reading.program_id && p.my?.role === 'admin' && p.my.status === 'aceptado'))

  const load = async () => {
    const { data } = await supabase.from('readings').select('*').eq('id', id).maybeSingle()
    setReading((data as Reading | null) ?? null)
    if (!data || !profile) return
    const r = data as Reading
    if (r.pdf_path) pdfUrl(r.pdf_path).then(setUrl)
    const { data: p } = await supabase.from('reading_progress').select('*').eq('reading_id', id).eq('user_id', profile.id).maybeSingle()
    if (p) setProg(p as ReadingProgress)
    else if (r.status === 'publicada') {
      const { data: n } = await supabase.from('reading_progress').insert({ reading_id: id }).select().maybeSingle()
      setProg((n as ReadingProgress | null) ?? null)
    }
  }
  useEffect(() => { load() }, [id, profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Guarda en segundo plano lo que va cambiando (avance, respuestas, puntos clave).
  const save = (patch: Partial<ReadingProgress>, now = false) => {
    setProg((p) => (p ? { ...p, ...patch } : p))
    pending.current = { ...pending.current, ...patch }
    window.clearTimeout(saveTimer.current)
    const flush = async () => {
      const body = pending.current
      pending.current = {}
      const { data, error } = await supabase.from('reading_progress').update(body).eq('reading_id', id).eq('user_id', profile!.id).select().maybeSingle()
      if (error) { toast(error.message); return }
      if (data) setProg(data as ReadingProgress)
    }
    if (now) return flush()
    saveTimer.current = window.setTimeout(flush, 1200)
  }
  useEffect(() => () => window.clearTimeout(saveTimer.current), [])

  const onPage = (n: number, total: number) => {
    setPage(n)
    if (!prog || prog.completed_at) return
    const pct = Math.round((n / total) * 100)
    if (n > prog.max_page || pct > prog.pct) save({ max_page: Math.max(n, prog.max_page), pct: Math.max(pct, prog.pct) })
  }

  if (reading === undefined || !profile) return <Skeleton />
  if (reading === null) return <Empty icon="book">Esta lectura no existe o no tienes acceso.</Empty>
  const state = stateOf(prog)
  const read = !!prog?.read_at

  return (
    <>
      <Link to="/lecturas" className="back no-print"><Icon name="back" />Lecturas</Link>
      <div className="page-head reading-head">
        <div style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
            {reading.status === 'borrador' && <span className="chip soon">Borrador</span>}
            {reading.design && <span className="chip">{reading.design}</span>}
            <span className="chip brand">{STATE_LABEL[state]}</span>
          </div>
          <h1 className="reading-title">{reading.title}</h1>
          <div className="small muted">{[reading.authors, reading.journal, reading.year].filter(Boolean).join(', ')}</div>
        </div>
        <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <Deadline date={reading.due_date} done={!!prog?.completed_at} />
          {isAdmin && <button className="btn ghost" onClick={() => setEditing(true)}><Icon name="edit" />Editar</button>}
        </div>
      </div>

      {reading.note && <div className="card flat reading-note"><div className="tiny muted">Nota de quien la asignó</div><p className="small">{reading.note}</p></div>}

      {prog && (
        <div className="reading-progress">
          <span className="small muted">{prog.completed_at ? `Completada el ${fmtDate(prog.completed_at.slice(0, 10))}` : read ? 'Leída. Sigue con el recorrido.' : `Llevas ${prog.pct} % del artículo`}</span>
          <Progress value={prog.completed_at ? 100 : prog.pct} />
        </div>
      )}

      <div className="reading-layout">
        <div className="reading-doc">
          {url ? <PdfViewer ref={viewer} url={url} onPage={onPage} /> : (
            <div className="card pdf-empty" style={{ flexDirection: 'column', gap: 12 }}>
              <p className="muted">{reading.pdf_path ? 'Abriendo el PDF' : 'Esta lectura no tiene PDF en la plataforma.'}</p>
              {(reading.url || reading.doi) && <a className="btn primary" href={reading.url ?? `https://doi.org/${reading.doi}`} target="_blank" rel="noreferrer"><Icon name="link" />Abrir en la revista</a>}
              {!reading.pdf_path && prog && !read && prog.pct < 100 && <button className="btn ghost" onClick={() => save({ pct: 100 }, true)}>Ya lo leí completo</button>}
            </div>
          )}
        </div>
        <aside className="reading-side">
          <div className="tabs compact">
            <button className={panel === 'guia' ? 'on' : ''} onClick={() => setPanel('guia')}>Recorrido</button>
            <button className={panel === 'dudas' ? 'on' : ''} onClick={() => setPanel('dudas')}>Dudas</button>
            {isAdmin && <button className={panel === 'grupo' ? 'on' : ''} onClick={() => setPanel('grupo')}>Avance del grupo</button>}
          </div>
          {panel === 'guia' && (prog ? <Journey reading={reading} prog={prog} save={save} goTo={(n) => viewer.current?.goTo(n)} /> : <p className="small muted">Publica la lectura para que los residentes la vean.</p>)}
          {panel === 'dudas' && <Doubts reading={reading} page={page} read={read} goTo={(n) => viewer.current?.goTo(n)} />}
          {panel === 'grupo' && isAdmin && <GroupProgress reading={reading} />}
        </aside>
      </div>

      {editing && <ReadingModal reading={reading} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); load() }} />}
    </>
  )
}

function PageLink({ n, goTo }: { n: number; goTo: (n: number) => void }) {
  return n ? <button type="button" className="page-link" onClick={() => goTo(n)}>p. {n}</button> : null
}

/** Recorrido: marcar leída, comprensión, lectura crítica, aplicación y puntos clave. */
function Journey({ reading, prog, save, goTo }: {
  reading: Reading; prog: ReadingProgress; save: (p: Partial<ReadingProgress>, now?: boolean) => unknown; goTo: (n: number) => void
}) {
  const toast = useToast()
  const [shown, setShown] = useState<Record<string, boolean>>({})
  const [points, setPoints] = useState<string[]>(() => {
    const k = [...(prog.key_points ?? [])]
    while (k.length < 5) k.push('')
    return k.slice(0, 5)
  })
  const read = !!prog.read_at
  const done = !!prog.completed_at
  const canMark = prog.pct >= 80 || !reading.pdf_path

  if (!read) {
    return (
      <div className="journey stack" style={{ gap: 14 }}>
        <div className="journey-step on">
          <div className="strong">1. Lee el artículo</div>
          <p className="small muted">Primero léelo completo, sin resumen. Si algo no queda claro, pregúntalo en Dudas: la respuesta te dice en qué página está.</p>
          <button className="btn primary" disabled={!canMark} onClick={() => save({ read_at: new Date().toISOString() }, true)}><Icon name="check" />Marcar como leída</button>
          {!canMark && <p className="tiny muted">Se activa al llegar cerca del final del artículo.</p>}
        </div>
        <div className="journey-step"><div className="muted small">2. Comprensión, 3. Lectura crítica, 4. Aplicación clínica y 5. Puntos clave se abren cuando termines de leer.</div></div>
      </div>
    )
  }

  const answers = prog.answers ?? {}
  const answered = reading.questions.filter((_, i) => answers[i] !== undefined).length
  const finish = async () => {
    const kp = points.map((p) => p.trim()).filter(Boolean)
    if (kp.length < 3) { toast('Escribe al menos 3 puntos clave'); return }
    await save({ key_points: kp, completed_at: new Date().toISOString() }, true)
    toast('Lectura completada. Buen trabajo.')
  }

  return (
    <div className="journey stack" style={{ gap: 22 }}>
      {reading.questions.length > 0 && (
        <section>
          <h3 className="stage-sub">Comprensión <span className="tiny muted">{answered} de {reading.questions.length}</span></h3>
          <div className="stack" style={{ gap: 14 }}>
            {reading.questions.map((q, i) => {
              const a = answers[i]
              return (
                <div key={i} className="quiz-q">
                  <div className="small strong">{i + 1}. {q.stem}</div>
                  <div className="stack" style={{ gap: 6, marginTop: 8 }}>
                    {q.options.map((o, j) => (
                      <button key={j} type="button" disabled={a !== undefined || done}
                        className={`option${a !== undefined && j === q.answer_index ? ' right' : ''}${a === j && j !== q.answer_index ? ' wrong' : ''}`}
                        onClick={() => save({ answers: { ...answers, [i]: j } })}>{o}</button>
                    ))}
                  </div>
                  {a !== undefined && <p className="tiny muted" style={{ marginTop: 6 }}>{q.explanation} <PageLink n={q.page} goTo={goTo} /></p>}
                </div>
              )
            })}
          </div>
        </section>
      )}

      {reading.appraisal.length > 0 && (
        <section>
          <h3 className="stage-sub">Lectura crítica</h3>
          <div className="stack" style={{ gap: 14 }}>
            {reading.appraisal.map((st, i) => {
              const v = prog.appraisal?.[i] ?? ''
              return (
                <div key={i}>
                  <div className="small strong">{i + 1}. {st.title}</div>
                  <p className="small muted" style={{ margin: '4px 0 6px' }}>{st.prompt} <PageLink n={st.page} goTo={goTo} /></p>
                  <textarea rows={3} value={v} disabled={done} placeholder="Con tus palabras" onChange={(e) => save({ appraisal: { ...prog.appraisal, [i]: e.target.value } })} />
                  {shown[`a${i}`] ? <div className="guide-box small">{st.guide}</div>
                    : <button type="button" className="btn quiet sm" disabled={v.trim().length < 15} onClick={() => setShown({ ...shown, [`a${i}`]: true })}>Comparar con la guía</button>}
                </div>
              )
            })}
          </div>
        </section>
      )}

      <section>
        <h3 className="stage-sub">Aplicación clínica</h3>
        <div className="stack" style={{ gap: 14 }}>
          {(reading.application.length ? reading.application : [{ prompt: '¿Cambia algo de lo que haríamos con nuestros pacientes? ¿A quiénes aplica y qué haría falta?', guide: '' }]).map((ap, i) => {
            const v = prog.application?.[i] ?? ''
            return (
              <div key={i}>
                <p className="small" style={{ marginBottom: 6 }}>{ap.prompt}</p>
                <textarea rows={3} value={v} disabled={done} onChange={(e) => save({ application: { ...prog.application, [i]: e.target.value } })} />
                {ap.guide && (shown[`p${i}`] ? <div className="guide-box small">{ap.guide}</div>
                  : <button type="button" className="btn quiet sm" disabled={v.trim().length < 15} onClick={() => setShown({ ...shown, [`p${i}`]: true })}>Ver puntos a considerar</button>)}
              </div>
            )
          })}
        </div>
      </section>

      <section>
        <h3 className="stage-sub">Puntos clave <span className="tiny muted">de 3 a 5, con tus palabras</span></h3>
        <div className="stack" style={{ gap: 8 }}>
          {points.map((p, i) => (
            <input key={i} value={p} disabled={done} maxLength={400} placeholder={i < 3 ? `Punto ${i + 1}` : `Punto ${i + 1} (opcional)`}
              onChange={(e) => { const n = [...points]; n[i] = e.target.value; setPoints(n) }}
              onBlur={() => !done && save({ key_points: points.map((x) => x.trim()).filter(Boolean) })} />
          ))}
        </div>
        {done ? <p className="small" style={{ marginTop: 12, color: 'var(--ok)' }}>Completada. Gracias por tomarte el tiempo.</p>
          : <button className="btn primary" style={{ marginTop: 12 }} onClick={finish}>Terminar lectura</button>}
      </section>
    </div>
  )
}

/** Dudas privadas: la tutora responde citando la página. */
function Doubts({ reading, page, read, goTo }: { reading: Reading; page: number; read: boolean; goTo: (n: number) => void }) {
  const toast = useToast()
  const [items, setItems] = useState<ReadingDoubt[]>([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    supabase.from('reading_doubts').select('*').eq('reading_id', reading.id).order('created_at').then(({ data }) => setItems((data as ReadingDoubt[] | null) ?? []))
  }, [reading.id])
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }) }, [items.length, busy])
  const ask = async () => {
    const question = q.trim()
    if (!question) return
    setBusy(true)
    const r = await ia<{ answer: string; pages: number[]; id: string | null; created_at: string | null }>('reading_ask', {
      reading_id: reading.id, question, page, read, history: items.slice(-4).map((d) => ({ question: d.question, answer: d.answer })),
    })
    setBusy(false)
    if (!r.data) { toast(r.error ?? 'No se pudo responder'); return }
    const res = r.data
    setQ('')
    setItems((x) => [...x, { id: res.id ?? String(Date.now()), reading_id: reading.id, page, question, answer: res.answer, pages: res.pages, created_at: res.created_at ?? new Date().toISOString() }])
  }
  return (
    <div className="doubts">
      {!items.length && <p className="small muted">Tus dudas son privadas. Pregunta lo que no quede claro de la página que estás leyendo: la respuesta te dice dónde buscar en el artículo.</p>}
      <div className="stack" style={{ gap: 12 }}>
        {items.map((d) => (
          <div key={d.id} className="doubt">
            <div className="doubt-q small">{d.question}{d.page ? <span className="tiny muted">, desde la p. {d.page}</span> : null}</div>
            <div className="doubt-a small"><Markdown text={d.answer} /></div>
            {d.pages.length > 0 && <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>{d.pages.map((n) => <PageLink key={n} n={n} goTo={goTo} />)}</div>}
          </div>
        ))}
        {busy && <div className="small muted">Buscando en el artículo</div>}
        <div ref={end} />
      </div>
      <div className="doubt-box">
        <textarea rows={2} value={q} placeholder={`Tu duda sobre la página ${page}`} onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask() } }} />
        <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
          <CaptureTools onText={(t) => setQ((v) => appendText(v, t))} />
          <button className="btn primary sm" disabled={busy || !q.trim()} onClick={ask}>Preguntar</button>
        </div>
      </div>
    </div>
  )
}

/** Avance del grupo (solo admins): estado de cada integrante y dudas frecuentes sin nombres. */
function GroupProgress({ reading }: { reading: Reading }) {
  const people = useDirectory()
  const [members, setMembers] = useState<string[]>([])
  const [rows, setRows] = useState<ReadingProgress[]>([])
  const [doubts, setDoubts] = useState<{ question: string; page: number | null }[]>([])
  const [open, setOpen] = useState('')
  useEffect(() => {
    const load = () => Promise.all([
      supabase.from('program_members').select('user_id').eq('program_id', reading.program_id).eq('status', 'aceptado'),
      supabase.from('reading_progress').select('*').eq('reading_id', reading.id),
      supabase.rpc('reading_doubts_summary', { r: reading.id }),
    ]).then(([m, p, d]) => {
      setMembers(((m.data ?? []) as { user_id: string }[]).map((x) => x.user_id))
      setRows((p.data as ReadingProgress[] | null) ?? [])
      setDoubts((d.data as { question: string; page: number | null }[] | null) ?? [])
    })
    load()
    const ch = supabase.channel(`lectura-${reading.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reading_progress', filter: `reading_id=eq.${reading.id}` }, load)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [reading.id, reading.program_id])
  const name = (id: string) => people.find((p) => p.id === id)?.full_name ?? 'Integrante'
  const list = useMemo(() => members.map((id) => ({ id, p: rows.find((r) => r.user_id === id) }))
    .sort((a, b) => name(a.id).localeCompare(name(b.id))), [members, rows, people]) // eslint-disable-line react-hooks/exhaustive-deps
  const count = (s: string) => list.filter((x) => stateOf(x.p) === s).length
  const byPage = doubts.reduce<Record<string, number>>((m, d) => { const k = d.page ? `p. ${d.page}` : 'Sin página'; m[k] = (m[k] ?? 0) + 1; return m }, {})

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="small muted">{count('completada')} completaron, {count('leida')} leyeron, {count('leyendo')} van leyendo, {count('nueva')} sin abrir.</div>
      <div className="stack" style={{ gap: 6 }}>
        {list.map(({ id, p }) => {
          const st = stateOf(p)
          return (
            <div key={id} className="group-row">
              <button type="button" className="group-head" onClick={() => setOpen(open === id ? '' : id)} disabled={!p?.key_points?.length}>
                <span className="small">{name(id)}</span>
                <span className={`chip${st === 'completada' ? ' ok' : st === 'nueva' ? '' : ' brand'}`}>{st === 'leyendo' ? `Leyendo ${p?.pct ?? 0} %` : STATE_LABEL[st]}</span>
              </button>
              {open === id && p && (
                <ol className="small" style={{ margin: '6px 0 4px 18px' }}>{p.key_points.map((k, i) => <li key={i}>{k}</li>)}</ol>
              )}
            </div>
          )
        })}
      </div>
      <div>
        <h3 className="stage-sub">Dudas del grupo <span className="tiny muted">sin nombres</span></h3>
        {!doubts.length ? <p className="small muted">Aún no hay dudas.</p> : (
          <>
            <div className="chips" style={{ marginBottom: 10 }}>{Object.entries(byPage).sort((a, b) => b[1] - a[1]).map(([k, n]) => <span key={k} className="chip">{k}, {n}</span>)}</div>
            <ul className="doubt-list small">{doubts.slice(0, 30).map((d, i) => <li key={i}>{d.question}{d.page ? <span className="muted">, p. {d.page}</span> : null}</li>)}</ul>
          </>
        )}
      </div>
    </div>
  )
}
