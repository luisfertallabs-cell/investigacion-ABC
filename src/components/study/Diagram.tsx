import { useEffect, useState } from 'react'
import { cleanDiagram } from '../../lib/diagram'

export { cleanDiagram }

// Diagramas de estudio (algoritmos, clasificaciones, fisiopatología) que la IA escribe en
// sintaxis Mermaid. Mermaid se carga solo la primera vez que hay un diagrama. Se aceptan
// únicamente diagramas de flujo sin estilos, enlaces, HTML ni directivas.

const css = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback

let seq = 0
let current = ''
async function renderSvg(code: string) {
  const { default: mermaid } = await import('mermaid')
  const theme = document.documentElement.dataset.theme ?? 'light'
  if (current !== theme) {
    current = theme
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: 'base',
      fontFamily: 'Inter, system-ui, sans-serif',
      flowchart: { nodeSpacing: 28, rankSpacing: 34, diagramPadding: 6, padding: 10, useMaxWidth: true, wrappingWidth: 180 },
      themeVariables: {
        fontFamily: 'Inter, system-ui, sans-serif',
        fontSize: '14px',
        background: css('--surface', '#fffdf9'),
        primaryColor: css('--brand-soft', '#e3e8f1'),
        primaryBorderColor: css('--brand', '#1f3a66'),
        primaryTextColor: css('--ink', '#1b2a4a'),
        secondaryColor: css('--accent-soft', '#f6e3d9'),
        tertiaryColor: css('--surface-2', '#f8f5ee'),
        lineColor: css('--ink-2', '#3b4763'),
        textColor: css('--ink', '#1b2a4a'),
        edgeLabelBackground: css('--surface', '#fffdf9'),
      },
    } as Parameters<typeof mermaid.initialize>[0])
  }
  const { svg } = await mermaid.render(`sara-diagrama-${++seq}`, code)
  return svg
}

function useTheme() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme ?? 'light')
  useEffect(() => {
    const obs = new MutationObserver(() => setTheme(document.documentElement.dataset.theme ?? 'light'))
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => obs.disconnect()
  }, [])
  return theme
}

/** Dibuja un diagrama; si no se puede dibujar, no muestra nada. */
export function Diagram({ code, title }: { code: string | null | undefined; title?: string }) {
  const safe = cleanDiagram(code)
  const theme = useTheme()
  const [svg, setSvg] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!safe) return
    let alive = true
    setFailed(false)
    renderSvg(safe).then((s) => { if (alive) setSvg(s) }).catch(() => { if (alive) setFailed(true) })
    return () => { alive = false }
  }, [safe, theme])
  if (!safe || failed) return null
  return (
    <figure className="diagram">
      {svg ? <div className="diagram-svg" role="img" aria-label={title ?? 'Diagrama'} dangerouslySetInnerHTML={{ __html: svg }} /> : <div className="diagram-wait tiny muted">Dibujando el diagrama</div>}
    </figure>
  )
}
