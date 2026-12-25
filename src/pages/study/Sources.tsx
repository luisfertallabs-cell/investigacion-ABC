import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { copyToDrive, generateCards, reviewTopic, uploadSource, verifySource } from '../../lib/study'
import { getToken, googleConfigured } from '../../lib/google'
import GenerateModal from '../../components/study/Generate'
import VerifyBadge from '../../components/study/VerifyBadge'
import { useAssistant } from '../../lib/assistant'
import type { StudyPlan, StudySource } from '../../lib/types'
import { Empty, Skeleton, useToast } from '../../components/ui'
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
  const [autoCards, setAutoCards] = useState(() => localStorage.getItem('sara-auto-cards') !== 'no')
  const [toDrive, setToDrive] = useState(() => localStorage.getItem('sara-to-drive') !== 'no')
  useEffect(() => setTarget(planId ?? ''), [planId])

  const load = () => {
    let query = supabase.from('study_sources').select('*').order('created_at', { ascending: false })
    if (planId) query = query.eq('plan_id', planId)
    query.then(({ data }) => setList((data as StudySource[]) ?? []))
  }
  useEffect(() => { load(); setHits(null) }, [planId]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { supabase.from('study_plans').select('*').order('created_at').then(({ data }) => setPlans((data as StudyPlan[]) ?? [])) }, [])

  const upload = async (files: FileList | null) => {
    const list = Array.from(files ?? [])
    if (!list.length || !profile) return
    // El permiso de Google se pide en el mismo clic, antes de leer los archivos.
    let drive = toDrive && googleConfigured
    if (drive) { try { await getToken() } catch (e) { toast(`Google Drive: ${(e as Error).message}`); drive = false } }
    for (const f of list) {
      try {
        const r = await uploadSource(f, { plan_id: target || null }, setStatus)
        toast(`${f.name}: ${r.pages ? `${r.pages} páginas, ` : ''}${r.fragments} fragmentos`)
        load()
        if (drive) {
          setStatus(`Guardando ${f.name} en tu carpeta SARA de Google Drive`)
          try {
            const d = await copyToDrive(f, r.id, profile.id, profile.drive_folder_id)
            if (d.folder.created) toast('Se creó la carpeta SARA en tu Google Drive')
          } catch (e) { toast(`${f.name}: no se guardó en Drive (${(e as Error).message})`) }
        }
        // Toda fuente nueva se verifica: si resulta dudosa, no se usa para generar material.
        setStatus(`Verificando ${f.name} con búsqueda web`)
        const v = await verifySource(r.id)
        if (v.error) toast(`${f.name}: no se pudo verificar (${v.error})`)
        else toast(`${f.name}: ${v.status === 'verificada' ? 'verificada' : v.status === 'dudosa' ? 'dudosa, no se usará para generar material' : 'verificada con observaciones'}`)
        if (autoCards && v.status !== 'dudosa') {
          // Artículos y capítulos se convierten en tarjetas al subirlos; los libros, por capítulos.
          if ((r.pages ?? 0) > 40 || r.fragments > 70) toast(`${f.name} es extenso: crea tarjetas por capítulo con el botón Tarjetas`)
          else {
            const title = f.name.replace(/\.[^.]+$/, '')
            const topic = target ? null : await reviewTopic(profile.id, title).catch(() => null)
            const c = await generateCards({ source_id: r.id, topic, n: 20, level: 0, diagrams: true, plan_id: target || null }, (t) => setStatus(`${f.name}: ${t.toLowerCase()}`))
            if ('error' in c && c.error) toast(`${f.name}: no se crearon tarjetas (${c.error})`)
            else toast(`${f.name}: ${c.count} tarjetas listas para repasar`)
          }
        }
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
        <span className="tiny muted">{target ? 'Se usará solo para las guías, tarjetas y exámenes de ese plan.' : 'Sin plan, cada artículo queda como tema en Temas de repaso.'}</span>
      </div>
      <div className="row wrap" style={{ marginBottom: 10, gap: 18 }}>
        <label className="check small"><input type="checkbox" checked={autoCards} disabled={!!status} onChange={(e) => { setAutoCards(e.target.checked); localStorage.setItem('sara-auto-cards', e.target.checked ? 'si' : 'no') }} />Crear tarjetas al subir un artículo o capítulo</label>
        {googleConfigured
          ? <label className="check small"><input type="checkbox" checked={toDrive} disabled={!!status} onChange={(e) => { setToDrive(e.target.checked); localStorage.setItem('sara-to-drive', e.target.checked ? 'si' : 'no') }} />Guardar el archivo en mi carpeta SARA de Google Drive</label>
          : <span className="tiny muted">Para guardar copias en Google Drive, el sitio necesita el Client ID de Google.</span>}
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
                {s.drive_url && <a className="btn quiet sm" href={s.drive_url} target="_blank" rel="noreferrer noopener" title="Abrir el archivo en Google Drive"><Icon name="folder" />Drive</a>}
                <button className="btn quiet sm" onClick={() => setCards(s)}><Icon name="cards" />Tarjetas</button>
                {s.topic_id && <Link className="btn quiet sm" to={`/estudio/tema/${s.topic_id}`}>Tema</Link>}
                {s.user_id === profile?.id && <Rename table="study_sources" id={s.id} value={s.title} max={300} what="nombre de la fuente" className="icon-btn sm" onDone={load} />}
                {s.user_id === profile?.id && <button className="icon-btn sm" aria-label="Eliminar" onClick={() => remove(s)}><Icon name="trash" /></button>}
              </div>
            </div>
          ))}
        </div>
      )}
      {cards && <GenerateModal source={cards} onClose={() => setCards(null)} />}
    </>
  )
}
