import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { countdown, driveEmbed, VIDEO_STATUS, VIDEO_TONE } from '../../lib/classVideos'
import { fmtDate } from '../../lib/format'
import type { ClassVideo, ClassVideoVersion, ProgramClass } from '../../lib/types'
import { Field, Modal, useToast } from '../ui'
import { Icon } from '../Icon'
import { ReviewReport, ReviewRunner, VideoComments } from './ClassReview'
import { ClassExamSection } from './ClassExam'
import { runReview, useReviewJob } from '../../lib/transcribe'

/** Estado del video y, mientras falte entregarlo, la cuenta regresiva. */
export function VideoChip({ cls, video }: { cls: ProgramClass; video?: ClassVideo }) {
  const status = video?.status ?? 'pendiente'
  const cd = status === 'pendiente' && cls.presenter_id && cls.class_date >= new Date().toISOString().slice(0, 10) ? countdown(cls.class_date) : null
  return (
    <span className="row" style={{ gap: 6 }}>
      <span className={`chip ${cd?.tone || VIDEO_TONE[status]}`}>{cd ? cd.text : VIDEO_STATUS[status]}</span>
    </span>
  )
}

const STEPS = ['pendiente', 'revision', 'correcciones', 'aprobado', 'publicado'] as const

/** Ver, entregar y revisar el video de una clase. */
export function ClassVideoModal({ cls, video, admin, me, presenterName, name, onClose, onChange }: {
  cls: ProgramClass; video?: ClassVideo; admin: boolean; me: string; presenterName: string
  name: (id: string | null) => string; onClose: () => void; onChange: () => void
}) {
  const toast = useToast()
  const [versions, setVersions] = useState<ClassVideoVersion[]>([])
  const [url, setUrl] = useState('')
  const [note, setNote] = useState('')
  const [minutes, setMinutes] = useState('')
  const [feedback, setFeedback] = useState('')
  const [busy, setBusy] = useState('')
  const [shown, setShown] = useState<number | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [commentsKey, setCommentsKey] = useState(0)
  const [reviewed, setReviewed] = useState<boolean | null>(null)
  const presenter = cls.presenter_id === me
  const handler = presenter || admin
  const status = video?.status ?? 'pendiente'

  const load = async () => {
    if (!handler) return
    const { data } = await supabase.from('class_video_versions').select('*').eq('class_id', cls.id).order('version', { ascending: false })
    setVersions((data as ClassVideoVersion[]) ?? [])
  }
  useEffect(() => { load() }, [cls.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const current = versions.find((v) => v.version === (shown ?? video?.version)) ?? versions[0]
  const latest = versions[0]
  const job = useReviewJob(latest?.id)
  useEffect(() => {
    if (!latest || admin) return
    supabase.rpc('class_review_done', { v: latest.id }).then(({ data }) => setReviewed(!!data))
  }, [latest?.id, job?.step]) // eslint-disable-line react-hooks/exhaustive-deps
  const addComment = async (at: number | null, body: string) => {
    if (!latest) return
    const { error } = await supabase.from('class_video_comments').insert({ version_id: latest.id, at_seconds: at, body: body.slice(0, 2000), from_ai: true })
    if (error) toast(error.message); else setCommentsKey((k) => k + 1)
  }
  const watchUrl = handler ? current?.url : video?.published_url
  const embed = watchUrl ? driveEmbed(watchUrl) : null
  const canUpload = handler && !['aprobado', 'publicado'].includes(status)
  const cd = countdown(cls.class_date)
  const okUrl = /^https:\/\/\S+$/.test(url.trim())

  const upload = async () => {
    setBusy('subir')
    const { data, error } = await supabase.from('class_video_versions').insert({
      class_id: cls.id, url: url.trim(), note: note.trim(), minutes: Number(minutes) > 0 ? Math.min(600, Math.round(Number(minutes))) : null,
    }).select('id').single()
    setBusy('')
    if (error || !data) { toast(error?.message ?? 'No se pudo entregar'); return }
    toast(file ? 'Entregado; ahora se transcribe en esta computadora para la revisión' : 'Entregado; los administradores ya tienen aviso')
    if (file) runReview(data.id, file)
    setUrl(''); setNote(''); setMinutes(''); setShown(null); setFile(null)
    load(); onChange()
  }
  const review = async (decision: 'correcciones' | 'aprobado' | 'publicado' | 'retirar') => {
    if (decision === 'correcciones' && !feedback.trim()) { toast('Escribe qué hay que corregir'); return }
    setBusy(decision)
    const { error } = await supabase.rpc('review_class_video', { c: cls.id, decision, msg: feedback.trim() })
    setBusy('')
    if (error) { toast(error.message); return }
    toast({ correcciones: 'Regresado con correcciones', aprobado: 'Aprobado', publicado: 'Publicado para todo el programa', retirar: 'Ya no está publicado' }[decision])
    setFeedback('')
    load(); onChange()
  }

  return (
    <Modal title={cls.title} wide onClose={onClose}>
      <p className="small muted" style={{ marginTop: -6, marginBottom: 14 }}>
        Clase del {fmtDate(cls.class_date, { weekday: 'long', day: 'numeric', month: 'long' })}{cls.doctor ? `, con ${cls.doctor}` : ''}. Presenta {presenterName || 'sin asignar'}.
      </p>

      {handler && (
        <ol className="video-steps" aria-label="Estado del video">
          {STEPS.map((s, i) => {
            const at = STEPS.indexOf(status)
            const done = i < at && (s !== 'correcciones' || versions.some((v) => v.decision === 'correcciones'))
            return <li key={s} className={s === status ? 'on' : done ? 'done' : ''}>{VIDEO_STATUS[s]}</li>
          })}
        </ol>
      )}

      {watchUrl ? (
        <div className="video-box">
          {embed ? <iframe src={embed} title={`Video de ${cls.title}`} allow="autoplay; fullscreen" allowFullScreen /> : (
            <div className="video-none"><Icon name="play" /><span>Este enlace no se puede ver dentro de SARA.</span></div>
          )}
          <div className="row" style={{ justifyContent: 'space-between', marginTop: 8 }}>
            <span className="tiny muted">{handler && current ? `Versión ${current.version}, ${fmtDate(current.created_at)}${current.minutes ? `, ${current.minutes} min` : ''}` : video?.published_at ? `Publicado el ${fmtDate(video.published_at)}` : ''}</span>
            <a className="btn quiet sm" href={watchUrl} target="_blank" rel="noreferrer"><Icon name="link" />Abrir en Drive</a>
          </div>
        </div>
      ) : handler ? (
        <div className={`note small${cd.tone ? ` ${cd.tone}` : ''}`} style={{ marginBottom: 14 }}>
          {presenter ? `Graba tu clase explicada por ti y comparte el enlace de Google Drive. ${cd.text}.` : `Aún no hay video. ${cd.text}.`}
        </div>
      ) : <p className="muted small">El video aún no está publicado.</p>}

      {handler && video?.feedback && status === 'correcciones' && (
        <div className="video-feedback"><div className="eyebrow">Correcciones</div><p>{video.feedback}</p></div>
      )}

      {canUpload && presenter && (
        <section className="section" style={{ marginTop: 18 }}>
          <h3 style={{ marginBottom: 6 }}>{versions.length ? 'Subir versión corregida' : 'Entregar video'}</h3>
          <p className="tiny muted" style={{ marginBottom: 10 }}>En Drive, comparte el archivo como "Cualquier persona con el enlace puede ver" y pega aquí el enlace.</p>
          <div className="form-grid">
            <Field label="Enlace de Google Drive" full>
              <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://drive.google.com/file/d/..." inputMode="url" />
            </Field>
            <Field label="Duración (min)"><input className="input" type="number" min={1} max={600} value={minutes} onChange={(e) => setMinutes(e.target.value)} /></Field>
            <Field label="Archivo del video para la revisión automática" full hint="No se sube: se transcribe en esta computadora y solo se envía el texto.">
              <input className="input" type="file" accept="video/*,audio/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            </Field>
            <Field label={versions.length ? 'Qué cambiaste' : 'Nota (opcional)'} full>
              <textarea className="textarea" rows={2} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>
          {url.trim() && !okUrl && <p className="tiny" style={{ color: 'var(--late)' }}>El enlace debe empezar con https://</p>}
          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 10 }}>
            <button className="btn primary" disabled={!okUrl || !!busy} onClick={upload}><Icon name="upload" />{busy === 'subir' ? 'Entregando' : 'Entregar'}</button>
          </div>
        </section>
      )}

      {latest && admin && <ReviewReport version={latest} onAddComment={addComment} />}
      {latest && handler && <VideoComments version={latest} admin={admin} reloadKey={commentsKey} />}
      {latest && presenter && !admin && (job || reviewed === false) && (
        <section className="section" style={{ marginTop: 18 }}>
          <h3 style={{ marginBottom: 6 }}>Revisión automática</h3>
          {job?.step === 'listo' || reviewed ? <p className="small muted">Listo: los administradores tienen el reporte de la versión {latest.version}.</p>
            : <ReviewRunner version={latest} label="Elegir archivo del video" />}
        </section>
      )}

      {(admin || status === 'publicado') && <ClassExamSection cls={cls} admin={admin} me={me} />}

      {admin && (status === 'revision' || status === 'aprobado' || status === 'publicado') && (
        <section className="section" style={{ marginTop: 18 }}>
          <h3 style={{ marginBottom: 8 }}>Revisión</h3>
          {(status === 'revision' || status === 'aprobado') && (
            <>
              {status === 'aprobado' && <p className="small muted" style={{ marginBottom: 10 }}>Aprobado. Al publicarlo todo el programa puede verlo.</p>}
              <Field label="Mensaje para quien presenta (obligatorio al regresar)" full>
                <textarea className="textarea" rows={3} maxLength={4000} value={feedback} onChange={(e) => setFeedback(e.target.value)} placeholder="Qué corregir, con el minuto si aplica" />
              </Field>
              <div className="row wrap" style={{ justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
                <button className="btn ghost" disabled={!!busy} onClick={() => review('correcciones')}>Regresar con correcciones</button>
                {status === 'revision'
                  ? <button className="btn primary" disabled={!!busy} onClick={() => review('aprobado')}><Icon name="check" />Aprobar</button>
                  : <button className="btn primary" disabled={!!busy} onClick={() => review('publicado')}>Publicar</button>}
              </div>
            </>
          )}
          {status === 'publicado' && (
            <div className="row wrap" style={{ justifyContent: 'space-between', gap: 8 }}>
              <span className="small muted">Publicado{video?.published_at ? ` el ${fmtDate(video.published_at)}` : ''}.</span>
              <button className="btn ghost sm" disabled={!!busy} onClick={() => review('retirar')}>Quitar de publicado</button>
            </div>
          )}
        </section>
      )}

      {handler && versions.length > 0 && (
        <section className="section" style={{ marginTop: 18 }}>
          <h3 style={{ marginBottom: 8 }}>Versiones</h3>
          <ul className="version-list">
            {versions.map((v) => (
              <li key={v.id} className={current?.id === v.id ? 'on' : ''}>
                <button className="link-btn" onClick={() => setShown(v.version)}>Versión {v.version}</button>
                <span className="tiny muted"> {fmtDate(v.created_at)}{v.uploaded_by && v.uploaded_by !== cls.presenter_id ? `, subió ${name(v.uploaded_by)}` : ''}</span>
                {v.note && <p className="small" style={{ marginTop: 4 }}>{v.note}</p>}
                {v.decision && (
                  <p className="small" style={{ marginTop: 4 }}>
                    <span className={`chip ${v.decision === 'aprobado' ? 'ok' : 'soon'}`}>{v.decision === 'aprobado' ? 'Aprobada' : 'Con correcciones'}</span>
                    {v.feedback && <span className="muted"> {v.feedback}</span>}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </Modal>
  )
}
