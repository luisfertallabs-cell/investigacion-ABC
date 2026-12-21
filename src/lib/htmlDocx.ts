// Convierte el HTML sencillo de las plantillas (títulos, párrafos, listas y tablas) a Word (.docx) y lo descarga.

export async function downloadHtmlAsDocx(html: string, title: string) {
  const d = await import('docx')
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, BorderStyle } = d
  const body = new DOMParser().parseFromString(html, 'text/html').body

  const runs = (el: Node, italic = false, bold = false): InstanceType<typeof TextRun>[] => {
    const out: InstanceType<typeof TextRun>[] = []
    el.childNodes.forEach((n) => {
      if (n.nodeType === Node.TEXT_NODE) {
        const text = (n.textContent ?? '').replace(/\s+/g, ' ')
        if (text) out.push(new TextRun({ text, italics: italic, bold, color: italic ? '6B7A90' : undefined }))
      } else if (n instanceof HTMLElement) {
        if (n.tagName === 'BR') out.push(new TextRun({ text: '', break: 1 }))
        else out.push(...runs(n, italic || n.tagName === 'I' || n.tagName === 'EM', bold || n.tagName === 'B' || n.tagName === 'STRONG' || n.tagName === 'TH'))
      }
    })
    return out
  }

  const border = { style: BorderStyle.SINGLE, size: 4, color: 'C9D3DF' }
  const children: (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] = []
  const HEAD = { H1: HeadingLevel.HEADING_1, H2: HeadingLevel.HEADING_2, H3: HeadingLevel.HEADING_3 } as const

  body.childNodes.forEach((n) => {
    if (!(n instanceof HTMLElement)) return
    const tag = n.tagName
    if (tag in HEAD) {
      children.push(new Paragraph({ heading: HEAD[tag as keyof typeof HEAD], children: runs(n), spacing: { before: 240, after: 120 } }))
    } else if (tag === 'OL' || tag === 'UL') {
      n.querySelectorAll(':scope > li').forEach((li, i) => children.push(new Paragraph({ children: [new TextRun(tag === 'OL' ? `${i + 1}. ` : ''), ...runs(li)], indent: { left: 567, hanging: 283 }, spacing: { after: 60 } })))
    } else if (tag === 'TABLE') {
      const rows = [...n.querySelectorAll('tr')].map((tr) => new TableRow({
        children: [...tr.querySelectorAll('th, td')].map((c) => new TableCell({
          children: [new Paragraph({ children: runs(c) })],
          borders: { top: border, bottom: border, left: border, right: border },
          margins: { top: 80, bottom: 80, left: 100, right: 100 },
        })),
      }))
      if (rows.length) children.push(new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } }))
      children.push(new Paragraph({ children: [] }))
    } else {
      children.push(new Paragraph({ children: runs(n), spacing: { after: 120 } }))
    }
  })

  const file = new Document({
    creator: 'SARA',
    title,
    styles: { default: { document: { run: { font: 'Arial', size: 22 } } } },
    sections: [{ properties: { page: { margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } }, children }],
  })
  const blob = await Packer.toBlob(file)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'plantilla'}.docx`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}
