import { useEffect, useState } from 'react'
import { useAuth } from '../../lib/auth'
import { clock, useStudyTimer, type TimerTarget } from '../../lib/studyTime'
import { loadMotivation, type Motivation } from '../../lib/motivation'
import { useToast } from '../ui'
import { Icon } from '../Icon'

const GOALS = [15, 30, 45, 60, 90, 120, 180]

/** Botón compacto del temporizador para la barra lateral y la barra superior móvil. */
export function TimerPill({ compact = false }: { compact?: boolean }) {
  const t = useStudyTimer()
  const toast = useToast()
  if (!t.ready) return null
  const stop = async () => {
    const m = Math.floor(t.seconds / 60)
    const err = await t.stop()
    toast(err ?? (m ? `${m} min guardados` : 'Sesión muy corta, no se guardó'))
  }
  if (!t.running && !t.seconds) {
    if (compact) return null
    const pct = Math.min(100, Math.round((t.todayMinutes / t.goal) * 100))
    return (
      <button type="button" className="timer-pill idle" onClick={() => t.start()} title="Iniciar temporizador de estudio">
        <Icon name="timer" />
        <span>Hoy {t.todayMinutes} de {t.goal} min</span>
        <i className="timer-bar"><i style={{ width: `${pct}%` }} /></i>
      </button>
    )
  }
  return (
    <span className={`timer-pill${t.running ? ' on' : ' paused'}`}>
      <button type="button" className="timer-main" onClick={() => (t.running ? t.pause() : t.start())} aria-label={t.running ? 'Pausar' : 'Reanudar'}>
        <Icon name={t.running ? 'pause' : 'play'} />
        <b>{clock(t.seconds)}</b>
        {!compact && t.target.title && <span className="timer-what">{t.target.title}</span>}
      </button>
      <button type="button" className="timer-stop" onClick={stop} aria-label="Terminar y guardar" title="Terminar y guardar"><Icon name="stop" /></button>
    </span>
  )
}

/** Botón para estudiar un tema con el temporizador. */
export function StudyThisButton({ target }: { target: TimerTarget }) {
  const t = useStudyTimer()
  if (!t.ready) return null
  const same = t.target.topic_id && t.target.topic_id === target.topic_id
  if (t.running && same) return <button className="btn ghost" onClick={t.pause}><Icon name="pause" />{clock(t.seconds)}</button>
  return <button className="btn ghost" onClick={() => t.start(target)} disabled={t.running && !same} title={t.running ? 'Ya hay un temporizador corriendo' : undefined}><Icon name="timer" />Estudiar con temporizador</button>
}

/** Panel de hoy: tiempo contra la meta, racha, semana y logros. */
export default function MotivationPanel() {
  const { profile } = useAuth()
  const t = useStudyTimer()
  const toast = useToast()
  const [m, setM] = useState<Motivation | null>(null)
  const [showAll, setShowAll] = useState(false)

  useEffect(() => {
    if (profile && t.ready) loadMotivation(profile.id, t.goal).then(setM)
  }, [profile?.id, t.goal, t.ready, t.todayMinutes > 0]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!t.ready) return null
  const pct = Math.min(1, t.todayMinutes / t.goal)
  const r = 34, c = 2 * Math.PI * r
  const maxWeek = Math.max(t.goal, ...(m?.week.map((w) => w.minutes) ?? [0]))
  const earned = m?.achievements.filter((a) => a.done) ?? []
  const next = m?.achievements.filter((a) => !a.done).sort((a, b) => b.progress - a.progress).slice(0, 2) ?? []

  return (
    <div className="card motivation">
      <div className="mot-today">
        <svg viewBox="0 0 80 80" className="ring" aria-hidden>
          <circle cx="40" cy="40" r={r} className="ring-bg" />
          <circle cx="40" cy="40" r={r} className="ring-fg" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} />
        </svg>
        <div>
          <div className="small muted">Hoy</div>
          <div className="mot-big"><b>{t.todayMinutes}</b> de
            <select className="goal-select" value={t.goal} aria-label="Meta diaria" onChange={async (e) => { const err = await t.setGoal(Number(e.target.value)); if (err) toast(err) }}>
              {[...new Set([...GOALS, t.goal])].sort((a, b) => a - b).map((g) => <option key={g} value={g}>{g}</option>)}
            </select> min
          </div>
          <div className="row" style={{ gap: 6, marginTop: 8 }}>
            {t.running ? (
              <button className="btn ghost sm" onClick={t.pause}><Icon name="pause" />{clock(t.seconds)}</button>
            ) : (
              <button className="btn primary sm" onClick={() => t.start()}><Icon name="play" />{t.seconds ? `Reanudar ${clock(t.seconds)}` : 'Iniciar'}</button>
            )}
            {t.seconds > 0 && <button className="btn quiet sm" onClick={async () => { const err = await t.stop(); toast(err ?? 'Sesión guardada') }}>Terminar</button>}
          </div>
        </div>
      </div>

      <div className="mot-streak">
        <div className="small muted">Racha</div>
        <div className="mot-big"><b>{m?.streak ?? 0}</b> {m?.streak === 1 ? 'día' : 'días'}</div>
        <div className="tiny muted">{m ? `Mejor ${m.best}, estudio, repaso o investigación cuentan` : ''}</div>
      </div>

      <div className="mot-week" aria-label="Minutos de los últimos 7 días">
        {(m?.week ?? []).map((w) => (
          <div key={w.day} className={`wk${w.minutes >= t.goal ? ' met' : w.active ? ' act' : ''}`} title={`${w.minutes} min`}>
            <i style={{ height: `${Math.max(4, (w.minutes / maxWeek) * 54)}px` }} />
            <span>{new Date(w.day + 'T12:00').toLocaleDateString('es-MX', { weekday: 'narrow' })}</span>
          </div>
        ))}
      </div>

      {m && (
        <div className="mot-badges">
          {(showAll ? m.achievements : [...earned.slice(-3), ...next]).map((a) => (
            <span key={a.key} className={`badge${a.done ? ' done' : ''}`} title={a.done ? 'Logrado' : `${Math.round(a.progress * 100)}%`}>
              {a.done && <Icon name="check" />}{a.label}
              {!a.done && <i className="badge-bar"><i style={{ width: `${Math.round(a.progress * 100)}%` }} /></i>}
            </span>
          ))}
          <button className="btn quiet sm" onClick={() => setShowAll((x) => !x)}>{showAll ? 'Menos' : `Logros ${earned.length} de ${m.achievements.length}`}</button>
        </div>
      )}
    </div>
  )
}
