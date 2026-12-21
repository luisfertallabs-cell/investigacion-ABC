import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { mmss, parseMmss, rerunReview, runReview, useReviewJob } from '../../lib/transcribe'
import type { ClassVideoComment, ClassVideoReview, ClassVideoVersion, CriterionKey } from '../../lib/types'
import { useToast } from '../ui'
import { Icon } from '../Icon'

const CRITERIA: Record<CriterionKey, string> = {
  cobertura: 'Cobertura de los objetivos',
  precision: 'Precisión del contenido',
  evidencia: 'Respaldo en guías y bibliografía',
  claridad: 'Claridad, estructura y ritmo',
  duracion: 'Duración',
  tecnica: 'Calidad técnica',
}
const KIND: Record<string, string> = { fortaleza: 'Fortaleza', mejora: 'Mejora', error: 'Error', tecnica: 'Técnica' }
const scoreTone = (n: number) => (n >= 8 ? 'ok' : n >= 6 ? 'brand' : 'soon')

/** Elegir el archivo local, ver el avance de la transcripción y del análisis. */
export function ReviewRunner({ version, label }: { version: ClassVideoVersion; label: string }) {
  const job = useReviewJob(version.id)
  const running = job && !['listo', 'error'].includes(job.step)
  return (
    <div className="review-runner">
      {running ? (
        <>
          <div className="small">{job.text}</div>
          <div className="mini-progress"><i style={{ width: `${job.step === 'analizando' ? 100 : job.pct}%` }} className={job.step === 'analizando' ? 'breathe' : ''} /></div>
          <p className="tiny muted">Puedes cerrar esta ventana y seguir en SARA; no cierres la pestaña hasta que termine.</p>
        </>
      ) : (
        <>
          {job?.step === 'error' && <p className="small" style={{ color: 'var(--late)', marginBottom: 8 }}>{job.text}</p>}
          {job?.step === 'listo' && <p className="small" style={{ color: 'var(--ok)', marginBottom: 8 }}>Revisión lista.</p>}
          <label className="btn ghost sm">
            <Icon name="play" />{label}
            <input type="file" accept="video/*,audio/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) runReview(version.id, f); e.target.value = '' }} />
          </label>
          <p className="tiny muted" style={{ marginTop: 6 }}>El video no se sube: se transcribe en esta computadora y solo se envía el texto y 8 fotogramas para el análisis.</p>
        </>
      )}
    </div>
  )
}

/** Reporte con la rúbrica, solo para administradores. */
export function ReviewReport({ version, onAddComment }: { version: ClassVideoVersion; onAddComment: (at: number | null, body: string) => Promise<void> }) {
  const job = useReviewJob(version.id)
  const [review, setReview] = useState<ClassVideoReview | null | undefined>(undefined)
  const [showText, setShowText] = useState(false)
  const [added, setAdded] = useState<Set<number>>(new Set())
  const load = async () => {
    const { data } = await supabase.from('class_video_reviews').select('*').eq('version_id', version.id).maybeSingle()
    setReview((data as ClassVideoReview) ?? null)
  }
  useEffect(() => { load() }, [version.id, job?.step === 'listo']) // eslint-disable-line react-hooks/exhaustive-deps

  if (review === undefined) return null
  if (!review) return (
    <section className="section" style={{ marginTop: 18 }}>
      <h3 style={{ marginBottom: 6 }}>Revisión automática</h3>
      <p className="small muted" style={{ marginBottom: 10 }}>Esta versión aún no tiene reporte. Descarga el video de Drive y elígelo aquí para transcribirlo y calificarlo con la rúbrica.</p>
      <ReviewRunner version={version} label="Elegir archivo y analizar" />
    </section>
  )
  const r = review.report
  const running = job && !['listo', 'error'].includes(job.step)
  return (
    <section className="section vreview" style={{ marginTop: 18 }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
        <div>
          <h3>Revisión automática</h3>
          <p className="tiny muted">Versión {version.version}{review.duration_s ? `, ${Math.round(review.duration_s / 60)} min` : ''}. Orientativa: la decisión es del administrador.</p>
        </div>
        <div className="review-score"><b>{review.score ?? '?'}</b><span>de 10</span></div>
      </div>
      {r.summary && <p className="small" style={{ marginTop: 10 }}>{r.summary}</p>}
      <ul className="criteria">
        {r.criteria.map((c) => (
          <li key={c.key}>
            <div className="row" style={{ justifyContent: 'space-between' }}><span className="strong small">{CRITERIA[c.key] ?? c.key}</span><span className={`chip ${scoreTone(c.score)}`}>{c.score}</span></div>
            <div className="mini-progress"><i style={{ width: `${c.score * 10}%` }} /></div>
            {c.justification && <p className="tiny muted">{c.justification}</p>}
          </li>
        ))}
      </ul>
      {r.objectives.length > 0 && (
        <>
          <div className="eyebrow" style={{ marginTop: 14 }}>Objetivos que se esperaban</div>
          <ol className="small review-ol">{r.objectives.map((o, i) => <li key={i}>{o}</li>)}</ol>
        </>
      )}
      {r.errors.length > 0 && (
        <>
          <div className="eyebrow" style={{ marginTop: 14 }}>Errores o datos desactualizados</div>
          <ul className="review-list">
            {r.errors.map((e, i) => (
              <li key={i}><span className="time">{e.time}</span><span><b>{e.text}</b>{e.correction && <span className="muted"> Corrección: {e.correction}</span>}</span></li>
            ))}
          </ul>
        </>
      )}
      {r.comments.length > 0 && (
        <>
          <div className="eyebrow" style={{ marginTop: 14 }}>Comentarios con minuto</div>
          <ul className="review-list">
            {r.comments.map((c, i) => (
              <li key={i}>
                <span className="time">{c.time}</span>
                <span style={{ flex: 1 }}>
                  <span className={`chip ${c.kind === 'fortaleza' ? 'ok' : c.kind === 'error' ? 'late' : 'outline'}`}>{KIND[c.kind] ?? c.kind}</span> {c.text}
                  {c.suggestion && <span className="muted"> Sugerencia: {c.suggestion}</span>}
                </span>
                {c.kind !== 'fortaleza' && (
                  <button className="btn quiet sm" disabled={added.has(i)} onClick={async () => {
                    await onAddComment(parseMmss(c.time), [c.text, c.suggestion].filter(Boolean).join(' '))
                    setAdded(new Set(added).add(i))
                  }}>{added.has(i) ? 'Agregado' : 'Agregar'}</button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {(r.cited?.length ?? 0) > 0 && (
        <p className="tiny muted" style={{ marginTop: 10 }}>Consultó: {r.cited!.slice(0, 6).map((c, i) => <a key={i} href={c.url} target="_blank" rel="noreferrer">{c.title}{i < Math.min(5, r.cited!.length - 1) ? ', ' : ''}</a>)}</p>
      )}
      <div className="row wrap" style={{ gap: 8, marginTop: 12 }}>
        <button className="btn quiet sm" onClick={() => setShowText(!showText)}>{showText ? 'Ocultar transcripción' : 'Ver transcripción'}</button>
        <button className="btn quiet sm" disabled={!!running} onClick={() => rerunReview(version.id)}><Icon name="refresh" />Analizar de nuevo</button>
        {running && <span className="tiny muted">{job!.text}</span>}
      </div>
      {showText && (
        <div className="transcript">
          {review.transcript.map((x, i) => <p key={i}><span className="time">{mmss(x.t)}</span>{x.text}</p>)}
        </div>
      )}
    </section>
  )
}

/** Comentarios de los administradores con minuto; quien presenta los ve. */
export function VideoComments({ version, admin, reloadKey }: { version: ClassVideoVersion; admin: boolean; reloadKey: number }) {
  const toast = useToast()
  const [list, setList] = useState<ClassVideoComment[]>([])
  const [at, setAt] = useState('')
  const [body, setBody] = useState('')
  const load = async () => {
    const { data } = await supabase.from('class_video_comments').select('*').eq('version_id', version.id).order('at_seconds', { nullsFirst: true }).order('created_at')
    setList((data as ClassVideoComment[]) ?? [])
  }
  useEffect(() => { load() }, [version.id, reloadKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const add = async () => {
    const t = at.trim() ? parseMmss(at) : null
    if (at.trim() && t === null) { toast('Escribe el minuto como 12:30'); return }
    const { error } = await supabase.from('class_video_comments').insert({ version_id: version.id, at_seconds: t, body: body.trim() })
    if (error) { toast(error.message); return }
    setAt(''); setBody(''); load()
  }
  const remove = async (c: ClassVideoComment) => {
    await supabase.from('class_video_comments').delete().eq('id', c.id)
    setList((l) => l.filter((x) => x.id !== c.id))
  }
  if (!admin && !list.length) return null
  return (
    <section className="section" style={{ marginTop: 18 }}>
      <h3 style={{ marginBottom: 8 }}>{admin ? 'Comentarios con minuto' : 'Comentarios de los administradores'}</h3>
      {list.length > 0 && (
        <ul className="review-list">
          {list.map((c) => (
            <li key={c.id}>
              <span className="time">{c.at_seconds !== null ? mmss(c.at_seconds) : 'General'}</span>
              <span style={{ flex: 1 }}>{c.body}</span>
              {admin && <button className="icon-btn sm" aria-label="Quitar comentario" onClick={() => remove(c)}><Icon name="x" /></button>}
            </li>
          ))}
        </ul>
      )}
      {admin && (
        <div className="row" style={{ gap: 8, marginTop: 10, alignItems: 'flex-start' }}>
          <input className="input" style={{ width: 92 }} value={at} onChange={(e) => setAt(e.target.value)} placeholder="Minuto" aria-label="Minuto, como 12:30" />
          <input className="input" style={{ flex: 1 }} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Comentario" onKeyDown={(e) => e.key === 'Enter' && body.trim() && add()} />
          <button className="btn ghost" disabled={!body.trim()} onClick={add}>Agregar</button>
        </div>
      )}
    </section>
  )
}
