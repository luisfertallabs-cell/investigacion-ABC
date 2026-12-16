import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { GRADES, nextLabel, schedule } from '../../lib/srs'
import { isoDate, today } from '../../lib/format'
import type { Flashcard } from '../../lib/types'
import { Empty, Skeleton } from '../../components/ui'
import { Icon } from '../../components/Icon'

/** Sesión de repaso con repetición espaciada (SM 2). */
export default function Review() {
  const [params] = useSearchParams()
  const topicId = params.get('tema')
  const [queue, setQueue] = useState<Flashcard[] | null>(null)
  const [shown, setShown] = useState(false)
  const [done, setDone] = useState(0)
  const [upcoming, setUpcoming] = useState<{ due: string; n: number }[]>([])

  useEffect(() => {
    const t = isoDate(today())
    let q = supabase.from('flashcards').select('*').eq('suspended', false).lte('due', t).order('due').limit(200)
    if (topicId) q = q.eq('topic_id', topicId)
    q.then(({ data }) => setQueue(shuffle((data as Flashcard[]) ?? [])))
    supabase.from('flashcards').select('due').eq('suspended', false).gt('due', t).order('due').limit(1000).then(({ data }) => {
      const m = new Map<string, number>()
      for (const r of (data ?? []) as { due: string }[]) m.set(r.due, (m.get(r.due) ?? 0) + 1)
      setUpcoming([...m.entries()].slice(0, 7).map(([due, n]) => ({ due, n })))
    })
  }, [topicId])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea')) return
      if (e.key === ' ' && !shown) { e.preventDefault(); setShown(true) }
      if (shown && ['1', '2', '3', '4'].includes(e.key)) grade(Number(e.key) - 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const card = queue?.[0]
  const grade = async (g: number) => {
    if (!card || !queue) return
    const next = schedule(card, g)
    setShown(false)
    // Una tarjeta fallada vuelve al final de la sesión.
    setQueue(g === 0 ? [...queue.slice(1), { ...card, ...next }] : queue.slice(1))
    if (g > 0) setDone((d) => d + 1)
    await Promise.all([
      supabase.from('flashcards').update(next).eq('id', card.id),
      supabase.from('study_reviews').insert({ card_id: card.id, grade: g }),
    ])
  }

  if (!queue) return <Skeleton n={1} h={320} />
  return (
    <>
      <Link to={topicId ? `/estudio/tema/${topicId}` : '/estudio'} className="back"><Icon name="back" />{topicId ? 'Tema' : 'Estudio'}</Link>
      <div className="page-head">
        <div><div className="eyebrow">Repetición espaciada</div><h1>Repaso</h1></div>
        <span className="muted small">{done} repasadas, {queue.length} pendientes</span>
      </div>
      {!card ? (
        <Empty icon="check">
          {done ? 'Terminaste el repaso de hoy.' : 'No hay tarjetas pendientes hoy.'}
          {upcoming.length > 0 && <div className="small" style={{ marginTop: 10 }}>Siguientes: {upcoming.map((u) => `${new Date(u.due + 'T12:00').toLocaleDateString('es-MX', { weekday: 'short', day: 'numeric' })} (${u.n})`).join(', ')}</div>}
        </Empty>
      ) : (
        <div className="review">
          <div className="review-card" key={card.id + (shown ? 'b' : 'f')}>
            <div className="review-front">{card.front}</div>
            {shown && <><hr /><div className="review-back">{card.back}</div>{card.source && <div className="tiny muted" style={{ marginTop: 12 }}>{card.source}</div>}</>}
          </div>
          {!shown ? (
            <button className="btn primary lg" onClick={() => setShown(true)}>Mostrar respuesta</button>
          ) : (
            <div className="grade-row">
              {GRADES.map((g) => (
                <button key={g.value} className={`btn ${g.value === 0 ? 'ghost danger' : g.value === 2 ? 'primary' : 'ghost'}`} onClick={() => grade(g.value)}>
                  {g.label}<span className="tiny">{nextLabel(card, g.value)}</span>
                </button>
              ))}
            </div>
          )}
          <p className="tiny muted">Espacio muestra la respuesta; 1 a 4 califican.</p>
        </div>
      )}
    </>
  )
}

function shuffle<T>(a: T[]) {
  const b = [...a]
  for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]] }
  return b
}
