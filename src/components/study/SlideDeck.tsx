import { useEffect, useRef, useState } from 'react'
import type { Slide } from '../../lib/types'
import { Icon } from '../Icon'

/** Visor de diapositivas con teclado, pantalla completa y notas del presentador. */
export default function SlideDeck({ title, slides, sources }: { title: string; slides: Slide[]; sources: { title: string; url: string }[] }) {
  const [i, setI] = useState(0)
  const [notes, setNotes] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const all: (Slide | null)[] = [...slides, ...(sources.length ? [null] : [])]
  const n = all.length
  const cur = all[i]

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!box.current?.contains(document.activeElement) && document.fullscreenElement !== box.current) return
      if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); setI((x) => Math.min(n - 1, x + 1)) }
      if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [n])

  const full = () => {
    if (document.fullscreenElement) document.exitFullscreen()
    else box.current?.requestFullscreen?.()
  }

  return (
    <div className="deck-wrap">
      <div className="deck" ref={box} tabIndex={0} onClick={(e) => { if ((e.target as HTMLElement).closest('button, a')) return; setI((x) => Math.min(n - 1, x + 1)) }}>
        <div className="deck-slide" key={i}>
          {i === 0 && <div className="deck-kicker">{title}</div>}
          {cur ? (
            <>
              <h2>{cur.title}</h2>
              <ul>{cur.bullets.map((b, k) => <li key={k}>{b}</li>)}</ul>
            </>
          ) : (
            <>
              <h2>Referencias</h2>
              <ol className="deck-refs">{sources.map((s, k) => <li key={k}><a href={s.url} target="_blank" rel="noreferrer">{s.title || s.url}</a></li>)}</ol>
            </>
          )}
        </div>
        <div className="deck-foot">
          <span>{i + 1} de {n}</span>
          <span className="row" style={{ gap: 4 }}>
            <button className="icon-btn sm" aria-label="Anterior" disabled={i === 0} onClick={() => setI(i - 1)}><Icon name="back" /></button>
            <button className="icon-btn sm" aria-label="Siguiente" disabled={i === n - 1} onClick={() => setI(i + 1)}><Icon name="arrow" /></button>
            <button className="icon-btn sm" aria-label="Pantalla completa" onClick={full}><Icon name="expand" /></button>
          </span>
        </div>
      </div>
      <div className="row wrap" style={{ marginTop: 10 }}>
        <button className="btn quiet sm" onClick={() => setNotes(!notes)}>{notes ? 'Ocultar notas' : 'Notas del presentador'}</button>
        <div className="deck-thumbs">
          {all.map((_, k) => <button key={k} className={k === i ? 'on' : ''} onClick={() => setI(k)} aria-label={`Diapositiva ${k + 1}`}>{k + 1}</button>)}
        </div>
      </div>
      {notes && cur?.notes && <p className="note small" style={{ marginTop: 10 }}>{cur.notes}</p>}
    </div>
  )
}

/** Esquema en texto para pegar en Google Slides o PowerPoint. */
export function outline(title: string, slides: Slide[], sources: { title: string; url: string }[]) {
  return [title, '', ...slides.flatMap((s, k) => [`${k + 1}. ${s.title}`, ...s.bullets.map((b) => `    ${b}`), s.notes ? `    Notas: ${s.notes}` : '', '']),
    ...(sources.length ? ['Referencias', ...sources.map((s, k) => `${k + 1}. ${s.title} ${s.url}`)] : [])].filter((l, k, a) => l || a[k - 1]).join('\n')
}
