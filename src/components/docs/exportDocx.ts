// Exporta el documento a Word (.docx) con títulos, formato, listas, tablas, citas y bibliografía.

import type { Node as PMNode, Mark } from '@tiptap/pm/model'
import { bibliographyItems, isNumbered, resolve, citeStore } from './citations'

export async function exportDocx(doc: PMNode, title: string) {
  const d = await import('docx')
  const { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, Table, TableRow, TableCell, WidthType, BorderStyle } = d
  const { labels, order } = resolve(doc)

  const ALIGN: Record<string, (typeof AlignmentType)[keyof typeof AlignmentType]> = {
    left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED,
  }
  const has = (marks: readonly Mark[], name: string) => marks.some((m) => m.type.name === name)

  const runs = (block: PMNode) => {
    const out: InstanceType<typeof TextRun>[] = []
    block.forEach((n) => {
      if (n.isText) {
        const m = n.marks
        out.push(new TextRun({
          text: n.text ?? '', bold: has(m, 'bold'), italics: has(m, 'italic'), strike: has(m, 'strike'),
          underline: has(m, 'underline') || has(m, 'link') ? {} : undefined,
          superScript: has(m, 'superscript'), subScript: has(m, 'subscript'),
        }))
      } else if (n.type.name === 'citation') {
        out.push(new TextRun({ text: labels.get(n) ?? '', superScript: citeStore.style === 'ama' }))
      } else if (n.type.name === 'hardBreak') {
        out.push(new TextRun({ text: '', break: 1 }))
      }
    })
    return out
  }

  // Convierte <i> de las referencias formateadas en cursivas.
  const htmlRuns = (html: string) => html.split(/(<i>.*?<\/i>)/g).filter(Boolean).map((part) => {
    const it = part.startsWith('<i>')
    const text = part.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    return new TextRun({ text, italics: it })
  })

  const children: (InstanceType<typeof Paragraph> | InstanceType<typeof Table>)[] = []
  const para = (n: PMNode, extra: Record<string, unknown> = {}) =>
    new Paragraph({ children: runs(n), alignment: ALIGN[n.attrs.textAlign as string] ?? undefined, spacing: { after: 120, line: 300 }, ...extra })

  const walk = (n: PMNode, list?: { ordered: boolean; level: number; ref: string }) => {
    switch (n.type.name) {
      case 'heading': {
        const lv = n.attrs.level as number
        children.push(para(n, { heading: lv === 1 ? HeadingLevel.HEADING_1 : lv === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3 }))
        return
      }
      case 'paragraph':
        children.push(list
          ? para(n, list.ordered ? { numbering: { reference: list.ref, level: list.level } } : { bullet: { level: list.level } })
          : para(n))
        return
      case 'bulletList':
      case 'orderedList': {
        const ordered = n.type.name === 'orderedList'
        const ref = ordered ? `num-${children.length}` : 'bullet'
        if (ordered) numberingRefs.push(ref)
        n.forEach((item) => item.forEach((c) => walk(c, { ordered, level: (list ? list.level + 1 : 0), ref: ordered ? ref : list?.ref ?? ref })))
        return
      }
      case 'blockquote':
        n.forEach((c) => {
          if (c.type.name === 'paragraph') children.push(para(c, { indent: { left: 567 } }))
          else walk(c, list)
        })
        return
      case 'horizontalRule':
        children.push(new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '999999', space: 1 } } }))
        return
      case 'table': {
        const rows: InstanceType<typeof TableRow>[] = []
        n.forEach((row) => {
          const cells: InstanceType<typeof TableCell>[] = []
          row.forEach((cell) => {
            const ps: InstanceType<typeof Paragraph>[] = []
            cell.forEach((c) => ps.push(new Paragraph({ children: runs(c) })))
            cells.push(new TableCell({ children: ps.length ? ps : [new Paragraph('')], columnSpan: (cell.attrs.colspan as number) || 1 }))
          })
          rows.push(new TableRow({ children: cells }))
        })
        children.push(new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } }))
        children.push(new Paragraph(''))
        return
      }
      case 'bibliography': {
        const items = bibliographyItems(order)
        const numbered = isNumbered(citeStore.style)
        items.forEach((h, i) => children.push(new Paragraph({
          children: [...(numbered ? [new TextRun(`${i + 1}. `)] : []), ...htmlRuns(h)],
          spacing: { after: 100 }, indent: numbered ? { left: 425, hanging: 425 } : { left: 567, hanging: 567 },
        })))
        return
      }
      default:
        if (n.isBlock && n.childCount) n.forEach((c) => walk(c, list))
    }
  }

  const numberingRefs: string[] = []
  doc.forEach((n) => walk(n))

  const file = new Document({
    creator: 'Investigación ABC',
    title,
    styles: {
      default: { document: { run: { font: 'Times New Roman', size: 24 } } },
    },
    numbering: {
      config: numberingRefs.map((reference) => ({
        reference,
        levels: [0, 1, 2].map((level) => ({ level, format: d.LevelFormat.DECIMAL, text: `%${level + 1}.`, alignment: AlignmentType.START, style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } } })),
      })),
    },
    sections: [{ properties: { page: { margin: { top: 1440, bottom: 1440, left: 1440, right: 1440 } } }, children }],
  })
  const blob = await Packer.toBlob(file)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'documento'}.docx`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}
