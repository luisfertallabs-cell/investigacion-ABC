import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Empty, Skeleton, useToast } from '../components/ui'
import { Icon } from '../components/Icon'

/** Nombre visible de cada tabla que puede ir a la papelera. */
const KIND: Record<string, string> = {
  projects: 'Proyecto', project_members: 'Integrante del proyecto', project_variables: 'Variable', project_tasks: 'Pendiente del proyecto',
  records: 'Registro', project_external_authors: 'Coautor externo', project_messages: 'Mensaje del proyecto', project_documents: 'Enlace de Google',
  submissions: 'Envío', agenda_items: 'Pendiente', groups: 'Grupo', group_members: 'Integrante del grupo', calendar_events: 'Evento',
  advisor_threads: 'Conversación', patients: 'Paciente', clinical_notes: 'Nota clínica', ideas: 'Idea', programs: 'Programa',
  program_members: 'Integrante del programa', direct_messages: 'Mensaje', shared_docs: 'Enlace de Google', study_plans: 'Plan de estudio',
  study_topics: 'Tema', study_sources: 'Fuente', flashcards: 'Tarjeta', quizzes: 'Evaluación', presentations: 'Presentación',
  refs: 'Referencia', docs: 'Documento', congresses: 'Congreso', exams: 'Examen', program_classes: 'Clase',
}
const ICON: Record<string, string> = {
  projects: 'folder', project_tasks: 'tasks', agenda_items: 'agenda', records: 'database', docs: 'doc', refs: 'quote', study_plans: 'book',
  study_topics: 'book', flashcards: 'cards', quizzes: 'quiz', presentations: 'slides', patients: 'clipboard', clinical_notes: 'clipboard',
  ideas: 'bulb', programs: 'users', groups: 'users', calendar_events: 'calendar', congresses: 'calendar', direct_messages: 'message',
  project_messages: 'chat', advisor_threads: 'ask', study_sources: 'layers', submissions: 'send', exams: 'quiz',
}

interface Batch { batch: number; deleted_at: string; items: { t: string; label: string }[]; dependents: number }

const when = (iso: string) => new Date(iso).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const daysLeft = (iso: string) => Math.max(0, 30 - Math.floor((Date.now() - new Date(iso).getTime()) / 86400000))

/** Eliminados recientemente: todo lo que el usuario borró en los últimos 30 días, con restaurar. */
export default function Trash() {
  const toast = useToast()
  const [list, setList] = useState<Batch[] | null>(null)
  const [busy, setBusy] = useState<number | 'all' | null>(null)
  const [missing, setMissing] = useState(false)

  const load = () => supabase.rpc('trash_list').then(({ data, error }) => {
    if (error) { setMissing(true); setList([]); return }
    setList((data as Batch[]) ?? [])
  })
  useEffect(() => { load() }, [])

  const restore = async (b: Batch) => {
    setBusy(b.batch)
    const { data, error } = await supabase.rpc('trash_restore', { b: b.batch })
    setBusy(null)
    if (error) { toast(error.message); return }
    const r = data as { restored: number; failed: number }
    toast(r.failed ? `Restaurado en parte: ${r.failed} elementos ya no tenían a dónde volver` : 'Restaurado')
    setList((l) => (l ?? []).filter((x) => x.batch !== b.batch))
  }

  const purge = async (b?: Batch) => {
    if (!confirm(b ? '¿Eliminar definitivamente? Ya no se podrá restaurar.' : '¿Vaciar la papelera? Nada de lo que contiene se podrá restaurar.')) return
    setBusy(b ? b.batch : 'all')
    const { error } = await supabase.rpc('trash_purge', { b: b ? b.batch : null })
    setBusy(null)
    if (error) { toast(error.message); return }
    setList((l) => (b ? (l ?? []).filter((x) => x.batch !== b.batch) : []))
  }

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">General</div>
          <h1>Eliminados recientemente</h1>
          <p className="small muted" style={{ marginTop: 6 }}>Lo que eliminas se guarda 30 días; restáuralo tal como estaba, con todo lo que contenía</p>
        </div>
        {!!list?.length && <button className="btn ghost" disabled={busy !== null} onClick={() => purge()}><Icon name="trash" />Vaciar</button>}
      </div>

      {!list ? <Skeleton n={4} h={56} /> : missing ? (
        <Empty icon="trash">Falta aplicar la migración de la papelera en Supabase</Empty>
      ) : !list.length ? <Empty icon="trash">No has eliminado nada en los últimos 30 días</Empty> : (
        <div className="list stagger">
          {list.map((b) => {
            const first = b.items[0]
            const more = b.items.length - 1
            return (
              <div key={b.batch} className="list-row notice">
                <span className="notice-icon"><Icon name={ICON[first.t] ?? 'doc'} /></span>
                <div className="notice-main" style={{ cursor: 'default' }}>
                  <span className="strong small clamp">{first.label || KIND[first.t] || 'Elemento'}</span>
                  <span className="small muted">
                    {KIND[first.t] ?? 'Elemento'}
                    {more > 0 && ` y ${more} ${more === 1 ? 'elemento más' : 'elementos más'}`}
                    {b.dependents > 0 && `, con ${b.dependents} ${b.dependents === 1 ? 'elemento' : 'elementos'} dentro`}
                  </span>
                  <span className="tiny muted">Eliminado el {when(b.deleted_at)}, quedan {daysLeft(b.deleted_at)} días</span>
                </div>
                <div className="row" style={{ gap: 4, flexShrink: 0 }}>
                  <button className="btn sm" disabled={busy !== null} onClick={() => restore(b)}><Icon name="undo" />{busy === b.batch ? 'Restaurando' : 'Restaurar'}</button>
                  <button className="icon-btn" aria-label="Eliminar definitivamente" title="Eliminar definitivamente" disabled={busy !== null} onClick={() => purge(b)}><Icon name="x" /></button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}
