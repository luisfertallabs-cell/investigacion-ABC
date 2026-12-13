import { useState } from 'react'
import { nCaseControl, nProportion, nTwoMeans, nTwoProportions, withLosses } from '../../lib/stats'
import { Field, Segmented } from '../ui'
import { Icon } from '../Icon'
import { Link } from 'react-router-dom'
import { STUDY_TYPES, guideFor, typicalWeeks, type StudyKey } from '../../lib/roadmap'
import { Linkify } from '../TaskItem'

type Calc = 'proporciones' | 'medias' | 'prevalencia' | 'casos'
const CALCS: { value: Calc; label: string }[] = [
  { value: 'proporciones', label: 'Dos proporciones' },
  { value: 'medias', label: 'Dos medias' },
  { value: 'prevalencia', label: 'Una proporción' },
  { value: 'casos', label: 'Casos y controles' },
]

const GUIDES = [
  { design: 'Cohorte, casos y controles, transversal', guide: 'STROBE', url: 'https://www.equator-network.org/reporting-guidelines/strobe/' },
  { design: 'Ensayo clínico aleatorizado', guide: 'CONSORT', url: 'https://www.equator-network.org/reporting-guidelines/consort/' },
  { design: 'Revisión sistemática y metaanálisis', guide: 'PRISMA', url: 'https://www.equator-network.org/reporting-guidelines/prisma/' },
  { design: 'Reporte de caso', guide: 'CARE', url: 'https://www.equator-network.org/reporting-guidelines/care/' },
  { design: 'Serie de casos quirúrgica', guide: 'PROCESS', url: 'https://www.equator-network.org/reporting-guidelines/process-guidelines/' },
  { design: 'Cohorte quirúrgica', guide: 'STROCSS', url: 'https://www.equator-network.org/reporting-guidelines/strocss-guideline/' },
  { design: 'Pruebas diagnósticas', guide: 'STARD', url: 'https://www.equator-network.org/reporting-guidelines/stard/' },
  { design: 'Modelos de predicción', guide: 'TRIPOD', url: 'https://www.equator-network.org/reporting-guidelines/tripod-statement/' },
  { design: 'Investigación cualitativa', guide: 'SRQR', url: 'https://www.equator-network.org/reporting-guidelines/srqr/' },
  { design: 'Protocolo de ensayo', guide: 'SPIRIT', url: 'https://www.equator-network.org/reporting-guidelines/spirit-2013-statement-defining-standard-protocol-items-for-clinical-trials/' },
]

const LINKS = [
  { label: 'PubMed', url: 'https://pubmed.ncbi.nlm.nih.gov/' },
  { label: 'Cochrane Library', url: 'https://www.cochranelibrary.com/' },
  { label: 'ClinicalTrials.gov', url: 'https://clinicaltrials.gov/' },
  { label: 'PROSPERO', url: 'https://www.crd.york.ac.uk/prospero/' },
  { label: 'MeSH', url: 'https://www.ncbi.nlm.nih.gov/mesh/' },
  { label: 'Criterios de autoría ICMJE', url: 'https://www.icmje.org/recommendations/browse/roles-and-responsibilities/defining-the-role-of-authors-and-contributors.html' },
]

const num = (v: string) => Number(v.replace(',', '.'))

function Routes() {
  const [open, setOpen] = useState<StudyKey | null>(null)
  return (
    <section>
      <div className="section-head"><h2>Rutas de aprendizaje</h2><Link to="/proyectos/nuevo" className="small">Crear proyecto con ruta</Link></div>
      <p className="small muted" style={{ marginBottom: 14 }}>Qué hacer, en qué orden y cómo, para cada tipo de estudio. Son las mismas rutas que la plataforma reparte día a día en tus proyectos.</p>
      <div className="stack" style={{ gap: 8 }}>
        {STUDY_TYPES.map((s) => (
          <div key={s.key} className="card flat">
            <button className="group-head" style={{ marginBottom: 0 }} onClick={() => setOpen(open === s.key ? null : s.key)} aria-expanded={open === s.key}>
              <Icon name={open === s.key ? 'down' : 'chevron'} size={14} />
              <span className="strong">{s.name}</span>
              <span className="tiny muted">{typicalWeeks(s)} semanas típicas</span>
            </button>
            {open === s.key && (
              <div className="stack" style={{ gap: 12, marginTop: 10 }}>
                <p className="small muted">{s.when}{s.guideline ? <> Guía de reporte: <a href={s.guideline.url} target="_blank" rel="noreferrer">{s.guideline.name}</a>.</> : null}</p>
                {s.phases.map((p, i) => (
                  <div key={p.n}>
                    <div className="strong small">{i + 1}. {p.n} <span className="tiny muted">({p.s} {p.s === 1 ? 'semana' : 'semanas'})</span></div>
                    <ol className="steps">
                      {p.t.map((t) => <li key={t.t}><span className="strong">{t.t}.</span> <span className="muted"><Linkify text={guideFor(t.t)} /></span></li>)}
                    </ol>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  )
}

export default function ResearchTools() {
  const [calc, setCalc] = useState<Calc>('proporciones')
  const [alpha, setAlpha] = useState('0.05')
  const [power, setPower] = useState('0.8')
  const [losses, setLosses] = useState('10')
  const [p1, setP1] = useState('12')
  const [p2, setP2] = useState('5')
  const [diff, setDiff] = useState('1')
  const [sd, setSd] = useState('2.5')
  const [d, setD] = useState('5')
  const [pop, setPop] = useState('')
  const [or, setOr] = useState('2')
  const [ratio, setRatio] = useState('1')

  const a = num(alpha), pw = num(power), loss = num(losses) / 100
  let n = NaN
  let per = 'por grupo'
  let formula = ''
  if (calc === 'proporciones') { n = nTwoProportions(num(p1) / 100, num(p2) / 100, a, pw); formula = 'Fleiss sin corrección de continuidad, grupos iguales' }
  if (calc === 'medias') { n = nTwoMeans(num(diff), num(sd), a, pw); formula = 'n = 2 (Zα/2 + Zβ)² σ² / Δ²' }
  if (calc === 'prevalencia') { n = nProportion(num(p1) / 100, num(d) / 100, a, num(pop) || undefined); per = 'en total'; formula = 'n = Z² p (1 − p) / d², con corrección por población finita si se indica' }
  if (calc === 'casos') { n = nCaseControl(num(or), num(p2) / 100, num(ratio) || 1, a, pw); per = 'casos'; formula = 'Kelsey, exposición en controles y razón de controles por caso' }
  const valid = Number.isFinite(n) && n > 0
  const adjusted = valid ? withLosses(n, loss) : NaN

  return (
    <div className="stack" style={{ gap: 28 }}>
      <section className="card">
        <h2 style={{ marginBottom: 6 }}>Tamaño de muestra</h2>
        <p className="small muted" style={{ marginBottom: 18 }}>Aproximación normal, prueba bilateral. Discute los supuestos con el asesor antes de fijarlos en el protocolo.</p>
        <Segmented value={calc} options={CALCS} onChange={setCalc} />
        <div className="form-grid" style={{ marginTop: 18 }}>
          {calc === 'proporciones' && <>
            <Field label="Proporción en grupo control" hint="%"><input className="input" inputMode="decimal" value={p1} onChange={(e) => setP1(e.target.value)} /></Field>
            <Field label="Proporción esperada en grupo intervención" hint="%"><input className="input" inputMode="decimal" value={p2} onChange={(e) => setP2(e.target.value)} /></Field>
          </>}
          {calc === 'medias' && <>
            <Field label="Diferencia mínima relevante" hint="En unidades de la variable"><input className="input" inputMode="decimal" value={diff} onChange={(e) => setDiff(e.target.value)} /></Field>
            <Field label="Desviación estándar" hint="De literatura o piloto"><input className="input" inputMode="decimal" value={sd} onChange={(e) => setSd(e.target.value)} /></Field>
          </>}
          {calc === 'prevalencia' && <>
            <Field label="Proporción esperada" hint="%"><input className="input" inputMode="decimal" value={p1} onChange={(e) => setP1(e.target.value)} /></Field>
            <Field label="Precisión absoluta" hint="Puntos porcentuales"><input className="input" inputMode="decimal" value={d} onChange={(e) => setD(e.target.value)} /></Field>
            <Field label="Población total" hint="Opcional"><input className="input" inputMode="numeric" value={pop} onChange={(e) => setPop(e.target.value)} /></Field>
          </>}
          {calc === 'casos' && <>
            <Field label="Razón de momios esperada"><input className="input" inputMode="decimal" value={or} onChange={(e) => setOr(e.target.value)} /></Field>
            <Field label="Exposición en controles" hint="%"><input className="input" inputMode="decimal" value={p2} onChange={(e) => setP2(e.target.value)} /></Field>
            <Field label="Controles por caso"><input className="input" inputMode="numeric" value={ratio} onChange={(e) => setRatio(e.target.value)} /></Field>
          </>}
          <Field label="Alfa">
            <select className="select" value={alpha} onChange={(e) => setAlpha(e.target.value)}>
              <option value="0.05">0.05</option><option value="0.01">0.01</option><option value="0.1">0.10</option>
            </select>
          </Field>
          {calc !== 'prevalencia' && (
            <Field label="Poder">
              <select className="select" value={power} onChange={(e) => setPower(e.target.value)}>
                <option value="0.8">80%</option><option value="0.85">85%</option><option value="0.9">90%</option><option value="0.95">95%</option>
              </select>
            </Field>
          )}
          <Field label="Pérdidas esperadas" hint="%"><input className="input" inputMode="decimal" value={losses} onChange={(e) => setLosses(e.target.value)} /></Field>
        </div>
        <div className="result">
          {valid ? <>
            <div className="stat"><b>{n}</b><span>{per}</span></div>
            <div className="stat"><b>{adjusted}</b><span>{per}, con {losses || 0}% de pérdidas</span></div>
            {calc !== 'prevalencia' && <div className="stat"><b>{calc === 'casos' ? adjusted + adjusted * (num(ratio) || 1) : adjusted * 2}</b><span>total del estudio</span></div>}
          </> : <span className="muted small">Revisa los valores</span>}
        </div>
        <p className="tiny muted" style={{ marginTop: 10 }}>{formula}</p>
      </section>

      <Routes />

      <section>
        <div className="section-head"><h2>Guías de reporte</h2><span className="small muted">EQUATOR Network</span></div>
        <div className="table-wrap">
          <table>
            <thead><tr><th>Diseño</th><th>Guía</th><th /></tr></thead>
            <tbody>
              {GUIDES.map((g) => (
                <tr key={g.guide}>
                  <td>{g.design}</td>
                  <td className="strong">{g.guide}</td>
                  <td style={{ textAlign: 'right' }}><a className="icon-btn" style={{ display: 'inline-grid' }} href={g.url} target="_blank" rel="noreferrer" aria-label={`Abrir ${g.guide}`}><Icon name="link" /></a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <div className="section-head"><h2>Recursos</h2></div>
        <div className="row wrap" style={{ gap: 8 }}>
          {LINKS.map((l) => <a key={l.url} className="btn ghost sm" href={l.url} target="_blank" rel="noreferrer"><Icon name="link" />{l.label}</a>)}
        </div>
      </section>
    </div>
  )
}
