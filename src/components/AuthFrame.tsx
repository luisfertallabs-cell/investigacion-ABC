import type { ReactNode } from 'react'

export default function AuthFrame({ children }: { children: ReactNode }) {
  return (
    <div className="auth">
      <div className="auth-art">
        <img className="mark" src="./sara.svg" alt="" />
        <div>
          <h2>SARA</h2>
          <p>Sistema de Aprendizaje para Residentes del ABC</p>
        </div>
      </div>
      <div className="auth-form">
        <div className="auth-box">
          <img className="logo" src="./logo.png" alt="Centro Médico ABC" />
          {children}
        </div>
      </div>
    </div>
  )
}
