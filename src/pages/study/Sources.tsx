import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { generateCards, uploadSource, verifySource } from '../../lib/study'
import VerifyBadge from '../../components/study/VerifyBadge'
import { useAssistant } from '../../lib/assistant'
import type { StudyPlan, StudySource } from '../../lib/types'
import { Empty, Field, Modal, Skeleton, useToast } from '../../components/ui'
import { Icon } from '../../components/Icon'
import { ACCEPT, ACCEPT_LABEL } from '../../lib/extract'
import Rename from '../../components/Rename'

interface Hit { source_id: string; title: string; page: number | null; content: string; rank: number }

/** Biblioteca de fuentes: libros, guías y artículos subidos, con búsqueda en su texto. */
export default function Sources() {
  const { profile } = useAuth()
  const toast = useToast()
  const assistant = useAssistant()
  const [params, setParams] = useSearchParams()
  const planId = params.get('plan')
  const [plans, setPlans] = useState<StudyPlan[]>([])
  const [list, setList] = useState<StudySource[] | null>(null)
  const [status, setStatus] = useState('')
  const [cards, setCards] = useState<StudySource | null>(null)
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Hit[] | null>(null)
  const [target, setTarget] = useState(planId ?? '')
  useEffect(() => setTarget(planId ?? ''), [planId])

  const load = () => {
    let query = supabase.from('study_sources').select('*').order('created_at', { ascending: false })
    if (planId) query = query.eq('plan_id', planId)
    query.then(({ data }) => setList((data as StudySource[]) ?? []))
  }
  useEffect(() => { load(); setHits(null) }, [planId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { supabase.from('study_plans').select('*').order('created_at').then(({ data }) => setPlans((data as StudyPlan[]) ?? [])) }, [])

  const upload = async (files: FileList | null) => {
    for (const f of Array.from(files ?? [])) {
      try {
        const r = await uploadSource(f, { plan_id: target || null }, setStatus)
        toast(`${f.name}: ${r.pages ? `${r.pages} páginas, ` : ''}${r.fragments} fragmentos`)
        load()
        // Toda fuente nueva se verifica: si resulta dudosa, no se usa para generar material.
        setStatus(`Verificando ${f.name} con búsqueda web`)
        const v = await verifySource(r.id)
        if (v.error) toast(`${f.name}: no se pudo verificar (${v.error})`)
        else toast(`${f.name}: ${v.status === 'verificada' ? 'verificada' : v.status === 'dudosa' ? 'dudosa, no se usará para generar material' : 'verificada con observaciones'}`)
      } catch (e) { toast((e as Error).message) }
    }
    setStatus(''); load()
  }

  const search = async () => {
    if (!q.trim()) { setHits(null); return }
    const { data } = await supabase.rpc('search_chunks', { q, p_plan: planId, n: 12 })
    setHits((data as Hit[]) ?? [])
  }

  const remove = async (s: StudySource) => {
    if (!confirm(`¿Eliminar ${s.title}? Las tarjetas creadas se conservan. Se puede restaurar en Eliminados durante 30 días.`)) return
    await supabase.from('study_sources').delete().eq('id', s.id)
    load()
  }

  return (
    <>
      <div className="page-head">
        <div><div className="eyebrow">Estudio</div><h1>Fuentes</h1><p className="muted small" style={{ marginTop: 6 }}>Libros, guías y artículos. Cada fuente se verifica con búsqueda web y se usa solo en el plan al que pertenece.</p></div>
        <select className="select" style={{ maxWidth: 260 }} value={planId ?? ''} onChange={(e) => setParams(e.target.value ? { plan: e.target.value } : {})}>
          <option value="">Todas mis fuentes</option>
          {plans.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
        </select>
      </div>

      <div className="row wrap" style={{ marginBottom: 10, gap: 10 }}>
        <span className="small muted">Subir para</span>
        <select className="select" style={{ maxWidth: 300 }} value={target} onChange={(e) => setTarget(e.target.value)} disabled={!!status}>
          <option value="">Uso personal, sin plan</option>
          {plans.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
        </select>
        <span className="tiny muted">{target ? 'Se usará solo para las guías, tarjetas y exámenes de ese plan.' : 'Elige un plan para que se use al estudiarlo.'}</span>
      </div>
      <label className={`dropzone${status ? ' busy' : ''}`}>
        <Icon name="upload" />
        <span>{status || `Sube ${ACCEPT_LABEL}. Libros completos se leen en el navegador; los PDF escaneados (hasta 16 MB) y las fotos se transcriben.`}</span>
        <input type="file" accept={ACCEPT} multiple hidden disabled={!!status} onChange={(e) => upload(e.target.files)} />
      </label>

      <div className="row" style={{ margin: '20px 0 12px' }}>
        <input className="input" placeholder="Buscar en el texto de las fuentes" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} />
        <button className="btn ghost" onClick={search}><Icon name="search" />Buscar</button>
      </div>
      {hits && (
        <div className="stack" style={{ marginBottom: 24 }}>
          {!hits.length ? <p className="small muted">Sin coincidencias</p> : hits.map((h, k) => (
            <div key={k} className="card hit">
              <div className="tiny muted">{h.title}{h.page ? `, página ${h.page}` : ''}</div>
              <p className="small">{h.content.slice(0, 420)}{h.content.length > 420 ? '...' : ''}</p>
              <button className="btn quiet sm" onClick={() => assistant.show(`Explícame este fragmento de ${h.title}${h.page ? ` (página ${h.page})` : ''}: "${h.content.slice(0, 600)}"`)}><Icon name="ask" />Preguntar</button>
            </div>
          ))}
        </div>
      )}

      {!list ? <Skeleton n={3} h={52} /> : !list.length ? <Empty icon="book">Sin fuentes{planId ? ' en este plan' : ''}</Empty> : (
        <div className="list">
          {list.map((s) => (
            <div key={s.id} className="list-row source-row">
              <div style={{ minWidth: 0 }}>
                <div className="strong clamp">{s.title}</div>
                <div className="tiny muted">{s.kind.toUpperCase()}{s.pages ? `, ${s.pages} páginas` : ''}{s.chars ? `, ${Math.round(s.chars / 1000)} mil caracteres` : ''}{!planId ? `, ${plans.find((p) => p.id === s.plan_id)?.title ?? 'sin plan'}` : ''}</div>
              </div>
              <div className="row" style={{ gap: 4 }}>
                <VerifyBadge source={s} canVerify={s.user_id === profile?.id} onDone={load} />
                <button className="btn quiet sm" onClick={() => setCards(s)}><Icon name="cards" />Tarjetas</button>
                {s.topic_id && <Link className="btn quiet sm" to={`/estudio/tema/${s.topic_id}`}>Tema</Link>}
                {s.user_id === profile?.id && <Rename table="study_sources" id={s.id} value={s.title} max={300} what="nombre de la fuente" className="icon-btn sm" onDone={load} />}
                {s.user_id === profile?.id && <button className="icon-btn sm" aria-label="Eliminar" onClick={() => remove(s)}><Icon name="trash" /></button>}
              </div>
            </div>
          ))}
        </div>
      )}
      {cards && <CardsFromSource source={cards} onClose={() => setCards(null)} />}
    </>
  )
}

function CardsFromSource({ source, onClose }: { source: StudySource; onClose: () => void }) {
  const toast = useToast()
  const [from, setFrom] = useState(1)
  const [to, setTo] = useState(Math.min(source.pages ?? 30, 30))
  const [n, setN] = useState(20)
  const [focus, setFocus] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true)
    const r = await generateCards({ source_id: source.id, from: source.pages ? from : undefined, to: source.pages ? to : undefined, n, focus, plan_id: source.plan_id })
    setBusy(false)
    if ('error' in r && r.error) toast(r.error)
    else { toast(`${(r as { count: number }).count} tarjetas agregadas a tu repaso`); onClose() }
  }
  return (
    <Modal title={`Tarjetas de ${source.title}`} onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Cancelar</button><button className="btn primary" disabled={busy || (!!source.pages && to < from)} onClick={go}>{busy ? 'Creando' : 'Crear'}</button></>}>
      <div className="form-grid">
        {source.pages && (
          <>
            <Field label="Desde la página"><input type="number" className="input" min={1} max={source.pages} value={from} onChange={(e) => setFrom(Number(e.target.value))} /></Field>
            <Field label="Hasta la página"><input type="number" className="input" min={from} max={source.pages} value={to} onChange={(e) => setTo(Number(e.target.value))} /></Field>
          </>
        )}
        <Field label="Cantidad"><input type="number" className="input" min={5} max={60} value={n} onChange={(e) => setN(Number(e.target.value))} /></Field>
        <Field label="Enfoque" hint="Opcional" full><input className="input" value={focus} onChange={(e) => setFocus(e.target.value)} /></Field>
      </div>
      {source.pages && <p className="tiny muted" style={{ marginTop: 10 }}>Para un libro, trabaja por capítulos de 20 a 40 páginas.</p>}
    </Modal>
  )
}
