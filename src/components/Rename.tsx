import { useState, type MouseEvent } from 'react'
import { supabase } from '../lib/supabase'
import { Field, Modal, useToast } from './ui'
import { Icon } from './Icon'

// Botón de lápiz para corregir el nombre de algo que el usuario creó.
// La base (RLS) decide quién puede; mostrarlo solo a quien edita.

type Table = 'programs' | 'study_plans' | 'study_topics' | 'study_sources' | 'quizzes' | 'advisor_threads' | 'shared_docs' | 'project_documents'

export default function Rename({ table, id, value, max = 200, min = 1, column = 'title', what = 'nombre', onDone, className = 'icon-btn' }: {
  table: Table
  column?: 'title' | 'name'
  min?: number
  id: string
  value: string
  max?: number
  what?: string
  onDone: (title: string) => void
  className?: string
}) {
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(value)
  const [busy, setBusy] = useState(false)

  const start = (e: MouseEvent) => { e.preventDefault(); e.stopPropagation(); setText(value); setOpen(true) }

  const save = async () => {
    const title = text.trim().slice(0, max)
    if (!title || title === value) { setOpen(false); return }
    if (title.length < min) { toast(`Escribe al menos ${min} caracteres`); return }
    setBusy(true)
    const { data, error } = await supabase.from(table).update({ [column]: title }).eq('id', id).select('id')
    setBusy(false)
    if (error || !data?.length) { toast(error?.message ?? 'No tienes permiso para cambiar el nombre'); return }
    onDone(title)
    setOpen(false)
    toast('Nombre actualizado')
  }

  return (
    <>
      <button type="button" className={className} onClick={start} aria-label={`Cambiar ${what}`} title={`Cambiar ${what}`}><Icon name="edit" /></button>
      {open && (
        <span onClick={(e) => e.stopPropagation()}>
        <Modal title={`Cambiar ${what}`} onClose={() => setOpen(false)} footer={<>
          <button className="btn ghost" onClick={() => setOpen(false)}>Cancelar</button>
          <button className="btn primary" disabled={busy || !text.trim()} onClick={save}>{busy ? 'Guardando' : 'Guardar'}</button>
        </>}>
          <form onSubmit={(e) => { e.preventDefault(); save() }}>
            <Field label="Nombre" full><input className="input" autoFocus maxLength={max} value={text} onChange={(e) => setText(e.target.value)} /></Field>
          </form>
        </Modal>
        </span>
      )}
    </>
  )
}
