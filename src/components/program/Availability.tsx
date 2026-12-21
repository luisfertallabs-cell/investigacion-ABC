import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { fmtDate } from '../../lib/format'
import type { ProgramAvailability } from '../../lib/types'
import { Field, Modal, useToast } from '../ui'
import { Icon } from '../Icon'

export interface AvPerson { id: string; name: string; year: number | null }

export const AV_LABEL: Record<ProgramAvailability['kind'], string> = {
  rotacion: 'Rotación', vacaciones: 'Vacaciones', disponible: 'En el servicio', otro: 'Otro',
}

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
const monthRange = (m: string) => {
  const [y, mo] = m.split('-').map(Number)
  const end = new Date(y, mo, 0).getDate()
  return { start: `${m}-01`, end: `${m}-${String(end).padStart(2, '0')}` }
}
const monthName = (m: string) => new Date(`${m}-15T12:00:00`).toLocaleDateString('es-MX', { month: 'long', year: 'numeric' })
const span = (a: ProgramAvailability) => a.start_date === a.end_date
  ? fmtDate(a.start_date, { day: 'numeric', month: 'short' })
  : `${fmtDate(a.start_date, { day: 'numeric', month: 'short' })} al ${fmtDate(a.end_date, { day: 'numeric', month: 'short' })}`

/** Rotaciones, vacaciones y disponibilidad del mes; el admin ve a todos para armar el calendario. */
export default function Availability({ programId, admin, me, people, onChange }: { programId: string; admin: boolean; me: string; people: AvPerson[]; onChange?: (rows: ProgramAvailability[]) => void }) {
  const toast = useToast()
  const next = useMemo(() => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 1); return monthKey(d) }, [])
  const [month, setMonth] = useState(next)
  const [rows, setRows] = useState<ProgramAvailability[]>([])
  const [adding, setAdding] = useState<Partial<ProgramAvailability> | null>(null)

  const load = async () => {
    const { data } = await supabase.from('program_availability').select('*').eq('program_id', programId).order('start_date')
    const list = (data as ProgramAvailability[]) ?? []
    setRows(list)
    onChange?.(list)
  }
  useEffect(() => { load() }, [programId]) // eslint-disable-line react-hooks/exhaustive-deps

  const { start, end } = monthRange(month)
  const inMonth = rows.filter((r) => r.start_date <= end && r.end_date >= start)
  const mine = rows.filter((r) => r.user_id === me && r.end_date >= new Date().toISOString().slice(0, 10))
  const nextRange = monthRange(next)
  const missingNext = !rows.some((r) => r.user_id === me && r.start_date <= nextRange.end && r.end_date >= nextRange.start)

  const open = (p: Partial<ProgramAvailability> = {}) => setAdding({ kind: 'rotacion', start_date: nextRange.start, end_date: nextRange.end, place: '', notes: '', user_id: me, ...p })
  const fullMonth = async () => {
    const { error } = await supabase.from('program_availability').insert({ program_id: programId, kind: 'disponible', start_date: nextRange.start, end_date: nextRange.end })
    if (error) toast(error.message); else { toast('Registrado'); load() }
  }
  const save = async () => {
    if (!adding) return
    const { id, ...f } = adding
    const row = { program_id: programId, kind: f.kind, start_date: f.start_date, end_date: f.end_date, place: (f.place ?? '').trim(), notes: (f.notes ?? '').trim(), user_id: f.user_id ?? me }
    const { error } = id ? await supabase.from('program_availability').update(row).eq('id', id) : await supabase.from('program_availability').insert(row)
    if (error) toast(error.message); else { setAdding(null); load() }
  }
  const remove = async (r: ProgramAvailability) => {
    if (!confirm('¿Eliminar este periodo? Podrás restaurarlo desde Eliminados.')) return
    await supabase.from('program_availability').delete().eq('id', r.id)
    load()
  }

  return (
    <div className="stack" style={{ gap: 20 }}>
      {missingNext && (
        <div className="card notice-card">
          <div style={{ flex: 1 }}>
            <div className="strong">Registra tu disponibilidad de {monthName(next)}</div>
            <p className="small muted">Indica rotaciones fuera del servicio y vacaciones para que el calendario y el reparto de clases te tomen en cuenta.</p>
          </div>
          <div className="row wrap">
            <button className="btn ghost sm" onClick={fullMonth}>Estaré todo el mes</button>
            <button className="btn primary sm" onClick={() => open()}><Icon name="plus" />Rotación o vacaciones</button>
          </div>
        </div>
      )}

      <section>
        <div className="section-head"><h2>Lo mío</h2><button className="btn quiet sm" onClick={() => open()}><Icon name="plus" />Agregar periodo</button></div>
        {!mine.length ? <p className="small muted">Sin periodos registrados.</p> : (
          <div className="list">
            {mine.map((r) => (
              <div key={r.id} className="list-row">
                <span className="small"><span className={`chip av-${r.kind}`}>{AV_LABEL[r.kind]}</span> {span(r)}{r.place ? `, ${r.place}` : ''}</span>
                <div className="row" style={{ gap: 4 }}>
                  <button className="icon-btn sm" aria-label="Editar" onClick={() => setAdding(r)}><Icon name="edit" /></button>
                  <button className="icon-btn sm" aria-label="Eliminar" onClick={() => remove(r)}><Icon name="trash" /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {admin && (
        <section>
          <div className="section-head">
            <h2>Disponibilidad del programa</h2>
            <input type="month" className="input sm" style={{ width: 'auto' }} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Mes" />
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Residente</th><th>{monthName(month)}</th><th /></tr></thead>
              <tbody>
                {people.map((p) => {
                  const list = inMonth.filter((r) => r.user_id === p.id)
                  return (
                    <tr key={p.id}>
                      <td className="small">{p.name}{p.year ? `, R${p.year}` : ''}</td>
                      <td className="small">{list.length ? list.map((r) => (
                        <button key={r.id} className={`chip av-${r.kind}`} style={{ marginRight: 6 }} onClick={() => setAdding(r)}>{AV_LABEL[r.kind]} {span(r)}{r.place ? `, ${r.place}` : ''}</button>
                      )) : <span className="chip soon">Sin registrar</span>}</td>
                      <td><button className="icon-btn sm" aria-label="Agregar" onClick={() => open({ user_id: p.id, start_date: start, end_date: end })}><Icon name="plus" /></button></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {adding && (
        <Modal title={adding.id ? 'Editar periodo' : 'Nuevo periodo'} onClose={() => setAdding(null)}
          footer={<><button className="btn ghost" onClick={() => setAdding(null)}>Cancelar</button><button className="btn primary" disabled={!adding.start_date || !adding.end_date || adding.end_date < adding.start_date} onClick={save}>Guardar</button></>}>
          <div className="form-grid">
            {admin && !adding.id && (
              <Field label="Residente" full>
                <select className="select" value={adding.user_id ?? me} onChange={(e) => setAdding({ ...adding, user_id: e.target.value })}>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
              </Field>
            )}
            <Field label="Tipo" full>
              <select className="select" value={adding.kind} onChange={(e) => setAdding({ ...adding, kind: e.target.value as ProgramAvailability['kind'] })}>
                {(Object.keys(AV_LABEL) as ProgramAvailability['kind'][]).map((k) => <option key={k} value={k}>{AV_LABEL[k]}</option>)}
              </select>
            </Field>
            <Field label="Del"><input type="date" className="input" value={adding.start_date ?? ''} onChange={(e) => setAdding({ ...adding, start_date: e.target.value })} /></Field>
            <Field label="Al"><input type="date" className="input" value={adding.end_date ?? ''} onChange={(e) => setAdding({ ...adding, end_date: e.target.value })} /></Field>
            <Field label="Sede o servicio" full hint="Opcional"><input className="input" value={adding.place ?? ''} onChange={(e) => setAdding({ ...adding, place: e.target.value })} placeholder="Trasplantes, Hospital Santa Fe" /></Field>
            <Field label="Notas" full hint="Opcional"><input className="input" value={adding.notes ?? ''} onChange={(e) => setAdding({ ...adding, notes: e.target.value })} /></Field>
          </div>
        </Modal>
      )}
    </div>
  )
}
