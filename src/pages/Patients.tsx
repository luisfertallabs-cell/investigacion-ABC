import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { daysUntil, isoDate, today } from '../lib/format'
import type { Patient } from '../lib/types'
import { Empty, Field, Modal, Segmented, Skeleton, useToast } from '../components/ui'
import { Icon } from '../components/Icon'

export const stayDay = (p: Pick<Patient, 'admission_date' | 'discharge_date'>) => {
  if (!p.admission_date) return null
  const end = p.discharge_date ? -(daysUntil(p.discharge_date) ?? 0) : 0
  return -(daysUntil(p.admission_date) ?? 0) - end + 1
}

export type PatientForm = Pick<Patient, 'full_name' | 'ish' | 'bed' | 'age' | 'sex' | 'admission_date' | 'diagnosis'>

export function PatientFields({ form, set }: { form: PatientForm; set: (p: Partial<PatientForm>) => void }) {
  return (
    <>
      <Field label="Nombre completo" required full>
        <input className="input" value={form.full_name} onChange={(e) => set({ full_name: e.target.value })} autoFocus />
      </Field>
      <Field label="ISH">
        <input className="input" value={form.ish ?? ''} onChange={(e) => set({ ish: e.target.value })} />
      </Field>
      <Field label="Cama">
        <input className="input" value={form.bed ?? ''} onChange={(e) => set({ bed: e.target.value })} />
      </Field>
      <Field label="Edad">
        <input className="input" type="number" min={0} max={130} value={form.age ?? ''} onChange={(e) => set({ age: e.target.value ? Number(e.target.value) : null })} />
      </Field>
      <Field label="Sexo" group>
        <Segmented value={form.sex} options={[{ value: 'F' as const, label: 'Femenino' }, { value: 'M' as const, label: 'Masculino' }]} onChange={(sex) => set({ sex })} />
      </Field>
      <Field label="Fecha de ingreso">
        <input className="input" type="date" value={form.admission_date ?? ''} onChange={(e) => set({ admission_date: e.target.value || null })} />
      </Field>
      <Field label="Diagnóstico" full>
        <input className="input" value={form.diagnosis} onChange={(e) => set({ diagnosis: e.target.value })} />
      </Field>
    </>
  )
}

export default function Patients() {
  const nav = useNavigate()
  const toast = useToast()
  const [list, setList] = useState<Patient[] | null>(null)
  const [tab, setTab] = useState<'activo' | 'egresado'>('activo')
  const [query, setQuery] = useState('')
  const [form, setForm] = useState<PatientForm | null>(null)

  useEffect(() => {
    supabase.from('patients').select('*').order('bed', { nullsFirst: false }).order('created_at')
      .then(({ data }) => setList((data as Patient[]) ?? []))
  }, [])

  async function create(e: FormEvent) {
    e.preventDefault()
    if (!form?.full_name.trim()) return
    const { data, error } = await supabase.from('patients').insert({
      ...form, full_name: form.full_name.trim(), ish: form.ish?.trim() || null, bed: form.bed?.trim() || null, diagnosis: form.diagnosis.trim(),
    }).select().single()
    if (error) return toast(error.message)
    nav(`/pacientes/${(data as Patient).id}`)
  }

  const q = query.trim().toLowerCase()
  const shown = (list ?? []).filter((p) => p.status === tab && (!q || [p.full_name, p.ish, p.bed, p.diagnosis].some((x) => x?.toLowerCase().includes(q))))

  return (
    <>
      <div className="page-head">
        <h1>Pacientes</h1>
        <button className="btn primary" onClick={() => setForm({ full_name: '', ish: '', bed: '', age: null, sex: null, admission_date: isoDate(today()), diagnosis: '' })}>
          <Icon name="plus" />Nuevo paciente
        </button>
      </div>

      <div className="row wrap" style={{ marginBottom: 20 }}>
        <div className="tabs" style={{ marginBottom: 0, flex: 1 }}>
          <button className={tab === 'activo' ? 'on' : ''} onClick={() => setTab('activo')}>Hospitalizados</button>
          <button className={tab === 'egresado' ? 'on' : ''} onClick={() => setTab('egresado')}>Egresados</button>
        </div>
        <input className="input" placeholder="Buscar" value={query} onChange={(e) => setQuery(e.target.value)} style={{ maxWidth: 240 }} />
      </div>

      {!list ? <Skeleton h={70} n={4} /> : shown.length === 0 ? (
        <Empty icon="clipboard">{tab === 'activo' ? 'Sin pacientes hospitalizados' : 'Sin egresos'}</Empty>
      ) : (
        <div className="stack stagger">
          {shown.map((p) => {
            const day = stayDay(p)
            return (
              <Link key={p.id} to={`/pacientes/${p.id}`} className="card link row wrap patient-row" style={{ padding: 16 }}>
                <span className="bed">{p.bed || 'Sin cama'}</span>
                <div style={{ flex: 1, minWidth: 180 }}>
                  <div className="strong">{p.full_name}</div>
                  <div className="small muted">{[p.ish ? `ISH ${p.ish}` : '', p.age != null ? `${p.age} años` : '', p.diagnosis].filter(Boolean).join(', ')}</div>
                </div>
                {day && <span className="chip outline">Día {day}</span>}
                {p.group_id && <span className="chip brand">Compartido</span>}
              </Link>
            )
          })}
        </div>
      )}

      <p className="small muted" style={{ marginTop: 22 }}>
        Datos personales sensibles. Solo los ves tú y, si lo compartes, tu grupo. El nombre y el ISH nunca se envían al asistente.
      </p>

      {form && (
        <Modal title="Nuevo paciente" onClose={() => setForm(null)} footer={<>
          <button className="btn ghost" onClick={() => setForm(null)}>Cancelar</button>
          <button className="btn primary" form="patient-form" disabled={!form.full_name.trim()}>Crear</button>
        </>}>
          <form id="patient-form" onSubmit={create} className="form-grid">
            <PatientFields form={form} set={(p) => setForm({ ...form, ...p })} />
          </form>
        </Modal>
      )}
    </>
  )
}
