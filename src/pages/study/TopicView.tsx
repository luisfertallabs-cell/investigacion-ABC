import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { ia } from '../../lib/ia'
import { monthLabel, saveAIRefs, uploadSource, verifySource } from '../../lib/study'
import { LEVELS } from '../../lib/srs'
import { createDoc, getToken, googleConfigured, saraFolder } from '../../lib/google'
import { Diagram } from '../../components/study/Diagram'
import GenerateModal from '../../components/study/Generate'
import VerifyBadge from '../../components/study/VerifyBadge'
import { StudyThisButton } from '../../components/study/Motivation'
import { useAssistant, useAssistantTopic } from '../../lib/assistant'
import { fmtDate } from '../../lib/format'
import { loadProgress, setProgress, type TopicStatus } from '../../lib/progress'
import type { Flashcard, Presentation, Quiz, QuizQuestion, Slide, StudySource, StudyTopic } from '../../lib/types'
import { Empty, Field, Modal, Skeleton, useToast } from '../../components/ui'
import { Markdown } from '../../components/Markdown'
import { Icon } from '../../components/Icon'
import { ACCEPT, ACCEPT_LABEL } from '../../lib/extract'
import SlideDeck, { outline } from '../../components/study/SlideDeck'
import RefManager from '../../components/refs/RefManager'
import CaptureTools, { appendText } from '../../components/capture/CaptureTools'
import Rename from '../../components/Rename'

type Tab = 'guia' | 'tarjetas' | 'presentacion' | 'practica' | 'fuentes' | 'referencias'
const TABS: { value: Tab; label: string }[] = [
  { value: 'guia', label: 'Guía' },
  { value: 'tarjetas', label: 'Tarjetas' },
  { value: 'presentacion', label: 'Presentación' },
  { value: 'practica', label: 'Práctica' },
  { value: 'fuentes', label: 'Fuentes' },
  { value: 'referencias', label: 'Referencias' },
]
type Cited = { url: string; title: string }[]

export default function TopicView() {
  const { id } = useParams()
  const nav = useNavigate()
  const [topic, setTopic] = useState<StudyTopic | null | undefined>(undefined)
  const [subs, setSubs] = useState<StudyTopic[]>([])
  const [editor, setEditor] = useState(false)
  const [tab, setTab] = useState<Tab>('guia')
  const [status, setStatus] = useState<TopicStatus | null>(null)
  const toastTop = useToast()
  const assistant = useAssistant()
  useAssistantTopic(topic?.id, topic?.title)

  const load = async () => {
    const { data } = await supabase.from('study_topics').select('*').eq('id', id).maybeSingle()
    setTopic((data as StudyTopic) ?? null)
    if (!data) return
    const [{ data: s }, { data: can }] = await Promise.all([
      supabase.from('study_topics').select('*').eq('parent_id', id).order('position'),
      supabase.rpc('can_edit_plan', { p: data.plan_id }),
    ])
    setSubs((s as StudyTopic[]) ?? [])
    setEditor(!!can)
    setStatus((await loadProgress([data.plan_id])).get(data.id) ?? null)
  }
  const toggleStatus = async () => {
    const was = status
    const now: TopicStatus | null = status === 'dominado' ? null : 'dominado'
    setStatus(now)
    const err = await setProgress(String(id), now)
    if (err) { toastTop(err); setStatus(was) }
    else if (now) toastTop('Tema dominado; tu avance del plan se actualizó')
  }
  useEffect(() => { load() }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (topic === undefined) return <Skeleton n={4} />
  if (!topic) return <Empty icon="book">Tema no encontrado o sin acceso</Empty>

  return (
    <>
      <Link to={topic.parent_id ? `/estudio/tema/${topic.parent_id}` : `/estudio/plan/${topic.plan_id}`} className="back"><Icon name="back" />{topic.parent_id ? 'Tema' : 'Plan'}</Link>
      <div className="page-head">
        <div>
          <div className="eyebrow">{monthLabel(topic.month)}</div>
          <div className="title-row"><h1>{topic.title}</h1>{editor && <Rename table="study_topics" id={topic.id} value={topic.title} what="nombre del tema" onDone={(title) => setTopic({ ...topic, title })} />}</div>
          {topic.summary && <p className="muted" style={{ marginTop: 8, maxWidth: 720 }}>{topic.summary}</p>}
        </div>
        <div className="row">
          {!topic.parent_id && (
            <button className={`btn ${status === 'dominado' ? 'primary' : 'ghost'}`} onClick={toggleStatus} aria-pressed={status === 'dominado'}>
              <Icon name="check" />{status === 'dominado' ? 'Dominado' : 'Marcar dominado'}
            </button>
          )}
          <StudyThisButton target={{ plan_id: topic.plan_id, topic_id: topic.id, title: topic.title }} />
          <button className="btn ghost" onClick={() => assistant.show(`Sobre el tema ${topic.title}: `)}><Icon name="ask" />Preguntar</button>
          {editor && (
            <button className="btn quiet" aria-label="Eliminar tema" title="Eliminar tema" onClick={async () => {
              if (!confirm(`¿Eliminar el tema${subs.length ? ' con sus subtemas' : ''}? Se puede restaurar en Eliminados durante 30 días.`)) return
              await supabase.from('study_topics').delete().eq('id', topic.id)
              nav(topic.parent_id ? `/estudio/tema/${topic.parent_id}` : `/estudio/plan/${topic.plan_id}`)
            }}><Icon name="trash" /></button>
          )}
        </div>
      </div>
      {subs.length > 0 && (
        <div className="row wrap" style={{ marginBottom: 18, gap: 6 }}>
          {subs.map((s) => <Link key={s.id} to={`/estudio/tema/${s.id}`} className="chip">{s.title}</Link>)}
        </div>
      )}
      <div className="tabs" role="tablist">
        {TABS.map((t) => <button key={t.value} role="tab" aria-selected={tab === t.value} className={tab === t.value ? 'on' : ''} onClick={() => setTab(t.value)}>{t.label}</button>)}
      </div>
      <div className="rise" key={tab}>
        {tab === 'guia' && <GuideTab topic={topic} editor={editor} onSaved={load} />}
        {tab === 'tarjetas' && <CardsTab topic={topic} />}
        {tab === 'presentacion' && <SlidesTab topic={topic} editor={editor} />}
        {tab === 'practica' && <PracticeTab topic={topic} subs={subs} editor={editor} />}
        {tab === 'fuentes' && <SourcesTab topic={topic} />}
        {tab === 'referencias' && <RefManager scope={{ topic_id: topic.id }} canEdit={editor} searchHint={topic.title} />}
      </div>
    </>
  )
}

function GuideTab({ topic, editor, onSaved }: { topic: StudyTopic; editor: boolean; onSaved: () => void }) {
  const toast = useToast()
  const { profile } = useAuth()
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<{ guide: string; refs: Record<string, unknown>[]; cited: Cited } | null>(null)
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(topic.guide)

  const make = async () => {
    setBusy(true)
    const r = await ia<{ guide: string; refs: Record<string, unknown>[]; cited: Cited }>('guide', { topic_id: topic.id })
    setBusy(false)
    if (r.error !== undefined) { toast(r.error); return }
    if (editor) {
      await supabase.from('study_topics').update({ guide: r.data.guide.slice(0, 60000) }).eq('id', topic.id)
      const n = await saveAIRefs(r.data.refs, { topic_id: topic.id })
      toast(n ? `Guía guardada con ${n} referencias` : 'Guía guardada')
      onSaved()
    }
    setDraft(r.data)
  }

  const shown = draft?.guide ?? topic.guide
  const paper = useRef<HTMLElement>(null)
  // Con el Client ID de Google se crea el documento en la carpeta SARA; sin él, se copia con formato y se abre un documento nuevo.
  const toDocs = async () => {
    const html = `<h1>${topic.title.replace(/</g, '&lt;')}</h1>${paper.current?.innerHTML.replace(/<svg[\s\S]*?<\/svg>/g, '') ?? ''}`
    if (googleConfigured && profile) {
      try {
        await getToken()
        const folder = await saraFolder(profile.drive_folder_id ?? localStorage.getItem(`sara-drive-${profile.id}`))
        if (folder.id !== profile.drive_folder_id) { localStorage.setItem(`sara-drive-${profile.id}`, folder.id); await supabase.from('profiles').update({ drive_folder_id: folder.id }).eq('id', profile.id) }
        const d = await createDoc(`Guía, ${topic.title}`, html, folder.id)
        window.open(d.webViewLink, '_blank', 'noopener')
        toast('Guía guardada en tu carpeta SARA de Google Drive')
        return
      } catch (e) { toast(`Google: ${(e as Error).message}`) }
    }
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([shown], { type: 'text/plain' }) })])
    } catch { await navigator.clipboard.writeText(shown) }
    window.open(`https://docs.google.com/document/create?title=${encodeURIComponent(`Guía, ${topic.title}`)}`, '_blank', 'noopener')
    toast('Guía copiada con formato: pégala en el documento nuevo (los diagramas no se copian)')
  }
  if (busy) return <div className="thinking"><span />Investigando guías y artículos recientes y redactando la guía. Puede tardar un par de minutos.</div>
  if (editing) return (
    <div className="stack">
      <div className="field-capture"><textarea className="textarea" rows={22} value={text} onChange={(e) => setText(e.target.value)} /><CaptureTools onText={(t) => setText((p) => appendText(p, t, '\n\n'))} /></div>
      <div className="row"><button className="btn primary" onClick={async () => { await supabase.from('study_topics').update({ guide: text }).eq('id', topic.id); setEditing(false); onSaved() }}>Guardar</button><button className="btn ghost" onClick={() => setEditing(false)}>Cancelar</button></div>
    </div>
  )
  if (!shown) return (
    <Empty icon="book">
      Sin guía de estudio. El asistente usa tus fuentes y busca guías internacionales y artículos recientes para redactarla con temas, subtemas, puntos clave y perlas.
      <div style={{ marginTop: 14 }}><button className="btn primary" onClick={make}>Generar guía</button></div>
    </Empty>
  )
  return (
    <div className="stack" style={{ gap: 18 }}>
      <div className="row wrap">
        <button className="btn ghost sm" onClick={make}><Icon name="refresh" />{editor ? 'Regenerar' : 'Generar mi versión'}</button>
        {editor && <button className="btn quiet sm" onClick={() => { setText(shown); setEditing(true) }}><Icon name="edit" />Editar</button>}
        <button className="btn quiet sm" onClick={() => { navigator.clipboard.writeText(shown); toast('Guía copiada') }}><Icon name="copy" />Copiar</button>
        <button className="btn quiet sm" onClick={toDocs}><Icon name="doc" />Llevar a Google Docs</button>
      </div>
      <article className="paper" ref={paper}><Markdown text={shown} /></article>
      {draft && draft.cited.length > 0 && (
        <div className="card">
          <div className="eyebrow" style={{ marginBottom: 8 }}>Fuentes consultadas</div>
          <ol className="small cited">{draft.cited.map((c, k) => <li key={k}><a href={c.url} target="_blank" rel="noreferrer">{c.title || c.url}</a></li>)}</ol>
        </div>
      )}
    </div>
  )
}

function CardsTab({ topic }: { topic: StudyTopic }) {
  const toast = useToast()
  const [cards, setCards] = useState<Flashcard[] | null>(null)
  const [gen, setGen] = useState(false)
  const [add, setAdd] = useState(false)
  const [flip, setFlip] = useState<string | null>(null)
  const [level, setLevel] = useState(0)

  const load = () => supabase.from('flashcards').select('*').eq('topic_id', topic.id).order('created_at').then(({ data }) => setCards((data as Flashcard[]) ?? []))
  useEffect(() => { load() }, [topic.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const today = new Date().toISOString().slice(0, 10)
  const due = (cards ?? []).filter((c) => !c.suspended && (!c.stability || c.due <= today)).length
  const shown = (cards ?? []).filter((c) => !level || (c.level ?? 2) === level)

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row wrap">
        <Link to={`/estudio/repaso?tema=${topic.id}`} className="btn primary sm"><Icon name="play" />Repasar{due ? ` ${due}` : ''}</Link>
        <button className="btn ghost sm" onClick={() => setGen(true)}><Icon name="plus" />Crear con IA</button>
        <button className="btn quiet sm" onClick={() => setAdd(true)}><Icon name="plus" />Manual</button>
        <span className="tiny muted">Tus tarjetas son personales; se programan con repetición espaciada.</span>
      </div>
      {!!cards?.length && (
        <div className="pill-row" aria-label="Nivel">
          <button className={`pill${!level ? ' on' : ''}`} onClick={() => setLevel(0)}>Todas<span className="n">{cards.length}</span></button>
          {LEVELS.map((l) => {
            const n = cards.filter((c) => (c.level ?? 2) === l.value).length
            return n ? <button key={l.value} className={`pill${level === l.value ? ' on' : ''}`} title={l.hint} onClick={() => setLevel(l.value)}>{l.value} {l.label}<span className="n">{n}</span></button> : null
          })}
        </div>
      )}
      {!cards ? <Skeleton n={3} h={60} /> : !cards.length ? <Empty icon="cards">Sin tarjetas para este tema</Empty> : (
        <div className="card-grid">
          {shown.map((c) => (
            <div key={c.id} className="flash-wrap">
              <button className={`flash${flip === c.id ? ' back' : ''}`} onClick={() => setFlip(flip === c.id ? null : c.id)}>
                <span className={`level-tag l${c.level ?? 2} tiny`}>{c.level ?? 2}</span>
                <span className="flash-face">{flip === c.id ? c.back : c.front}</span>
                {flip === c.id && c.diagram && <Diagram code={c.diagram} />}
                <span className="tiny muted">{flip === c.id ? (c.source || 'Respuesta') : c.stability ? `Próximo repaso ${fmtDate(c.due, { day: 'numeric', month: 'short' })}` : 'Nueva'}</span>
              </button>
              <button className="icon-btn flash-del" aria-label="Eliminar tarjeta" title="Eliminar tarjeta" onClick={async () => {
                await supabase.from('flashcards').delete().eq('id', c.id)
                setCards((l) => (l ?? []).filter((x) => x.id !== c.id))
                toast('Tarjeta eliminada; puedes restaurarla en Eliminados')
              }}><Icon name="trash" /></button>
            </div>
          ))}
        </div>
      )}
      {gen && <GenerateModal topic={topic} onClose={() => setGen(false)} onDone={load} />}
      {add && <ManualCard topic={topic} onClose={() => setAdd(false)} onSaved={load} />}
    </div>
  )
}

function ManualCard({ topic, onClose, onSaved }: { topic: StudyTopic; onClose: () => void; onSaved: () => void }) {
  const [front, setFront] = useState('')
  const [back, setBack] = useState('')
  const [level, setLevel] = useState(2)
  const save = async (again: boolean) => {
    const { error } = await supabase.from('flashcards').insert({ front, back, level, topic_id: topic.id, plan_id: topic.plan_id })
    if (error) await supabase.from('flashcards').insert({ front, back, topic_id: topic.id, plan_id: topic.plan_id })
    onSaved(); setFront(''); setBack('')
    if (!again) onClose()
  }
  return (
    <Modal title="Nueva tarjeta" onClose={onClose} footer={<><button className="btn ghost" disabled={!front.trim() || !back.trim()} onClick={() => save(true)}>Guardar y otra</button><button className="btn primary" disabled={!front.trim() || !back.trim()} onClick={() => save(false)}>Guardar</button></>}>
      <Field label="Frente" full><div className="field-capture"><textarea className="textarea" rows={3} autoFocus value={front} onChange={(e) => setFront(e.target.value)} /><CaptureTools onText={(t) => setFront((p) => appendText(p, t))} /></div></Field>
      <Field label="Reverso" full><div className="field-capture"><textarea className="textarea" rows={4} value={back} onChange={(e) => setBack(e.target.value)} /><CaptureTools onText={(t) => setBack((p) => appendText(p, t))} /></div></Field>
      <Field label="Dificultad" full group>
        <div className="pill-row">{LEVELS.map((l) => <button type="button" key={l.value} className={`pill${level === l.value ? ' on' : ''}`} title={l.hint} onClick={() => setLevel(l.value)}>{l.value} {l.label}</button>)}</div>
      </Field>
    </Modal>
  )
}

function SlidesTab({ topic, editor }: { topic: StudyTopic; editor: boolean }) {
  const { profile } = useAuth()
  const toast = useToast()
  const [list, setList] = useState<Presentation[] | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [focus, setFocus] = useState('')

  const load = () => supabase.from('presentations').select('*').eq('topic_id', topic.id).order('created_at', { ascending: false }).then(({ data }) => {
    const l = (data as Presentation[]) ?? []
    setList(l)
    setSel((s) => s ?? l[0]?.id ?? null)
  })
  useEffect(() => { load() }, [topic.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const make = async () => {
    setBusy(true)
    const r = await ia<{ title: string; slides: Slide[]; refs: Record<string, unknown>[]; cited: Cited }>('slides', { topic_id: topic.id, focus })
    if (r.error !== undefined) { setBusy(false); toast(r.error); return }
    const { data, error } = await supabase.from('presentations').insert({ topic_id: topic.id, title: r.data.title || topic.title, slides: r.data.slides, sources: r.data.cited.slice(0, 30), shared: editor }).select('id').single()
    if (editor) await saveAIRefs(r.data.refs, { topic_id: topic.id })
    setBusy(false)
    if (error) toast(error.message)
    else { setSel(data.id); load() }
  }

  const cur = list?.find((p) => p.id === sel)
  if (busy) return <div className="thinking"><span />Preparando la presentación con literatura actual</div>
  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="row wrap">
        <input className="input sm" style={{ maxWidth: 320 }} placeholder="Enfoque opcional: sesión de 15 minutos para R1" value={focus} onChange={(e) => setFocus(e.target.value)} />
        <button className="btn ghost sm" onClick={make}><Icon name="slides" />Nueva presentación</button>
        {list && list.length > 1 && (
          <select className="select sm" value={sel ?? ''} onChange={(e) => setSel(e.target.value)}>
            {list.map((p) => <option key={p.id} value={p.id}>{p.title}, {fmtDate(p.created_at, { day: 'numeric', month: 'short' })}</option>)}
          </select>
        )}
      </div>
      {!list ? <Skeleton n={1} h={300} /> : !cur ? <Empty icon="slides">Sin presentaciones. Genera una para clase o sesión con estructura, puntos clave y referencias actuales.</Empty> : (
        <>
          <SlideDeck title={cur.title} slides={cur.slides} sources={cur.sources} />
          <div className="row wrap">
            <button className="btn quiet sm" onClick={() => { navigator.clipboard.writeText(outline(cur.title, cur.slides, cur.sources)); toast('Esquema copiado') }}><Icon name="copy" />Copiar esquema</button>
            <a className="btn quiet sm" href="https://docs.google.com/presentation/create" target="_blank" rel="noreferrer" onClick={() => navigator.clipboard.writeText(outline(cur.title, cur.slides, cur.sources))}><Icon name="link" />Abrir en Google Slides</a>
            {cur.user_id === profile?.id && <button className="btn quiet sm" onClick={async () => { await supabase.from('presentations').delete().eq('id', cur.id); setSel(null); load(); toast('Presentación eliminada; puedes restaurarla en Eliminados') }}><Icon name="trash" />Eliminar</button>}
          </div>
        </>
      )}
    </div>
  )
}

function PracticeTab({ topic, subs, editor }: { topic: StudyTopic; subs: StudyTopic[]; editor: boolean }) {
  const toast = useToast()
  const nav = useNavigate()
  const [quizzes, setQuizzes] = useState<Quiz[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [mcq, setMcq] = useState(10)
  const [open, setOpen] = useState(2)

  useEffect(() => {
    supabase.from('quizzes').select('*').eq('topic_id', topic.id).order('created_at', { ascending: false }).then(({ data }) => setQuizzes((data as Quiz[]) ?? []))
  }, [topic.id])

  const make = async () => {
    setBusy(true)
    const r = await ia<{ title: string; questions: QuizQuestion[] }>('quiz', { topic_ids: [topic.id, ...subs.map((s) => s.id)], kind: 'practica', n_mcq: mcq, n_open: open })
    if (r.error !== undefined) { setBusy(false); toast(r.error); return }
    const { data, error } = await supabase.from('quizzes').insert({ plan_id: topic.plan_id, topic_id: topic.id, title: r.data.title || `Práctica: ${topic.title}`, kind: 'practica', month: topic.month, shared: false, questions: r.data.questions }).select('id').single()
    setBusy(false)
    if (error) toast(error.message); else nav(`/estudio/evaluacion/${data.id}`)
  }

  return (
    <div className="stack" style={{ gap: 16 }}>
      <div className="card row wrap" style={{ gap: 12 }}>
        <Field label="Opción múltiple"><input type="number" className="input sm" min={0} max={40} value={mcq} onChange={(e) => setMcq(Number(e.target.value))} /></Field>
        <Field label="Abiertas"><input type="number" className="input sm" min={0} max={10} value={open} onChange={(e) => setOpen(Number(e.target.value))} /></Field>
        <button className="btn primary" disabled={busy || mcq + open === 0} onClick={make} style={{ alignSelf: 'flex-end' }}>{busy ? 'Preparando' : 'Nueva práctica'}</button>
        <span className="tiny muted" style={{ alignSelf: 'flex-end' }}>Las abiertas se califican con retroalimentación{editor ? '' : ''}.</span>
      </div>
      {!quizzes ? <Skeleton n={2} h={50} /> : !quizzes.length ? <Empty icon="quiz">Sin prácticas de este tema</Empty> : (
        <div className="list">
          {quizzes.map((q) => (
            <Link key={q.id} to={`/estudio/evaluacion/${q.id}`} className="list-row">
              <div><div className="strong">{q.title}</div><div className="tiny muted">{q.questions.length} preguntas, {fmtDate(q.created_at)}</div></div>
              <Icon name="chevron" />
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}

function SourcesTab({ topic }: { topic: StudyTopic }) {
  const toast = useToast()
  const { profile } = useAuth()
  const [list, setList] = useState<StudySource[] | null>(null)
  const [status, setStatus] = useState('')
  const load = () => supabase.from('study_sources').select('*').eq('topic_id', topic.id).order('created_at').then(({ data }) => setList((data as StudySource[]) ?? []))
  useEffect(() => { load() }, [topic.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async (files: FileList | null) => {
    for (const f of Array.from(files ?? [])) {
      try {
        const r = await uploadSource(f, { topic_id: topic.id, plan_id: topic.plan_id }, setStatus)
        load()
        setStatus(`Verificando ${f.name} con búsqueda web`)
        const v = await verifySource(r.id)
        toast(v.error ? `${f.name} listo, sin verificar (${v.error})` : `${f.name}: ${v.status === 'verificada' ? 'verificada' : v.status === 'dudosa' ? 'dudosa, no se usará' : 'con observaciones'}`)
      } catch (e) { toast((e as Error).message) }
    }
    setStatus(''); load()
  }
  return (
    <div className="stack" style={{ gap: 14 }}>
      <label className={`dropzone${status ? ' busy' : ''}`}>
        <Icon name="upload" />
        <span>{status || `Sube libros, guías o artículos del tema: ${ACCEPT_LABEL}`}</span>
        <input type="file" accept={ACCEPT} multiple hidden disabled={!!status} onChange={(e) => upload(e.target.files)} />
      </label>
      {!list ? <Skeleton n={2} h={44} /> : !list.length ? <p className="small muted">Sin fuentes propias del tema. El plan puede tener fuentes generales en Fuentes.</p> : (
        <div className="list">
          {list.map((s) => (
            <div key={s.id} className="list-row">
              <div><div className="strong">{s.title}</div><div className="tiny muted">{s.kind.toUpperCase()}{s.pages ? `, ${s.pages} páginas` : ''}</div></div>
              <span className="row" style={{ gap: 4 }}>
                <VerifyBadge source={s} canVerify={s.user_id === profile?.id} onDone={load} />
                <Link to={`/estudio/fuentes?plan=${topic.plan_id}`} className="btn quiet sm">Abrir</Link>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
