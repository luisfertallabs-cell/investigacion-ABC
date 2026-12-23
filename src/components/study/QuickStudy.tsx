import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { isoDate, today } from '../../lib/format'
import { LEVELS } from '../../lib/srs'
import { loadProgress, nextTopic } from '../../lib/progress'
import type { StudyTopic } from '../../lib/types'
import { Icon } from '../Icon'
import GenerateModal from './Generate'

type Row = { topic_id: string | null; plan_id: string | null; level: number; due: number; fresh: number; total: number }

/**
 * Accesos directos para estudiar en cualquier momento: repasar lo pendiente (con el límite
 * diario de tarjetas nuevas), por nivel, por tema, cuestionario rápido, siguiente tema y
 * generar material.
 */
export default function QuickStudy({ compact }: { compact?: boolean }) {
  const { profile } = useAuth()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [learned, setLearned] = useState(0)
  const [titles, setTitles] = useState<Map<string, string>>(new Map())
  const [next, setNext] = useState<StudyTopic | null>(null)
  const [gen, setGen] = useState(false)

  const load = async () => {
    if (!profile) return
    const t = isoDate(today())
    const [{ data, error }, { count }] = await Promise.all([
      supabase.rpc('card_summary'),
      supabase.from('study_reviews').select('id', { count: 'exact', head: true }).eq('user_id', profile.id).is('elapsed_days', null).gte('reviewed_at', `${t}T00:00:00`),
    ])
    let list = (data as Row[] | null) ?? []
    if (error) {
      // Sin la migración 26: cuenta solo las pendientes.
      const { count: due } = await supabase.from('flashcards').select('id', { count: 'exact', head: true }).eq('suspended', false).lte('due', t)
      list = [{ topic_id: null, plan_id: null, level: 2, due: due ?? 0, fresh: 0, total: due ?? 0 }]
    }
    setRows(list)
    setLearned(count ?? 0)
    const ids = [...new Set(list.filter((r) => r.topic_id && (r.due || r.fresh)).map((r) => r.topic_id!))].slice(0, 40)
    if (ids.length) {
      const { data: ts } = await supabase.from('study_topics').select('id,title').in('id', ids)
      setTitles(new Map(((ts ?? []) as { id: string; title: string }[]).map((x) => [x.id, x.title])))
    }
    const { data: plans } = await supabase.from('study_plans').select('id').order('created_at', { ascending: false }).limit(20)
    const pids = ((plans ?? []) as { id: string }[]).map((p) => p.id)
    if (pids.length) {
      const [{ data: ts }, prog] = await Promise.all([
        supabase.from('study_topics').select('id,plan_id,parent_id,month,title,summary,position').in('plan_id', pids).is('parent_id', null).order('position').limit(2000),
        loadProgress(pids),
      ])
      setNext(nextTopic((ts as StudyTopic[]) ?? [], prog))
    }
  }
  useEffect(() => { load() }, [profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const newLeft = Math.max(0, (profile?.new_cards_per_day ?? 20) - learned)
  const due = (rows ?? []).reduce((a, r) => a + r.due, 0)
  const fresh = Math.min(newLeft, (rows ?? []).reduce((a, r) => a + r.fresh, 0))
  const byLevel = (l: number) => (rows ?? []).filter((r) => r.level === l).reduce((a, r) => a + r.due + r.fresh, 0)
  const byTopic = new Map<string, number>()
  for (const r of rows ?? []) if (r.topic_id && r.due) byTopic.set(r.topic_id, (byTopic.get(r.topic_id) ?? 0) + r.due)
  const topTopics = [...byTopic.entries()].filter(([id]) => titles.has(id)).sort((a, b) => b[1] - a[1]).slice(0, compact ? 3 : 6)
  const total = due + fresh

  return (
    <section className={`card quick-study${compact ? ' compact' : ''}`}>
      <div className="quick-head">
        <div>
          <div className="eyebrow">Estudiar ahora</div>
          <h3>{rows === null ? 'Preparando tu sesión' : total ? `${total} tarjetas para hoy` : 'Al día con el repaso'}</h3>
          <p className="small muted">{rows === null ? '' : total ? `${due} de repaso y ${fresh} nuevas` : 'Adelanta repaso, practica un nivel o genera material nuevo'}</p>
        </div>
        <Link to="/estudio/repaso" className="btn primary lg"><Icon name="play" />{total ? 'Repasar ahora' : 'Practicar'}</Link>
      </div>
      <div className="quick-grid">
        <Link to="/estudio/repaso?modo=cuestionario" className="quick-btn"><Icon name="quiz" /><span>Cuestionario rápido</span></Link>
        <Link to="/estudio/repaso?modo=escribir" className="quick-btn"><Icon name="pen" /><span>Escribir respuestas</span></Link>
        {next && <Link to={`/estudio/tema/${next.id}`} className="quick-btn"><Icon name="book" /><span>Siguiente tema</span><small>{next.title}</small></Link>}
        <button className="quick-btn" onClick={() => setGen(true)}><Icon name="plus" /><span>Generar tarjetas, cuestionario o guía</span></button>
      </div>
      {!compact && (
        <div className="pill-row" aria-label="Repasar por nivel">
          {LEVELS.map((l) => (
            <Link key={l.value} to={`/estudio/repaso?nivel=${l.value}`} className="pill" title={l.hint}>{l.value} {l.label}<span className="n">{byLevel(l.value) || ''}</span></Link>
          ))}
        </div>
      )}
      {topTopics.length > 0 && (
        <div className="pill-row" aria-label="Repasar por tema">
          {topTopics.map(([id, n]) => <Link key={id} to={`/estudio/repaso?tema=${id}`} className="pill">{titles.get(id)}<span className="n">{n}</span></Link>)}
        </div>
      )}
      {gen && <GenerateModal onClose={() => setGen(false)} onDone={load} />}
    </section>
  )
}
