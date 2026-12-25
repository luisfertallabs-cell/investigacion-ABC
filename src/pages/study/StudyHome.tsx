import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { ACCEPT, ACCEPT_LABEL } from '../../lib/extract'
import { isAdmin, usePrograms } from '../../lib/programs'
import { monthKey, monthLabel, proposePlan, readDocument, saveTopics, type PlanProposal } from '../../lib/study'
import { fmtDate, isoDate, today } from '../../lib/format'
import { loadProgress, nextTopic, percent, type TopicStatus } from '../../lib/progress'
import type { StudyPlan, StudyTopic } from '../../lib/types'
import { Empty, Field, Modal, Skeleton, useToast } from '../../components/ui'
import { Icon } from '../../components/Icon'
import MotivationPanel from '../../components/study/Motivation'
import QuickStudy from '../../components/study/QuickStudy'
import TopicBox from '../../components/study/TopicBox'
import { RequestPlanModal, SendPlanModal, SharesPanel } from '../../components/study/PlanShare'

export default function StudyHome() {
  const { profile } = useAuth()
  const nav = useNavigate()
  const [plans, setPlans] = useState<StudyPlan[] | null>(null)
  const [topics, setTopics] = useState<StudyTopic[]>([])
  const [counts, setCounts] = useState({ due: 0, cards: 0, sources: 0 })
  const [lastScore, setLastScore] = useState<number | null>(null)
  const [creating, setCreating] = useState(false)
  const [allTopics, setAllTopics] = useState<StudyTopic[]>([])
  const [progress, setProg] = useState<Map<string, TopicStatus>>(new Map())
  const [asking, setAsking] = useState(false)
  const [shareKey, setShareKey] = useState(0)
  const [sharing, setSharing] = useState(false)
  const [sharePlan, setSharePlan] = useState<StudyPlan | null>(null)

  const load = async () => {
    if (!profile) return
    const t = isoDate(today())
    const [{ data: ps }, { count: due }, { count: cards }, { count: sources }, { data: att }] = await Promise.all([
      supabase.from('study_plans').select('*').order('created_at', { ascending: false }),
      supabase.from('flashcards').select('*', { count: 'exact', head: true }).eq('user_id', profile.id).eq('suspended', false).lte('due', t),
      supabase.from('flashcards').select('*', { count: 'exact', head: true }).eq('user_id', profile.id),
      supabase.from('study_sources').select('*', { count: 'exact', head: true }),
      supabase.from('quiz_attempts').select('score').eq('user_id', profile.id).order('created_at', { ascending: false }).limit(1),
    ])
    const list = (ps as StudyPlan[]) ?? []
    setPlans(list)
    setCounts({ due: due ?? 0, cards: cards ?? 0, sources: sources ?? 0 })
    setLastScore((att?.[0]?.score as number | null) ?? null)
    if (list.length) {
      const ids = list.map((p) => p.id)
      const [{ data: ts }, prog] = await Promise.all([
        supabase.from('study_topics').select('id,plan_id,parent_id,month,title,summary,position').in('plan_id', ids).is('parent_id', null).order('position').limit(2000),
        loadProgress(ids),
      ])
      const all = (ts as StudyTopic[]) ?? []
      setAllTopics(all)
      setProg(prog)
      setTopics(all.filter((t) => t.month === monthKey()))
    } else { setTopics([]); setAllTopics([]) }
  }
  useEffect(() => { load() }, [profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">Estudio</div>
          <h1>Estudio</h1>
        </div>
        <div className="row wrap">
          <button className="btn ghost" onClick={() => setCreating(true)}><Icon name="plus" />Generar plan de estudio</button>
          <button className="btn ghost" disabled={!plans?.some((p) => p.user_id === profile?.id)} onClick={() => setSharing(true)}><Icon name="send" />Compartir plan</button>
          <button className="btn ghost" onClick={() => setAsking(true)}><Icon name="users" />Pedir un plan</button>
          <Link to="/estudio/sistemas" className="btn ghost"><Icon name="compass" />Por sistemas</Link>
        </div>
      </div>

      <TopicBox />
      <QuickStudy />
      <MotivationPanel />

      <div className="grid three stagger">
        <Link to="/estudio/repaso" className="card link stat">
          <span>Tarjetas para hoy</span>
          <b>{counts.due}</b>
          <span>{counts.cards} en tu mazo</span>
        </Link>
        <div className="card stat">
          <span>Temas de {monthLabel(monthKey()).toLowerCase()}</span>
          <b>{topics.length}</b>
          <span>{plans?.length ?? 0} {plans?.length === 1 ? 'plan' : 'planes'} de estudio</span>
        </div>
        <Link to="/estudio/fuentes" className="card link stat">
          <span>Fuentes</span>
          <b>{counts.sources}</b>
          <span>{lastScore !== null ? `Última evaluación ${Math.round(lastScore)} de 100` : 'Libros, guías y artículos'}</span>
        </Link>
      </div>

      <section className="section">
        <div className="section-head"><h2>Este mes</h2></div>
        {!plans ? <Skeleton n={2} h={60} /> : !topics.length ? (
          <Empty icon="book">{plans.length ? 'Sin temas asignados a este mes' : 'Crea un plan de estudio: pega o sube el programa del año y la plataforma lo divide por meses, temas y subtemas.'}</Empty>
        ) : (
          <div className="list stagger">
            {topics.map((t) => (
              <Link key={t.id} to={`/estudio/tema/${t.id}`} className={`list-row${progress.get(t.id) === 'dominado' ? ' mastered' : ''}`}>
                <div>
                  <div className="strong">{progress.get(t.id) === 'dominado' && <Icon name="check" />}{t.title}</div>
                  {t.summary && <div className="small muted clamp">{t.summary}</div>}
                </div>
                <Icon name="chevron" />
              </Link>
            ))}
          </div>
        )}
      </section>

      <SharesPanel plans={plans ?? []} reloadKey={shareKey} onChange={load} />

      <section className="section">
        <div className="section-head"><h2>Planes</h2></div>
        {!plans ? <Skeleton n={2} /> : !plans.length ? null : (
          <div className="grid auto stagger">
            {plans.map((p) => {
              const pts = allTopics.filter((t) => t.plan_id === p.id)
              const st = percent(pts, progress)
              const nx = nextTopic(pts, progress)
              return (
              <Link key={p.id} to={`/estudio/plan/${p.id}`} className="card link">
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <h3>{p.title}</h3>
                  {p.program_id && <span className="chip">Programa</span>}
                </div>
                {p.description && <p className="small muted clamp" style={{ marginTop: 6 }}>{p.description}</p>}
                <p className="tiny muted" style={{ marginTop: 10 }}>
                  {p.start_date ? `${fmtDate(p.start_date, { month: 'short', year: 'numeric' })} al ${fmtDate(p.end_date, { month: 'short', year: 'numeric' })}` : 'Sin periodo'}
                  {p.user_id !== profile?.id ? ', compartido contigo' : p.copied_at ? `, copia recibida el ${fmtDate(p.copied_at)}` : ''}
                </p>
                {st.total > 0 && (
                  <>
                    <div className="mini-progress"><i style={{ width: `${st.pct}%` }} /></div>
                    <p className="tiny muted" style={{ marginTop: 8 }}>{st.done} de {st.total} temas dominados{nx ? `, sigue: ${nx.title}` : ', completo'}</p>
                  </>
                )}
                <span className="row" style={{ marginTop: 10, gap: 8 }}>
                  {nx && <span className="btn ghost sm" role="link" onClick={(e) => { e.preventDefault(); nav(`/estudio/tema/${nx.id}`) }}><Icon name="arrow" />Continuar</span>}
                  <span className="btn quiet sm" role="link" onClick={(e) => { e.preventDefault(); nav(`/estudio/repaso?plan=${p.id}`) }}>Repasar</span>
                </span>
              </Link>
              )
            })}
          </div>
        )}
      </section>

      {creating && <NewPlan onClose={() => setCreating(false)} />}
      {sharing && (
        <Modal title="Compartir plan" onClose={() => setSharing(false)}>
          <div className="stack" style={{ gap: 8 }}>
            {(plans ?? []).filter((p) => p.user_id === profile?.id).map((p) => (
              <button key={p.id} className="btn ghost" style={{ justifyContent: 'flex-start' }} onClick={() => { setSharing(false); setSharePlan(p) }}><Icon name="book" />{p.title}</button>
            ))}
          </div>
        </Modal>
      )}
      {sharePlan && <SendPlanModal plan={sharePlan} onClose={() => setSharePlan(null)} />}
      {asking && <RequestPlanModal onClose={() => setAsking(false)} onDone={() => setShareKey((k) => k + 1)} />}
    </>
  )
}

function NewPlan({ onClose }: { onClose: () => void }) {
  const { profile, isCoordinator } = useAuth()
  const { items: programs } = usePrograms(profile?.id)
  const toast = useToast()
  const nav = useNavigate()
  const y = today().getFullYear()
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [start, setStart] = useState(`${y}-03-01`)
  const [end, setEnd] = useState(`${y + 1}-02-28`)
  const [programId, setProgramId] = useState('')
  const [text, setText] = useState('')
  const [proposal, setProposal] = useState<PlanProposal | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const admin = (programs ?? []).filter((p) => isAdmin(p, isCoordinator))

  const readFiles = async (files: File[]) => {
    setError('')
    const parts: string[] = []
    for (const f of files) {
      try {
        const x = await readDocument(f, setBusy)
        const t = x.pages.map((p) => p.text).join('\n\n').trim()
        if (t.length < 40) setError(`No se encontró texto en ${f.name}`)
        else parts.push(t)
      } catch (e) { setError(e instanceof Error ? e.message : `No se pudo leer ${f.name}`) }
    }
    if (parts.length) {
      setText((prev) => [prev.trim(), ...parts].filter(Boolean).join('\n\n').slice(0, 60000))
      if (!title) setTitle(files[0].name.replace(/\.[^.]+$/, ''))
      setProposal(null)
    }
    setBusy('')
  }

  const propose = async () => {
    setError('')
    const r = await proposePlan({ title, text, start, end }, setBusy)
    setBusy('')
    if (r.error !== undefined) setError(r.error)
    else setProposal(r.data)
  }

  const save = async () => {
    setBusy('Guardando'); setError('')
    const { data, error: e } = await supabase.from('study_plans').insert({
      title: title.trim(), description: description.trim(), start_date: start || null, end_date: end || null,
      program_id: programId || null, source_text: text.slice(0, 60000),
    }).select('id').single()
    if (e || !data) { setBusy(''); setError(e?.message ?? 'No se pudo crear'); return }
    if (proposal) await saveTopics(data.id, proposal)
    toast('Plan creado')
    nav(`/estudio/plan/${data.id}`)
  }

  return (
    <Modal title="Nuevo plan de estudio" onClose={onClose} wide footer={
      <>
        <button className="btn ghost" onClick={onClose}>Cancelar</button>
        {!proposal && <button className="btn ghost" disabled={!title.trim() || !!busy || text.trim().length < 20} onClick={propose}>Proponer temas</button>}
        <button className="btn primary" disabled={!title.trim() || !!busy} onClick={save}>{proposal ? 'Guardar plan' : 'Crear sin temas'}</button>
      </>
    }>
      <div className="form-grid">
        <Field label="Nombre" required full><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Cirugía General R2, 2027 al 2028" /></Field>
        <Field label="Inicio"><input type="date" className="input" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field label="Fin"><input type="date" className="input" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
        <Field label="Descripción" full><input className="input" value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        {admin.length > 0 && (
          <Field label="Compartir con un programa" hint="Sus integrantes verán temas, guías, fuentes y evaluaciones compartidas" full>
            <select className="select" value={programId} onChange={(e) => setProgramId(e.target.value)}>
              <option value="">Solo para mí</option>
              {admin.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Programa académico" hint={`Pega el temario del año o sube ${ACCEPT_LABEL}; se usa para proponer temas por mes`} full>
          <textarea className="textarea" rows={7} value={text} onChange={(e) => setText(e.target.value)} placeholder="Marzo: abdomen agudo, apendicitis, colecistitis..." />
        </Field>
        <div className="full row wrap">
          <label className="btn ghost sm"><Icon name="up" />Subir archivos<input type="file" accept={ACCEPT} multiple hidden disabled={!!busy} onChange={(e) => { const fs = Array.from(e.target.files ?? []); e.target.value = ''; if (fs.length) readFiles(fs) }} /></label>
          {busy && <span className="small muted thinking">{busy}</span>}
        </div>
        {error && <p className="error full">{error}</p>}
        {proposal && (
          <div className="full stack" style={{ gap: 10 }}>
            <div className="strong small">{proposal.topics.length} temas propuestos</div>
            <div className="proposal-list">
              {proposal.topics.map((t, k) => (
                <div key={k} className="small">
                  <span className="muted">{monthLabel(`${t.month}-01`)}</span> <span className="strong">{t.title}</span>
                  <span className="muted">{t.subtopics.length ? `, ${t.subtopics.map((x) => x.title).join(', ')}` : ''}</span>
                </div>
              ))}
            </div>
            <button className="btn quiet sm" onClick={() => setProposal(null)}>Descartar propuesta</button>
          </div>
        )}
      </div>
    </Modal>
  )
}
