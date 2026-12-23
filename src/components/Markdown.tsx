import { Fragment, lazy, Suspense, type ReactNode } from 'react'

const Diagram = lazy(() => import('./study/Diagram').then((m) => ({ default: m.Diagram })))

// Markdown mínimo y seguro (sin HTML): encabezados, párrafos, listas, tablas,
// código, negritas, cursivas, código en línea y enlaces http(s).

function inline(text: string, key = 0): ReactNode[] {
  const out: ReactNode[] = []
  const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\((https?:\/\/[^)\s]+)\)|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g
  let last = 0, m: RegExpExecArray | null, i = 0
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index))
    const t = m[0], k = `${key}-${i++}`
    if (t.startsWith('**')) out.push(<strong key={k}>{inline(t.slice(2, -2), i)}</strong>)
    else if (t.startsWith('`')) out.push(<code key={k}>{t.slice(1, -1)}</code>)
    else if (t.startsWith('[')) out.push(<a key={k} href={m[2]} target="_blank" rel="noreferrer noopener">{t.slice(1, t.indexOf(']'))}</a>)
    else out.push(<em key={k}>{inline(t.slice(1, -1), i)}</em>)
    last = m.index + t.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

const cells = (row: string) => row.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())

export function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, '').split('\n')
  const blocks: ReactNode[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) { i++; continue }

    if (line.startsWith('```')) {
      const lang = line.slice(3).trim().toLowerCase()
      const body: string[] = []
      i++
      while (i < lines.length && !lines[i].startsWith('```')) body.push(lines[i++])
      i++
      if (lang === 'mermaid') blocks.push(<Suspense key={i} fallback={null}><Diagram code={body.join('\n')} /></Suspense>)
      else blocks.push(<pre key={i}><code>{body.join('\n')}</code></pre>)
      continue
    }

    const h = /^(#{1,4})\s+(.*)$/.exec(line)
    if (h) { blocks.push(<h4 key={i}>{inline(h[2])}</h4>); i++; continue }

    if (line.trim().startsWith('|') && /^\s*\|?\s*:?-{3,}/.test(lines[i + 1] ?? '')) {
      const head = cells(line)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(cells(lines[i++]))
      blocks.push(
        <div className="md-table" key={i}><table>
          <thead><tr>{head.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead>
          <tbody>{rows.map((r, ri) => <tr key={ri}>{r.map((c, j) => <td key={j}>{inline(c)}</td>)}</tr>)}</tbody>
        </table></div>,
      )
      continue
    }

    if (/^\s*(\d+[.)]|[-*+])\s+/.test(line)) {
      const ordered = /^\s*\d/.test(line)
      const items: string[] = []
      while (i < lines.length && /^\s*(\d+[.)]|[-*+])\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*(\d+[.)]|[-*+])\s+/, ''))
        i++
        while (i < lines.length && lines[i].trim() && /^\s{2,}\S/.test(lines[i]) && !/^\s*(\d+[.)]|[-*+])\s+/.test(lines[i])) items[items.length - 1] += ' ' + lines[i++].trim()
      }
      const Tag = ordered ? 'ol' : 'ul'
      blocks.push(<Tag key={i}>{items.map((it, j) => <li key={j}>{inline(it)}</li>)}</Tag>)
      continue
    }

    const para: string[] = []
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|\s*(\d+[.)]|[-*+])\s+|\s*\|)/.test(lines[i])) para.push(lines[i++])
    if (!para.length) para.push(lines[i++])
    blocks.push(<p key={i}>{para.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{inline(l)}</Fragment>)}</p>)
  }
  return <div className="md">{blocks}</div>
}
