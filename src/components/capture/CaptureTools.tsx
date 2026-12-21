import { useEffect, useRef, useState } from 'react'
import { readDocument } from '../../lib/study'
import { useToast } from '../ui'
import { Icon } from '../Icon'

/* eslint-disable @typescript-eslint/no-explicit-any */
type Rec = { lang: string; continuous: boolean; interimResults: boolean; start: () => void; stop: () => void; onresult: (e: any) => void; onend: () => void; onerror: (e: any) => void }
const SR: (new () => Rec) | undefined = typeof window !== 'undefined' ? ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition) : undefined

export const canDictate = !!SR

/** Junta texto nuevo al que ya había, con un espacio o salto de línea. */
export const appendText = (prev: string, add: string, sep = ' ') => (prev.trim() ? `${prev.replace(/\s+$/, '')}${sep}${add.trim()}` : add.trim())

/** Dictado con el reconocimiento de voz del navegador (español de México). Entrega cada frase terminada. */
export function useDictation(onText: (t: string) => void) {
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const rec = useRef<Rec | null>(null)
  const cb = useRef(onText)
  cb.current = onText
  useEffect(() => () => rec.current?.stop(), [])
  const start = () => {
    if (!SR || listening) return
    const r = new SR()
    r.lang = 'es-MX'; r.continuous = true; r.interimResults = true
    r.onresult = (e: any) => {
      let tmp = ''
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i]
        if (res.isFinal) cb.current(String(res[0].transcript).trim())
        else tmp += res[0].transcript
      }
      setInterim(tmp)
    }
    r.onend = () => { setListening(false); setInterim('') }
    r.onerror = () => { setListening(false); setInterim('') }
    rec.current = r
    r.start()
    setListening(true)
  }
  const stop = () => rec.current?.stop()
  return { listening, interim, start, stop, supported: !!SR }
}

/**
 * Botones de micrófono (dictar) y cámara (foto o PDF, transcrito con IA) para cualquier campo de texto.
 * `onText` recibe el texto nuevo; quien lo usa decide cómo juntarlo (normalmente con appendText).
 */
export default function CaptureTools({ onText, photo = true, size = 'sm' }: { onText: (t: string) => void; photo?: boolean; size?: 'sm' | 'md' }) {
  const toast = useToast()
  const d = useDictation(onText)
  const [reading, setReading] = useState('')
  const readFile = async (f: File) => {
    try {
      const x = await readDocument(f, setReading)
      const text = x.pages.map((p) => p.text).join('\n\n').trim()
      if (text) onText(text); else toast('No se encontró texto en la imagen')
    } catch (e) { toast((e as Error).message) }
    setReading('')
  }
  const cls = size === 'md' ? 'btn ghost' : 'icon-btn'
  return (
    <span className="capture-tools">
      {d.supported && (
        <button type="button" className={`${cls} mic${d.listening ? ' on' : ''}`} onClick={d.listening ? d.stop : d.start}
          aria-label={d.listening ? 'Detener dictado' : 'Dictar'} title={d.listening ? 'Detener dictado' : 'Dictar con tu voz'}>
          <Icon name="mic" />{size === 'md' && (d.listening ? 'Escuchando' : 'Dictar')}
        </button>
      )}
      {photo && (
        <label className={`${cls}${reading ? ' busy' : ''}`} title="Foto o PDF: se transcribe el texto" aria-label="Foto o PDF">
          <Icon name="camera" />{size === 'md' && (reading ? 'Leyendo' : 'Foto o PDF')}
          <input type="file" accept="image/*,application/pdf" hidden disabled={!!reading} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) readFile(f) }} />
        </label>
      )}
      {d.listening && d.interim && <span className="capture-interim">{d.interim}</span>}
      {reading && size === 'sm' && <span className="capture-interim">{reading}</span>}
    </span>
  )
}
