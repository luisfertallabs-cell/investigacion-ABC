// Citas en el texto y bibliografía que se numeran solas: el número de cada cita sale del
// orden de aparición en el documento (estilos numerados) o de autor y año. Al borrar
// texto con citas, la numeración y la bibliografía se ajustan en ese momento.

import { Node, mergeAttributes, Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { Node as PMNode } from '@tiptap/pm/model'
import type { EditorView } from '@tiptap/pm/view'
import { STYLES, formatRef, inText, orderFor, stripHtml, type Ref, type StyleKey } from '../../lib/refs'

export interface CiteStore { refs: Map<string, Ref>; style: StyleKey }
export const citeStore: CiteStore = { refs: new Map(), style: 'vancouver' }

export const isNumbered = (style: StyleKey) => !!STYLES.find((s) => s.value === style)?.numbered

export interface Resolved {
  order: string[] // ids citados en orden de bibliografía
  number: Map<string, number>
  labels: Map<PMNode, string>
}

const idsOf = (n: PMNode) => String(n.attrs.ids ?? '').split(',').filter(Boolean)

/** Calcula etiquetas de citas y orden de la bibliografía para el documento actual. */
export function resolve(doc: PMNode, store: CiteStore = citeStore): Resolved {
  const seen: string[] = []
  const cites: PMNode[] = []
  doc.descendants((n) => {
    if (n.type.name === 'citation') {
      cites.push(n)
      for (const id of idsOf(n)) if (!seen.includes(id)) seen.push(id)
    }
  })
  const known = seen.filter((id) => store.refs.has(id))
  const numbered = isNumbered(store.style)
  const order = numbered ? known : orderFor(known.map((id) => store.refs.get(id)!), store.style).map((r) => r.id)
  const number = new Map(order.map((id, i) => [id, i + 1]))
  const labels = new Map<PMNode, string>()
  for (const c of cites) labels.set(c, label(idsOf(c), number, store))
  return { order, number, labels }
}

export function label(ids: string[], number: Map<string, number>, store: CiteStore = citeStore) {
  const { style } = store
  const refs = ids.map((id) => store.refs.get(id))
  if (!refs.length || refs.some((r) => !r)) return '[cita sin referencia]'
  if (isNumbered(style)) {
    const ns = ids.map((id) => number.get(id) ?? 0).sort((a, b) => a - b)
    if (style === 'ieee') return ns.map((n) => `[${n}]`).join(', ')
    if (style === 'ama') return ns.join(',')
    return `(${ns.join(',')})`
  }
  return `(${refs.map((r, i) => inText(r!, i + 1, style).replace(/^\(|\)$/g, '')).join('; ')})`
}

/** Bibliografía en HTML (con cursivas) para mostrar y exportar. */
export function bibliographyItems(order: string[], store: CiteStore = citeStore) {
  return order.map((id) => formatRef(store.refs.get(id)!, store.style))
}

export const Citation = Node.create({
  name: 'citation',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { ids: { default: '', parseHTML: (el) => el.getAttribute('data-ids') ?? '', renderHTML: (a) => ({ 'data-ids': a.ids }) } }
  },
  parseHTML() { return [{ tag: 'span[data-cite]' }] },
  renderHTML({ HTMLAttributes }) { return ['span', mergeAttributes(HTMLAttributes, { 'data-cite': '' })] },
  addNodeView() {
    return () => {
      const dom = document.createElement('span')
      dom.className = 'cite-node'
      dom.contentEditable = 'false'
      return { dom, ignoreMutation: () => true }
    }
  },
})

export const Bibliography = Node.create({
  name: 'bibliography',
  group: 'block',
  atom: true,
  selectable: true,
  parseHTML() { return [{ tag: 'div[data-bibliography]' }] },
  renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes(HTMLAttributes, { 'data-bibliography': '' })] },
  addNodeView() {
    return () => {
      const dom = document.createElement('div')
      dom.className = 'biblio-node'
      dom.contentEditable = 'false'
      return { dom, ignoreMutation: () => true }
    }
  },
})

export const citeKey = new PluginKey('citas')

function paint(view: EditorView) {
  const { labels, order } = resolve(view.state.doc)
  view.state.doc.descendants((n, pos) => {
    if (n.type.name === 'citation') {
      const dom = view.nodeDOM(pos) as HTMLElement | null
      const text = labels.get(n) ?? ''
      if (dom && dom.textContent !== text) {
        dom.textContent = text
        dom.classList.toggle('sup', citeStore.style === 'ama')
        dom.classList.toggle('missing', text.startsWith('[cita'))
      }
    } else if (n.type.name === 'bibliography') {
      const dom = view.nodeDOM(pos) as HTMLElement | null
      if (!dom) return
      const items = bibliographyItems(order)
      const html = !items.length
        ? '<p class="muted">La bibliografía aparece aquí al citar referencias.</p>'
        : isNumbered(citeStore.style)
          ? `<ol>${items.map((h) => `<li>${h}</li>`).join('')}</ol>`
          : items.map((h) => `<p class="hang">${h}</p>`).join('')
      if (dom.innerHTML !== html) dom.innerHTML = html
    }
  })
}

/** Repinta citas y bibliografía después de cada cambio (también remoto). */
export const CitationPainter = Extension.create({
  name: 'citationPainter',
  addProseMirrorPlugins() {
    return [new Plugin({ key: citeKey, view: (view) => { paint(view); return { update: (v) => paint(v) } } })]
  },
})

/** Texto plano del documento con las citas resueltas (para la IA y el conteo de palabras). */
export function plainText(doc: PMNode) {
  const { labels } = resolve(doc)
  let out = ''
  doc.descendants((n) => {
    if (n.isText) out += n.text
    else if (n.type.name === 'citation') out += labels.get(n) ?? ''
    else if (n.type.name === 'hardBreak') out += '\n'
    else if (n.isBlock && out && !out.endsWith('\n')) out += '\n'
    return true
  })
  return out.trim()
}

export const refPlain = (r: Ref, style: StyleKey) => stripHtml(formatRef(r, style))
