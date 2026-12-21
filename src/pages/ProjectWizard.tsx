import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { allCongresses, congressVisible, departmentOf } from '../lib/data'
import { useDirectory } from '../lib/directory'
import { proposeIdea } from '../lib/advisor'
import { buildRoadmap, phasesFromProposal, phasesFromType, studyType, typicalEnd, type PlanPhase, type StudyKey } from '../lib/roadmap'
import { addDays, daysUntil, fmtDate, isoDate, parseDate, today } from '../lib/format'
import type { Congress, Idea, IdeaMember, IdeaProposal, Project } from '../lib/types'
import { IDEA_STUDY_KINDS } from '../lib/catalog'
import { ColorPicker, Field, Segmented, useToast } from '../components/ui'
import { Icon } from '../components/Icon'
import ProposalView from '../components/ProposalView'
import { Feasibility, PhaseAssign, RoadmapPreview, StudyPicker, insertRoadmap } from '../components/project/Roadmap'
import { Linkify } from '../components/TaskItem'
import CaptureTools, { appendText } from '../components/capture/CaptureTools'
import { firstStage } from '../lib/stages'

const STEPS = ['Idea', 'Diseño', 'Meta', 'Equipo', 'Ruta']

export default function ProjectWizard() {
  const nav = useNavigate()
  const toast = useToast()
  const [params] = useSearchParams()
  const { profile, specialties, specialtyName, isCoordinator } = useAuth()
  const people = useDirectory()
  const [step, setStep] = useState(0)
  const [busy, setBusy] = useState(false)

  const [title, setTitle] = useState('')
  const [summary, setSummary] = useState('')
  const [area, setArea] = useState<string>('')
  const [color, setColor] = useState<string | null>(null)
  const [ideaId, setIdeaId] = useState<string | null>(null)
  const [proposal, setProposal] = useState<IdeaProposal | null>(null)
  const [asking, setAsking] = useState(false)

  const [key, setKey] = useState<StudyKey | null>(null)
  const [phases, setPhases] = useState<PlanPhase[]>([])

  const [start, setStart] = useState(isoDate(today()))
  const [goal, setGoal] = useState<'congreso' | 'revista'>('revista')
  const [congresses, setCongresses] = useState<Congress[]>([])
  const [congressId, setCongressId] = useState('')
  const [end, setEnd] = useState('')
  const [weekends, setWeekends] = useState(false)

  const [invite, setInvite] = useState<string[]>([])
  const [sameDept, setSameDept] = useState(true)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(true)
  const [myRole, setMyRole] = useState<'primer' | 'coautor'>('primer')
  // Autores ya acordados en el banco de ideas: entran con su orden y rol.
  const [ideaAuthors, setIdeaAuthors] = useState<IdeaMember[]>([])

  useEffect(() => {
    if (!profile) return
    setArea(String(profile.subspecialty_id ?? profile.specialty_id ?? ''))
    allCongresses().then((cs) => setCongresses(cs.filter((c) => (daysUntil(c.abstract_deadline) ?? -1) > 14 && congressVisible(c, profile.congress_subspecialties, specialties))))
    const id = params.get('idea')
    if (id) {
      supabase.from('ideas').select('*').eq('id', id).maybeSingle().then(({ data }) => {
        const i = data as Idea | null
        if (!i) return
        setIdeaId(i.id); setTitle(i.proposal?.title || i.title); setSummary(i.description)
        if (i.proposal) applyProposal(i.proposal)
        else {
          const k = IDEA_STUDY_KINDS.find((x) => x.value === i.study_kind)?.study as StudyKey | undefined
          if (k) { setKey(k); setPhases(phasesFromType(k, profile.id)) }
        }
        supabase.from('idea_members').select('*').eq('idea_id', i.id).eq('status', 'aceptado').then(({ data: ms }) => {
          const all = (ms as IdeaMember[] | null) ?? []
          const mine = all.find((m) => m.user_id === profile.id)
          const others = all.filter((m) => m.user_id !== profile.id)
          setIdeaAuthors(all)
          if (others.length) setInvite(others.map((m) => m.user_id))
          if (mine?.author_order && mine.author_order !== 1) setMyRole('coautor')
        })
      })
    }
  }, [profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const me = profile?.id ?? ''
  const team = useMemo(() => [me, ...invite].map((id) => ({ id, name: people.find((p) => p.id === id)?.full_name ?? (id === me ? profile?.full_name ?? '' : '') })).filter((t) => t.name), [me, invite, people, profile])
  const defaultAssignee = () => (invite.length ? 'rotar' as const : me)

  function applyProposal(p: IdeaProposal) {
    setProposal(p)
    const k = (studyType(p.study_type)?.key ?? null) as StudyKey | null
    if (k) { setKey(k); setPhases(phasesFromProposal(k, p, me || null)) }
  }

  async function ask() {
    setAsking(true)
    const r = await proposeIdea({ title, description: summary, area: specialtyName(Number(area) || null) })
    setAsking(false)
    if (r.error || !r.proposal) return toast(r.error ?? 'Sin respuesta')
    applyProposal(r.proposal)
    if (!title.trim() && r.proposal.title) setTitle(r.proposal.title)
    toast('Propuesta lista')
  }

  function pickType(k: StudyKey) {
    setKey(k)
    setPhases(proposal && proposal.study_type === k ? phasesFromProposal(k, proposal, defaultAssignee()) : phasesFromType(k, defaultAssignee()))
  }

  function pickCongress(id: string) {
    setCongressId(id)
    const c = congresses.find((x) => x.id === id)
    if (c?.abstract_deadline) setEnd(isoDate(addDays(parseDate(c.abstract_deadline), -3)))
  }

  // Al llegar a Meta sin fecha, se sugiere la del ritmo típico.
  useEffect(() => {
    if (step === 2 && !end && phases.length) setEnd(typicalEnd(start, phases, weekends))
  }, [step]) // eslint-disable-line react-hooks/exhaustive-deps

  // Al cambiar el equipo, las fases sin responsable propio se reparten.
  useEffect(() => {
    setPhases((ph) => ph.map((p) => (p.assignee === me || p.assignee === 'rotar' || p.assignee === null ? { ...p, assignee: defaultAssignee() } : p)))
  }, [invite.length]) // eslint-disable-line react-hooks/exhaustive-deps

  const drafts = useMemo(() => (key && end > start ? buildRoadmap(phases, { start, end, weekends, team: team.map((t) => t.id) }) : []), [key, phases, start, end, weekends, team])

  const dept = departmentOf(profile?.specialty_id, specialties)
  const candidates = people
    .filter((p) => p.id !== me && p.role !== 'coordinador')
    .filter((p) => !sameDept || departmentOf(p.specialty_id, specialties) === dept)
    .filter((p) => !query || p.full_name.toLowerCase().includes(query.toLowerCase()))
    .slice(0, 40)

  const canNext = [title.trim().length > 2, !!key, !!end && end > start, true, drafts.length > 0][step]

  async function create() {
    if (!profile || !key) return
    setBusy(true)
    const s = studyType(key)!
    const { data, error } = await supabase.from('projects').insert({
      title: title.trim(), summary: summary.trim(), design: s.design || null, specialty_id: Number(area) || null,
      congress_id: goal === 'congreso' ? congressId || null : null, status: open ? 'abierto' : 'en_curso', phase: firstStage(key), color,
      study_type: key, start_date: start, target_date: end, question: proposal?.question?.slice(0, 1000) || null,
    }).select().single()
    if (error || !data) { setBusy(false); return toast(error?.message ?? 'No se pudo crear') }
    const pid = (data as Project).id
    const fromIdea = (u: string) => ideaAuthors.find((m) => m.user_id === u)
    const myIdea = fromIdea(profile.id)
    if (myRole === 'coautor' && !isCoordinator) {
      const order = myIdea?.author_order && myIdea.author_order !== 1 ? myIdea.author_order : 2
      await supabase.from('project_members').update({ author_order: order, role: myIdea?.role || 'Coautor' }).eq('project_id', pid).eq('user_id', profile.id)
    }
    if (invite.length) {
      const r = await supabase.from('project_members').insert(invite.map((user_id) => {
        const m = fromIdea(user_id)
        return { project_id: pid, user_id, status: 'invitado', author_order: m?.author_order ?? null, role: m?.role ?? null }
      }))
      if (r.error) toast(r.error.message)
    }
    const err = await insertRoadmap(pid, drafts)
    if (err) toast(err.message)
    if (ideaId) await supabase.from('ideas').update({ status: 'convertida', project_id: pid }).eq('id', ideaId)
    setBusy(false)
    toast('Proyecto creado con su ruta')
    nav(`/proyectos/${pid}?tab=plan`)
  }

  async function saveIdea() {
    const { error } = await supabase.from('ideas').insert({ title: title.trim(), description: summary.trim(), proposal, status: proposal ? 'evaluando' : 'nueva' })
    if (error) return toast(error.message)
    toast('Idea guardada')
    nav('/proyectos?tab=ideas')
  }

  const roots = specialties.filter((x) => !x.parent_id)
  const s = studyType(key)

  return (
    <>
      <div className="page-head">
        <div>
          <button className="btn quiet sm" onClick={() => nav(-1)} style={{ marginLeft: -10, marginBottom: 8 }}><Icon name="back" />Volver</button>
          <h1>Nuevo proyecto</h1>
          <p className="muted small" style={{ marginTop: 6 }}>De la idea a la publicación, con un plan día a día para todo el equipo.</p>
        </div>
      </div>

      <div className="card wizard">
        <div className="wizard-steps">
          {STEPS.map((n, i) => (
            <button key={n} type="button" className={`${i === step ? 'now' : ''}${i < step ? ' past' : ''}`} onClick={() => i < step && setStep(i)} disabled={i > step}>
              <b>{i + 1}</b><span>{n}</span>
            </button>
          ))}
        </div>

        {step === 0 && (
          <div className="step-panel" key="s0">
            <Field label="Título o idea" required>
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ej. Fuga anastomótica en colectomía laparoscópica" autoFocus />
            </Field>
            <Field label="Cuéntala con tus palabras" hint="Qué observaste, qué quieres saber y con qué pacientes o datos cuentas. Nunca nombres ni expedientes.">
              <div className="field-capture"><textarea className="textarea" rows={5} value={summary} onChange={(e) => setSummary(e.target.value)} /><CaptureTools onText={(t) => setSummary((p) => appendText(p, t))} /></div>
            </Field>
            <div className="form-grid">
              <Field label="Área">
                <select className="select" value={area} onChange={(e) => setArea(e.target.value)}>
                  <option value="">Todas</option>
                  {roots.map((r) => (
                    <optgroup key={r.id} label={r.name}>
                      <option value={r.id}>{r.name}</option>
                      {specialties.filter((x) => x.parent_id === r.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                    </optgroup>
                  ))}
                </select>
              </Field>
              <Field label="Color" group><ColorPicker value={color} onChange={setColor} /></Field>
            </div>
            <div className="card flat ask-card">
              <div className="row wrap" style={{ gap: 12 }}>
                <div style={{ flex: 1, minWidth: 220 }}>
                  <div className="strong">Propuesta del asesor</div>
                  <div className="small muted">Plantea la pregunta, sugiere el diseño más corto que la conteste, señala riesgos y adapta cada tarea a tu idea.</div>
                </div>
                <button type="button" className="btn ghost" onClick={ask} disabled={asking || title.trim().length < 3}>
                  <Icon name="spark" />{asking ? 'Pensando' : proposal ? 'Volver a proponer' : 'Pedir propuesta'}
                </button>
              </div>
              {asking && <div className="thinking small muted" style={{ marginTop: 14 }}>Analizando tu idea, puede tardar un minuto</div>}
              {proposal && !asking && <div style={{ marginTop: 16 }}><ProposalView p={proposal} /></div>}
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="step-panel" key="s1">
            <p className="small muted">{proposal ? 'El asesor sugirió un tipo de estudio; puedes cambiarlo.' : 'Elige el tipo de estudio. Cada uno trae su ruta de fases, tareas y la guía para aprender a hacerlas.'}</p>
            <StudyPicker value={key} onChange={pickType} />
            {s && (
              <div className="card flat">
                <div className="row wrap" style={{ gap: 8, marginBottom: 12 }}>
                  <strong>{s.name}</strong>
                  {s.guideline && <a className="chip brand" href={s.guideline.url} target="_blank" rel="noreferrer">Guía de reporte {s.guideline.name}</a>}
                </div>
                <ol className="phase-list">
                  {phases.map((p) => (
                    <li key={p.name}>
                      <span className="strong small">{p.name}</span>
                      <span className="tiny muted">{p.weeks} {p.weeks === 1 ? 'semana' : 'semanas'}: {p.steps.map((x) => x.title).join(', ')}</span>
                    </li>
                  ))}
                </ol>
                {phases[0]?.steps[0]?.guide && (
                  <p className="guide small" style={{ marginTop: 12 }}><b>Para empezar:</b> <Linkify text={phases[0].steps[0].guide} /></p>
                )}
              </div>
            )}
          </div>
        )}

        {step === 2 && (
          <div className="step-panel" key="s2">
            <Field label="¿A dónde quieres llegar?" group>
              <Segmented value={goal} options={[{ value: 'revista', label: 'Publicar en revista' }, { value: 'congreso', label: 'Presentar en congreso' }]} onChange={setGoal} />
            </Field>
            <div className="form-grid">
              {goal === 'congreso' && (
                <Field label="Congreso" hint="La meta queda 3 días antes del cierre de resúmenes" full>
                  <select className="select" value={congressId} onChange={(e) => pickCongress(e.target.value)}>
                    <option value="">Elige un congreso con convocatoria abierta</option>
                    {congresses.map((c) => <option key={c.id} value={c.id}>{c.acronym ?? c.name}, cierre {fmtDate(c.abstract_deadline)}</option>)}
                  </select>
                </Field>
              )}
              <Field label="Inicio"><input className="input" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
              <Field label={goal === 'congreso' ? 'Fecha meta' : 'Fecha meta de envío'} required>
                <input className="input" type="date" value={end} min={isoDate(addDays(parseDate(start), 7))} onChange={(e) => setEnd(e.target.value)} />
              </Field>
              <Field label="Días de trabajo" group full>
                <label className="check"><input type="checkbox" checked={weekends} onChange={(e) => setWeekends(e.target.checked)} /><span>Incluir fines de semana</span></label>
              </Field>
            </div>
            <Feasibility phases={phases} start={start} end={end} weekends={weekends} />
          </div>
        )}

        {step === 3 && (
          <div className="step-panel" key="s3">
            {!isCoordinator && (
              <Field label="Tu papel en el trabajo" hint="El primer autor invita, acepta solicitudes, asigna autoría y sube pendientes. Como creador, también administras el proyecto aunque seas coautor." group>
                <Segmented value={myRole} onChange={setMyRole} options={[{ value: 'primer', label: 'Primer autor' }, { value: 'coautor', label: 'Coautor' }]} />
              </Field>
            )}
            {ideaAuthors.length > 1 && (
              <p className="small">Los coautores de la idea ya van seleccionados con el orden de autoría que acordaron; al aceptar la invitación conservan su lugar.</p>
            )}
            <p className="small muted">Invita a tus compañeros: les llega la invitación en Avisos y al aceptar ven el proyecto y sus pendientes. Puedes invitar a más después.</p>
            <div className="row wrap" style={{ gap: 10 }}>
              <input className="input" style={{ flex: 1, minWidth: 200 }} placeholder="Buscar por nombre" value={query} onChange={(e) => setQuery(e.target.value)} />
              {dept && <label className="check"><input type="checkbox" checked={sameDept} onChange={(e) => setSameDept(e.target.checked)} /><span>Solo {specialtyName(dept)}</span></label>}
            </div>
            <div className="pick-list">
              {candidates.map((p) => (
                <label key={p.id} className={`check option${invite.includes(p.id) ? ' on' : ''}`}>
                  <input type="checkbox" checked={invite.includes(p.id)} onChange={(e) => setInvite(e.target.checked ? [...invite, p.id] : invite.filter((x) => x !== p.id))} />
                  <span>{p.full_name}<small className="muted">{[p.residency_year && `R${p.residency_year}`, specialtyName(p.subspecialty_id) || specialtyName(p.specialty_id)].filter(Boolean).join(', ')}</small></span>
                </label>
              ))}
              {!candidates.length && <p className="small muted">Sin resultados</p>}
            </div>
            <Field label="Responsables por fase" group><PhaseAssign phases={phases} onChange={setPhases} team={team} /></Field>
            <label className="check"><input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} /><span>Abierto: otros residentes pueden pedir unirse</span></label>
          </div>
        )}

        {step === 4 && (
          <div className="step-panel" key="s4">
            <p className="small muted">Del {fmtDate(start)} al {fmtDate(end)}, {team.length} {team.length === 1 ? 'persona' : 'personas'}. Cada pendiente trae su guía para aprender a hacerlo y la plataforma avisa a quién escribirle si alguien se atrasa.</p>
            <RoadmapPreview drafts={drafts} team={team} />
          </div>
        )}

        <div className="row wrap" style={{ marginTop: 24 }}>
          {step > 0 && <button type="button" className="btn ghost" onClick={() => setStep(step - 1)}>Atrás</button>}
          <span className="spacer" />
          {step === 0 && !ideaId && <button type="button" className="btn quiet" disabled={title.trim().length < 3} onClick={saveIdea}>Guardar como idea</button>}
          {step < STEPS.length - 1
            ? <button type="button" className="btn primary" disabled={!canNext} onClick={() => setStep(step + 1)}>Continuar</button>
            : <button type="button" className="btn primary" disabled={busy || !drafts.length} onClick={create}>{busy ? 'Creando' : 'Crear proyecto'}</button>}
        </div>
      </div>
    </>
  )
}
