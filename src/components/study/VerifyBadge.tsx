import { useState } from 'react'
import type { StudySource } from '../../lib/types'
import { verifySource } from '../../lib/study'
import { useToast } from '../ui'

const LABEL = {
  verificada: { text: 'Verificada', cls: 'ok' },
  parcial: { text: 'Con observaciones', cls: 'soon' },
  dudosa: { text: 'Dudosa, no se usa', cls: 'late' },
  pendiente: { text: 'Sin verificar', cls: 'outline' },
} as const

/** Estado de verificación de una fuente, con el detalle y el botón para verificarla. */
export default function VerifyBadge({ source, canVerify, onDone }: { source: StudySource; canVerify: boolean; onDone: () => void }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  if (source.verify_status === undefined) return null // migración 12 sin aplicar
  const st = LABEL[source.verify_status] ?? LABEL.pendiente
  const m = source.verify_meta ?? {}
  const go = async () => {
    setBusy(true)
    const r = await verifySource(source.id)
    setBusy(false)
    if (r.error) toast(r.error)
    else onDone()
  }
  if (busy) return <span className="chip outline thinking">Verificando</span>
  return (
    <span className="verify">
      <button type="button" className={`chip ${st.cls}`} onClick={() => setOpen((o) => !o)} disabled={source.verify_status === 'pendiente'} title={source.verify_note || undefined}>{st.text}</button>
      {canVerify && source.verify_status === 'pendiente' && <button type="button" className="btn quiet sm" onClick={go}>Verificar</button>}
      {open && source.verify_status !== 'pendiente' && (
        <span className="verify-pop card small" onClick={() => setOpen(false)}>
          {m.work && <span className="strong" style={{ display: 'block' }}>{[m.work, m.authors?.slice(0, 3).join(', '), m.publisher, m.edition, m.year].filter(Boolean).join(', ')}</span>}
          {m.identifier && <span className="tiny muted" style={{ display: 'block' }}>{m.identifier}</span>}
          {source.verify_note && <span style={{ display: 'block', marginTop: 6 }}>{source.verify_note}</span>}
          {m.relevance && <span className="muted" style={{ display: 'block', marginTop: 6 }}>{m.relevance}</span>}
          {m.url && <a href={m.url} target="_blank" rel="noreferrer" className="tiny" style={{ display: 'block', marginTop: 6 }} onClick={(e) => e.stopPropagation()}>Fuente de la verificación</a>}
          {canVerify && <button type="button" className="btn ghost sm" style={{ marginTop: 10 }} onClick={go}>Verificar de nuevo</button>}
        </span>
      )}
    </span>
  )
}
