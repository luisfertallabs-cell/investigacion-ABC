// Extracción de texto en el navegador: PDF (pdf.js), Word (mammoth) y texto plano.
// El archivo nunca se sube: solo su texto, en fragmentos buscables.

export interface ExtractedPage { page: number | null; text: string }
export interface Extracted { pages: ExtractedPage[]; chars: number; pageCount: number | null; kind: 'pdf' | 'docx' | 'texto' }

export async function extractFile(file: File, onProgress?: (done: number, total: number) => void): Promise<Extracted> {
  const name = file.name.toLowerCase()
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return extractPdf(file, onProgress)
  if (name.endsWith('.docx')) {
    const mammoth = await import('mammoth')
    const { value } = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })
    return { pages: [{ page: null, text: value }], chars: value.length, pageCount: null, kind: 'docx' }
  }
  const text = await file.text()
  return { pages: [{ page: null, text }], chars: text.length, pageCount: null, kind: 'texto' }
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
    text = text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()
    chars += text.length
    pages.push({ page: i, text })
    page.cleanup()
    if (onProgress && (i % 5 === 0 || i === doc.numPages)) onProgress(i, doc.numPages)
  }
  const pageCount = doc.numPages
  await task.destroy()
  return { pages, chars, pageCount, kind: 'pdf' }
}

/** Parte el texto en fragmentos de unos 1500 caracteres, sin cruzar páginas. */
export function chunk(pages: ExtractedPage[], size = 1500) {
  const out: { page: number | null; content: string }[] = []
  for (const p of pages) {
    const paras = p.text.split(/\n\s*\n|(?<=\.)\s+(?=[A-ZÁÉÍÓÚÑ])/)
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
  return out.filter((c) => c.content.length > 20).map((c) => ({ ...c, content: c.content.slice(0, 7900) }))
}

/** ¿Parece escaneado (casi sin texto)? */
export const looksScanned = (x: Extracted) => x.kind === 'pdf' && (x.pageCount ?? 0) > 0 && x.chars / (x.pageCount ?? 1) < 60
