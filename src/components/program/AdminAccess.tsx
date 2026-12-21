import { useState } from 'react'
import { redeemAdminCode, requestAdminCode } from '../../lib/programs'
import { Field, Modal, useToast } from '../ui'

/** Pedir y canjear el código para administrar un programa. */
export default function AdminAccess({ programId, programName, onClose, onDone }: { programId: string; programName: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState('')
  const [sent, setSent] = useState(false)
  const [msg, setMsg] = useState('')

  const ask = async () => {
    setBusy('Enviando'); setMsg('')
    const r = await requestAdminCode(programId)
    setBusy('')
    if ('error' in r) { setMsg(r.error); return }
    setSent(true)
    setMsg('Solicitud enviada. La dirección de SARA recibió tu código por correo; cuando te autorice te lo entregará. Vence en 72 horas.')
  }
  const redeem = async () => {
    setBusy('Verificando'); setMsg('')
    const r = await redeemAdminCode(programId, code)
    setBusy('')
    if (!r.ok) { setMsg(r.message); return }
    toast(r.message)
    onDone()
    onClose()
  }

  return (
    <Modal title="Administrar el programa" onClose={onClose}
      footer={<><button className="btn ghost" onClick={onClose}>Cerrar</button><button className="btn primary" disabled={!!busy || code.replace(/\D/g, '').length !== 6} onClick={redeem}>{busy === 'Verificando' ? busy : 'Canjear código'}</button></>}>
      <p className="small">Para administrar <b>{programName}</b> necesitas un código de 6 dígitos que autoriza la dirección de SARA. Al administrar podrás ver la actividad de los integrantes, aceptar solicitudes, armar el calendario y repartir clases. La lista de administradores es pública.</p>
      <div className="row wrap" style={{ margin: '14px 0' }}>
        <button className="btn ghost" disabled={!!busy} onClick={ask}>{busy === 'Enviando' ? busy : sent ? 'Pedir otro código' : 'Solicitar código'}</button>
        <span className="tiny muted">Máximo 3 solicitudes al día</span>
      </div>
      <Field label="Tengo el código" full>
        <input className="input code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="000000" value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))} />
      </Field>
      {msg && <p className="note small" style={{ marginTop: 10 }}>{msg}</p>}
    </Modal>
  )
}
