import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'

export interface PdfHandle { goTo: (page: number) => void }

/** Visor de PDF con pdf.js: dibuja cada página al acercarse y avisa qué página se está leyendo. */
const PdfViewer = forwardRef<PdfHandle, { url: string; onPage: (page: number, total: number) => void }>(function PdfViewer({ url, onPage }, ref) {
  const box = useRef<HTMLDivElement>(null)
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [ratio, setRatio] = useState(1.3)
  const [error, setError] = useState('')
  const drawn = useRef(new Set<number>())
  const onPageRef = useRef(onPage)
  onPageRef.current = onPage

  useImperativeHandle(ref, () => ({
    goTo: (n) => box.current?.querySelector(`[data-page="${n}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
  }))

  useEffect(() => {
    let alive = true
    let task: { promise: Promise<PDFDocumentProxy>; destroy: () => Promise<void> } | null = null
    ;(async () => {
      try {
        const pdfjs = await import('pdfjs-dist')
        pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
        task = pdfjs.getDocument({ url })
        const d = await task.promise
        const p1 = await d.getPage(1)
        const v = p1.getViewport({ scale: 1 })
        if (!alive) return
        setRatio(v.height / v.width)
        setDoc(d)
      } catch {
        if (alive) setError('No se pudo abrir el PDF')
      }
    })()
    return () => { alive = false; drawn.current.clear(); task?.destroy() }
  }, [url])

  useEffect(() => {
    if (!doc || !box.current) return
    const root = box.current
    const draw = async (n: number, el: HTMLElement) => {
      if (drawn.current.has(n)) return
      drawn.current.add(n)
      const page = await doc.getPage(n)
      const width = el.clientWidth
      const base = page.getViewport({ scale: 1 })
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      const vp = page.getViewport({ scale: (width / base.width) * dpr })
      const canvas = document.createElement('canvas')
      canvas.width = vp.width
      canvas.height = vp.height
      canvas.style.width = '100%'
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      await page.render({ canvasContext: ctx, viewport: vp, canvas } as Parameters<typeof page.render>[0]).promise
      el.replaceChildren(canvas)
    }
    const near = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) draw(Number((e.target as HTMLElement).dataset.page), e.target as HTMLElement)
    }, { root, rootMargin: '600px 0px' })
    const seen = new IntersectionObserver((entries) => {
      const vis = entries.filter((e) => e.isIntersecting).map((e) => Number((e.target as HTMLElement).dataset.page))
      if (vis.length) onPageRef.current(Math.max(...vis), doc.numPages)
    }, { root, threshold: 0.55 })
    root.querySelectorAll<HTMLElement>('[data-page]').forEach((el) => { near.observe(el); seen.observe(el) })
    return () => { near.disconnect(); seen.disconnect() }
  }, [doc])

  if (error) return <div className="pdf-box pdf-empty">{error}</div>
  return (
    <div className="pdf-box" ref={box}>
      {!doc && <div className="pdf-empty">Abriendo el PDF</div>}
      {doc && Array.from({ length: doc.numPages }, (_, i) => (
        <div key={i} className="pdf-page" data-page={i + 1} style={{ aspectRatio: `1 / ${ratio}` }} />
      ))}
    </div>
  )
})

export default PdfViewer
