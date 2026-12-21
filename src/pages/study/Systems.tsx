import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import { monthKey } from '../../lib/study'
import { SYSTEMS, SYSTEMS_PLAN, systemsFor } from '../../lib/systems'
import type { StudyTopic } from '../../lib/types'
import { Field, useToast } from '../../components/ui'
import { Icon } from '../../components/Icon'

const KEY = 'sistemas_sub'

/** Temas sugeridos por aparatos y sistemas, ordenados según la subespecialidad que se quiere. */
export default function Systems() {
  const { profile, specialtyName } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const subs = useMemo(() => [...new Set(SYSTEMS.flatMap((s) => s.subs))].sort((a, b) => a.localeCompare(b, 'es')), [])
  const own = specialtyName(profile?.subspecialty_id)
  const [sub, setSub] = useState(() => localStorage.getItem(KEY) ?? (subs.includes(own) ? own : ''))
  const [planId, setPlanId] = useState<string | null>(null)
  const [have, setHave] = useState<Map<string, string>>(new Map())
  const [busy, setBusy] = useState('')

  useEffect(() => {
    if (!profile) return
    supabase.from('study_plans').select('id').eq('user_id', profile.id).eq('title', SYSTEMS_PLAN).is('program_id', null).limit(1).maybeSingle().then(async ({ data }) => {
      if (!data) return
      setPlanId(data.id)
      const { data: ts } = await supabase.from('study_topics').select('id,title').eq('plan_id', data.id).is('parent_id', null)
      setHave(new Map(((ts ?? []) as Pick<StudyTopic, 'id' | 'title'>[]).map((t) => [t.title.toLowerCase(), t.id])))
    })
  }, [profile?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (v: string) => { setSub(v); if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY) }
  const list = systemsFor(sub)

  const study = async (system: string, title: string) => {
    const existing = have.get(title.toLowerCase())
    if (existing) { nav(`/estudio/tema/${existing}`); return }
    setBusy(title)
    let pid = planId
    if (!pid) {
      const { data, error } = await supabase.from('study_plans').insert({ title: SYSTEMS_PLAN, description: 'Temas elegidos por aparatos y sistemas' }).select('id').single()
      if (error || !data) { setBusy(''); toast(error?.message ?? 'No se pudo crear el plan'); return }
      pid = data.id as string
      setPlanId(pid)
    }
    const { data, error } = await supabase.from('study_topics').insert({ plan_id: pid, title, summary: system, month: monthKey(), position: have.size }).select('id').single()
    setBusy('')
    if (error || !data) { toast(error?.message ?? 'No se pudo agregar'); return }
    nav(`/estudio/tema/${data.id}`)
  }

  return (
    <>
      <Link to="/estudio" className="back"><Icon name="back" />Estudio</Link>
      <div className="page-head">
        <div>
          <div className="eyebrow">Estudio</div>
          <h1>Por aparatos y sistemas</h1>
          <p className="muted small" style={{ marginTop: 6, maxWidth: 640 }}>Además de seguir tu plan, elige cualquier tema. Se guarda en tu plan {SYSTEMS_PLAN} con guía, tarjetas, presentación y práctica.</p>
        </div>
        <Field label="Subespecialidad que quieres">
          <select className="select" value={sub} onChange={(e) => choose(e.target.value)}>
            <option value="">Cirugía general, todos</option>
            {subs.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </Field>
      </div>
      <div className="systems stagger">
        {list.map((s) => (
          <section key={s.key} className={`card system${s.match ? ' match' : ''}`}>
            <h3>{s.name}{s.match && <span className="chip brand">Para ti</span>}</h3>
            <div style={{ marginTop: 8 }}>
              {s.topics.map((t) => {
                const added = have.has(t.toLowerCase())
                return (
                  <div key={t} className="system-topic">
                    <span>{t}</span>
                    <button className={`btn ${added ? 'quiet' : 'ghost'} sm`} disabled={!!busy} onClick={() => study(s.name, t)}>
                      {busy === t ? 'Agregando' : added ? 'Abrir' : 'Estudiar'}
                    </button>
                  </div>
                )
              })}
            </div>
          </section>
        ))}
      </div>
    </>
  )
}
