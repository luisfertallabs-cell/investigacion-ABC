// Extracción de texto en el navegador: PDF (pdf.js), Word (mammoth), PowerPoint
// (jszip), HTML y texto plano. Las imágenes y los PDF escaneados se transcriben con
// la acción ocr (ver readDocument en study.ts). El archivo nunca se guarda: solo su
// texto, en fragmentos buscables.

export interface ExtractedPage { page: number | null; text: string }
export interface Extracted { pages: ExtractedPage[]; chars: number; pageCount: number | null; kind: 'pdf' | 'docx' | 'pptx' | 'imagen' | 'texto' }

/** Formatos que la plataforma sabe leer (para el atributo accept de los campos de archivo). */
export const ACCEPT = '.pdf,.docx,.pptx,.txt,.md,.csv,.html,.htm,.jpg,.jpeg,.png,.webp,image/*'
export const ACCEPT_LABEL = 'PDF (también escaneado), Word, PowerPoint, texto, HTML o fotos'

/**
 * Limpia el texto extraído: los PDF suelen traer caracteres nulos, de control o sustitutos
 * sueltos que Postgres rechaza ("unsupported Unicode escape sequence") y que rompían la
 * subida de fuentes y la creación de tarjetas.
 */
export function cleanText(t: string) {
  return t
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF]/g, ' ')
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
    .replace(/\u00AD/g, '')
    .replace(/(\w)-\n(\w)/g, '$1$2')
}

export const isImage = (file: File) => /^image\//.test(file.type) || /\.(jpe?g|png|webp|gif|heic)$/i.test(file.name)

export async function extractFile(file: File, onProgress?: (done: number, total: number) => void): Promise<Extracted> {
  const name = file.name.toLowerCase()
  if (/\.(doc|ppt|xls|xlsx|pages|key|odt)$/.test(name)) {
    throw new Error('Ese formato no se puede leer directamente. Guárdalo como PDF, Word (.docx) o PowerPoint (.pptx) y vuelve a subirlo.')
  }
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return extractPdf(file, onProgress)
  if (name.endsWith('.pptx')) return extractPptx(file)
  if (name.endsWith('.docx')) {
    const mammoth = await import('mammoth')
    const { value } = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })
    return { pages: [{ page: null, text: value }], chars: value.length, pageCount: null, kind: 'docx' }
  }
  let text = await file.text()
  if (/\.html?$/.test(name) || file.type === 'text/html') {
    const doc = new DOMParser().parseFromString(text, 'text/html')
    doc.querySelectorAll('script,style,noscript,template').forEach((n) => n.remove())
    doc.querySelectorAll('br,p,div,li,tr,h1,h2,h3,h4,h5,h6,section,article').forEach((n) => n.after('\n'))
    text = (doc.body.textContent ?? '').replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*/g, '\n\n').trim()
  }
  return { pages: [{ page: null, text }], chars: text.length, pageCount: null, kind: 'texto' }
}

/** PowerPoint: una "página" por diapositiva, con el texto de sus cuadros y sus notas. */
async function extractPptx(file: File): Promise<Extracted> {
  const JSZip = (await import('jszip')).default
  const zip = await JSZip.loadAsync(await file.arrayBuffer())
  const num = (p: string) => Number(p.match(/(\d+)\.xml$/)?.[1] ?? 0)
  const slides = Object.keys(zip.files).filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p)).sort((a, b) => num(a) - num(b))
  const textOf = (xml: string) => {
    const doc = new DOMParser().parseFromString(xml, 'application/xml')
    return Array.from(doc.getElementsByTagNameNS('*', 'p'))
      .map((p) => Array.from(p.getElementsByTagNameNS('*', 't')).map((t) => t.textContent ?? '').join(''))
      .filter((l) => l.trim()).join('\n')
  }
  const pages: ExtractedPage[] = []
  let chars = 0
  for (const path of slides) {
    const n = num(path)
    let text = textOf(await zip.file(path)!.async('string'))
    const notes = zip.file(`ppt/notesSlides/notesSlide${n}.xml`)
    if (notes) {
      const t = textOf(await notes.async('string')).replace(/^\d+$/gm, '').trim()
      if (t) text += `\nNotas: ${t}`
    }
    chars += text.length
    pages.push({ page: n, text })
  }
  return { pages, chars, pageCount: slides.length, kind: 'pptx' }
}

async function extractPdf(file: File, onProgress?: (done: number, total: number) => void): Promise<Extracted> {
  const pdfjs = await import('pdfjs-dist')
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  const doc = await task.promise
  const pages: ExtractedPage[] = []
  let chars = 0
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i)
    const content = await page.getTextContent()
    let text = ''
    for (const item of content.items as { str?: string; hasEOL?: boolean }[]) {
      if (typeof item.str !== 'string') continue
      text += item.str + (item.hasEOL ? '\n' : ' ')
    }
    text = cleanText(text).replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
    chars += text.length
    pages.push({ page: i, text })
    page.cleanup()
    if (onProgress && (i % 5 === 0 || i === doc.numPages)) onProgress(i, doc.numPages)
  }
  const pageCount = doc.numPages
  await task.destroy()
  return { pages, chars, pageCount, kind: 'pdf' }
}

/**
 * Convierte las páginas de un PDF en imágenes JPEG (1568 px por lado) para transcribirlas
 * por lotes. Llama a onBatch con cada lote de hasta `size` páginas.
 */
export async function pdfPagesAsImages(
  file: File,
  size: number,
  onBatch: (images: { media_type: string; data: string }[], first: number, last: number, total: number) => Promise<void>,
) {
  const pdfjs = await import('pdfjs-dist')
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  const doc = await task.promise
  try {
    let batch: { media_type: string; data: string }[] = []
    let first = 1
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const base = page.getViewport({ scale: 1 })
      const viewport = page.getViewport({ scale: 1568 / Math.max(base.width, base.height) })
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(viewport.width)
      canvas.height = Math.round(viewport.height)
      await page.render({ canvas, viewport }).promise
      batch.push({ media_type: 'image/jpeg', data: canvas.toDataURL('image/jpeg', 0.8).split(',')[1] })
      page.cleanup()
      if (batch.length === size || i === doc.numPages) {
        await onBatch(batch, first, i, doc.numPages)
        batch = []
        first = i + 1
      }
    }
  } finally {
    await task.destroy()
  }
}

/** Parte el texto en fragmentos de unos 1500 caracteres, sin cruzar páginas. */
export function chunk(pages: ExtractedPage[], size = 1500) {
  const out: { page: number | null; content: string }[] = []
  for (const p of pages) {
    const paras = cleanText(p.text).split(/\n\s*\n|(?<=\.)\s+(?=[A-ZÁÉÍÓÚÑ])/)
    let buf = ''
    for (const para of paras) {
      if ((buf + ' ' + para).length > size && buf) {
        out.push({ page: p.page, content: buf.trim() })
        buf = ''
      }
      if (para.length > size) {
        for (let i = 0; i < para.length; i += size) out.push({ page: p.page, content: para.slice(i, i + size).trim() })
      } else buf += (buf ? ' ' : '') + para
    }
    if (buf.trim()) out.push({ page: p.page, content: buf.trim() })
  }
  return out.map((c) => ({ ...c, content: cleanText(c.content.slice(0, 7900)) })).filter((c) => c.content.length > 20)
}

/** ¿Parece escaneado (casi sin texto)? */
export const looksScanned = (x: Extracted) => x.kind === 'pdf' && (x.pageCount ?? 0) > 0 && x.chars / (x.pageCount ?? 1) < 60
