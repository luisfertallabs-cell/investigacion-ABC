import type { IdeaProposal } from '../lib/types'
import { studyType } from '../lib/roadmap'
import { Linkify } from './TaskItem'

/** Propuesta del asesor: pregunta, diseño, factibilidad, riesgos, primeros pasos y qué aprender. */
export default function ProposalView({ p }: { p: IdeaProposal }) {
  const s = studyType(p.study_type)
  return (
    <div className="proposal">
      {p.question && <div><h4>Pregunta</h4><p>{p.question}</p></div>}
      {p.design && <div><h4>Diseño sugerido</h4><p>{p.design}{s ? `. Ruta: ${s.name}.` : ''}</p></div>}
      {p.feasibility && <div><h4>Factibilidad</h4><p>{p.feasibility}</p></div>}
      {p.risks?.length > 0 && <div><h4>Riesgos</h4><ol>{p.risks.map((r, i) => <li key={i}>{r}</li>)}</ol></div>}
      {p.first_steps?.length > 0 && <div><h4>Primera semana</h4><ol>{p.first_steps.map((r, i) => <li key={i}>{r}</li>)}</ol></div>}
      {p.learn?.length > 0 && <div><h4>Qué aprender</h4><ol>{p.learn.map((r, i) => <li key={i}><Linkify text={r} /></li>)}</ol></div>}
    </div>
  )
}
