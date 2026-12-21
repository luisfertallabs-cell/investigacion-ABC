import type { ReactNode } from 'react'
import Badger from './Badger'

export default function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="auth">
      <div className="auth-art">
        <Badger size={240} idle interactive />
        <div>
          <h2>SARA</h2>
          <p>Sistema de Aprendizaje para Residentes del ABC</p>
        </div>
      </div>
      <div className="auth-form">
        <div className="auth-box">
          <div className="auth-hero">
            <Badger size={136} idle interactive />
            <strong>SARA</strong>
          </div>
          <img className="logo" src="./logo.png" alt="Centro Médico ABC" />
          {children}
        </div>
      </div>
    </div>
  )
}
