// Gestor de referencias: formato en estilos comunes, importación (DOI, PMID, PubMed, RIS, BibTeX) y exportación.

export type RefKind = 'articulo' | 'libro' | 'capitulo' | 'guia' | 'web' | 'tesis' | 'otro'
export interface Person { family: string; given: string }

export interface Ref {
  id: string
  user_id: string
  project_id: string | null
  topic_id: string | null
  kind: RefKind
  title: string
  authors: Person[]
  editors: Person[]
  container: string | null
  container_abbr: string | null
  year: number | null
  volume: string | null
  issue: string | null
  pages: string | null
  doi: string | null
  pmid: string | null
  url: string | null
  publisher: string | null
  place: string | null
  edition: string | null
  accessed: string | null
  abstract: string | null
  notes: string
  tags: string[]
  position: number
  created_at: string
}

export type RefInput = Partial<Omit<Ref, 'id' | 'user_id' | 'created_at'>> & { title: string }

export const KINDS: { value: RefKind; label: string }[] = [
  { value: 'articulo', label: 'Artículo' }, { value: 'guia', label: 'Guía' }, { value: 'libro', label: 'Libro' },
  { value: 'capitulo', label: 'Capítulo' }, { value: 'web', label: 'Sitio web' }, { value: 'tesis', label: 'Tesis' }, { value: 'otro', label: 'Otro' },
]

export const STYLES = [
  { value: 'vancouver', label: 'Vancouver (ICMJE, NLM)', numbered: true },
  { value: 'ama', label: 'AMA 11', numbered: true },
  { value: 'apa', label: 'APA 7', numbered: false },
  { value: 'harvard', label: 'Harvard', numbered: false },
  { value: 'chicago', label: 'Chicago autor y fecha', numbered: false },
  { value: 'ieee', label: 'IEEE', numbered: true },
] as const
export type StyleKey = (typeof STYLES)[number]['value']

// Revistas frecuentes y su estilo (el resto se resuelve con "Estilo de una revista").
export const JOURNALS: { name: string; style: StyleKey }[] = [
  { name: 'Cirugía y Cirujanos', style: 'vancouver' },
  { name: 'Revista de Gastroenterología de México', style: 'vancouver' },
  { name: 'Annals of Surgery', style: 'ama' },
  { name: 'JAMA Surgery', style: 'ama' },
  { name: 'British Journal of Surgery', style: 'vancouver' },
  { name: 'Surgical Endoscopy', style: 'vancouver' },
  { name: 'Diseases of the Colon & Rectum', style: 'ama' },
  { name: 'World Journal of Emergency Surgery', style: 'vancouver' },
  { name: 'Journal of the American College of Surgeons', style: 'ama' },
  { name: 'Obesity Surgery', style: 'vancouver' },
  { name: 'Hernia', style: 'vancouver' },
  { name: 'Journal of Surgical Research', style: 'vancouver' },
]

const ND = '–' // guion de rango que exigen APA, Harvard, Chicago e IEEE en páginas

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const i = (s: string) => `<i>${esc(s)}</i>`
const clean = (s: string | null | undefined) => (s ?? '').trim()
const endDot = (s: string) => (/[.?!]$/.test(s) ? s : s + '.')
const initials = (given: string, dots: boolean, space = false) =>
  given.split(/[\s-]+/).filter(Boolean).map((g) => g[0].toUpperCase() + (dots ? '.' : '')).join(space ? ' ' : '')
const pagesRange = (p: string | null, dash: string) => clean(p).replace(/\s*[-–]\s*/, dash)
const doiUrl = (d: string) => `https://doi.org/${d}`

function vancouverName(a: Person) { return `${a.family} ${initials(a.given, false)}`.trim() }
function apaName(a: Person) { return a.given ? `${a.family}, ${initials(a.given, true, true)}` : a.family }

function authorList(authors: Person[], max: number, show: number, name: (a: Person) => string, sep: string, etal: string) {
  if (!authors.length) return ''
  const list = authors.length > max ? authors.slice(0, show).map(name) : authors.map(name)
  return list.join(sep) + (authors.length > max ? etal : '')
}

function joinAnd(parts: string[], and: string, oxford = true) {
  if (parts.length <= 1) return parts.join('')
  if (parts.length === 2) return `${parts[0]} ${and} ${parts[1]}`
  return parts.slice(0, -1).join(', ') + (oxford ? ',' : '') + ` ${and} ` + parts[parts.length - 1]
}

/** Devuelve la referencia en HTML (cursivas con <i>) para el estilo elegido. */
export function formatRef(r: RefInput, style: StyleKey): string {
  const y = r.year ? String(r.year) : 's. f.'
  const title = clean(r.title)
  const journal = clean(r.container_abbr) || clean(r.container)
  const full = clean(r.container) || clean(r.container_abbr)
  const doi = clean(r.doi)
  const url = clean(r.url)
  const vol = clean(r.volume), iss = clean(r.issue)
  const authors = r.authors ?? []
  const isArticle = r.kind === 'articulo' || ((r.kind === 'guia' || r.kind === 'otro') && !!full)
  const isBook = r.kind === 'libro' || r.kind === 'tesis'
  const isChapter = r.kind === 'capitulo'

  switch (style) {
    case 'vancouver': {
      const au = authorList(authors, 6, 6, vancouverName, ', ', ', et al')
      const head = au ? endDot(au) + ' ' : ''
      if (isArticle) {
        const loc = `${y}${vol ? `;${vol}` : ''}${iss ? `(${iss})` : ''}${r.pages ? `:${pagesRange(r.pages, '-')}` : ''}`
        return esc(`${head}${endDot(title)} ${journal ? endDot(journal) + ' ' : ''}${loc}.${doi ? ` doi:${doi}` : ''}`)
      }
      if (isChapter) {
        const eds = authorList(r.editors ?? [], 6, 6, vancouverName, ', ', ', et al')
        return esc(`${head}${endDot(title)} En: ${eds ? `${eds}, editores. ` : ''}${endDot(full)} ${r.edition ? `${r.edition} ed. ` : ''}${clean(r.place) ? clean(r.place) + ': ' : ''}${clean(r.publisher)}${r.publisher ? '; ' : ''}${y}.${r.pages ? ` p. ${pagesRange(r.pages, '-')}.` : ''}`)
      }
      if (isBook) return esc(`${head}${endDot(title)} ${r.edition ? `${r.edition} ed. ` : ''}${clean(r.place) ? clean(r.place) + ': ' : ''}${clean(r.publisher)}${r.publisher ? '; ' : ''}${y}.`)
      return esc(`${head}${title} [Internet]. ${clean(r.publisher) ? clean(r.publisher) + '; ' : ''}${y}${r.accessed ? ` [citado ${r.accessed}]` : ''}.${url ? ` Disponible en: ${url}` : doi ? ` doi:${doi}` : ''}`)
    }
    case 'ama': {
      const au = authorList(authors, 6, 3, vancouverName, ', ', ', et al')
      const head = au ? endDot(au) + ' ' : ''
      if (isArticle) {
        const loc = `${y}${vol ? `;${vol}` : ''}${iss ? `(${iss})` : ''}${r.pages ? `:${pagesRange(r.pages, '-')}` : ''}`
        return `${esc(head + endDot(title) + ' ')}${journal ? i(endDot(journal)) + ' ' : ''}${esc(loc + '.' + (doi ? ` doi:${doi}` : ''))}`
      }
      if (isBook || isChapter) return `${esc(head)}${isChapter ? esc(endDot(title) + ' In: ') + i(full) : i(title)}${esc(`. ${r.edition ? r.edition + ' ed. ' : ''}${clean(r.publisher)}${r.publisher ? '; ' : ''}${y}.`)}`
      return esc(`${head}${endDot(title)} ${clean(r.publisher) ? endDot(clean(r.publisher)) + ' ' : ''}${r.year ? `Published ${y}. ` : ''}${r.accessed ? `Accessed ${r.accessed}. ` : ''}${url || (doi ? doiUrl(doi) : '')}`).trim()
    }
    case 'apa': {
      const names = authors.map(apaName)
      const au = names.length > 20 ? names.slice(0, 19).join(', ') + ', . . . ' + names[names.length - 1] : names.length > 1 ? names.slice(0, -1).join(', ') + ', & ' + names[names.length - 1] : names[0] ?? ''
      const head = au ? `${endDot(au)} (${y}). ` : ''
      const link = doi ? doiUrl(doi) : url
      if (isArticle) {
        const titleFirst = au ? '' : `${endDot(title)} (${y}). `
        return `${esc(head || titleFirst)}${au ? esc(endDot(title) + ' ') : ''}${full ? i(full) : ''}${vol ? esc(', ') + i(vol) : ''}${esc(`${iss ? `(${iss})` : ''}${r.pages ? `, ${pagesRange(r.pages, ND)}` : ''}.${link ? ' ' + link : ''}`)}`
      }
      if (isBook || isChapter) {
        const body = isChapter ? esc(`${endDot(title)} In `) + i(full) : i(title)
        return `${esc(head)}${body}${esc(`${r.edition ? ` (${r.edition} ed.)` : ''}. ${clean(r.publisher) ? endDot(clean(r.publisher)) : ''}${link ? ' ' + link : ''}`)}`
      }
      return `${esc(head)}${i(title)}${esc(`. ${clean(r.publisher) ? endDot(clean(r.publisher)) + ' ' : ''}${link}`)}`.trim()
    }
    case 'harvard': {
      const names = authors.map((a) => (a.given ? `${a.family}, ${initials(a.given, true)}` : a.family))
      const au = names.length > 3 ? `${names[0]} et al.` : joinAnd(names, 'and', false)
      const head = `${au || clean(r.publisher) || title} (${y}) `
      const link = doi ? ` doi:${doi}.` : url ? ` Disponible en: ${url}${r.accessed ? ` (Consultado: ${r.accessed})` : ''}.` : ''
      if (isArticle) return `${esc(head)}${esc(`'${title}', `)}${full ? i(full) : ''}${esc(`${vol ? `, ${vol}` : ''}${iss ? `(${iss})` : ''}${r.pages ? `, pp. ${pagesRange(r.pages, ND)}` : ''}.${link}`)}`
      if (isBook || isChapter) return `${esc(head)}${isChapter ? esc(`'${title}', in `) + i(full) : i(title)}${esc(`. ${r.edition ? r.edition + ' edn. ' : ''}${clean(r.place) ? clean(r.place) + ': ' : ''}${clean(r.publisher)}.${link}`)}`
      return `${esc(head)}${i(title)}${esc(`.${link}`)}`
    }
    case 'chicago': {
      const names = authors.map((a, k) => (k === 0 ? (a.given ? `${a.family}, ${a.given}` : a.family) : `${a.given} ${a.family}`.trim()))
      const au = names.length > 10 ? names.slice(0, 7).join(', ') + ', et al.' : joinAnd(names, 'and')
      const head = au ? `${endDot(au)} ${y}. ` : ''
      const link = doi ? ` ${doiUrl(doi)}.` : url ? ` ${url}.` : ''
      if (isArticle) return `${esc(head)}${esc(`“${endDot(title)}” `)}${full ? i(full) : ''}${esc(`${vol ? ` ${vol}` : ''}${iss ? ` (${iss})` : ''}${r.pages ? `: ${pagesRange(r.pages, ND)}` : ''}.${link}`)}`
      if (isBook || isChapter) return `${esc(head)}${isChapter ? esc(`“${endDot(title)}” In `) + i(full) : i(title)}${esc(`. ${clean(r.place) ? clean(r.place) + ': ' : ''}${clean(r.publisher)}.${link}`)}`
      return `${esc(head)}${esc(`“${endDot(title)}”`)}${link ? esc(link) : ''}`
    }
    case 'ieee': {
      const names = authors.map((a) => `${initials(a.given, true, true)} ${a.family}`.trim())
      const au = names.length > 6 ? `${names[0]} et al.` : joinAnd(names, 'and')
      const head = au ? `${au}, ` : ''
      if (isArticle) return `${esc(`${head}“${title},” `)}${journal ? i(journal) + ',' : ''}${esc(`${vol ? ` vol. ${vol},` : ''}${iss ? ` no. ${iss},` : ''}${r.pages ? ` pp. ${pagesRange(r.pages, ND)},` : ''} ${y}${doi ? `, doi: ${doi}` : ''}.`)}`
      if (isBook || isChapter) return `${esc(head)}${isChapter ? esc(`“${title},” in `) + i(full) : i(title)}${esc(`${r.edition ? `, ${r.edition} ed` : ''}. ${clean(r.place) ? clean(r.place) + ': ' : ''}${clean(r.publisher)}, ${y}.`)}`
      return `${esc(`${head}“${title}.” `)}${esc(`${url ? `[Online]. Available: ${url}` : ''}`)}`
    }
  }
}

export const stripHtml = (h: string) => h.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

/** Ordena según el estilo: por aparición (numerados) o alfabético (autor y fecha). */
export function orderFor(refs: Ref[], style: StyleKey) {
  const numbered = STYLES.find((s) => s.value === style)?.numbered
  if (numbered) return [...refs].sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at))
  const key = (r: Ref) => `${(r.authors[0]?.family ?? r.publisher ?? r.title).toLowerCase()} ${r.year ?? ''}`
  return [...refs].sort((a, b) => key(a).localeCompare(key(b), 'es'))
}

/** Cita en el texto: número o autor y año. */
export function inText(r: Ref, n: number, style: StyleKey) {
  if (STYLES.find((s) => s.value === style)?.numbered) return style === 'ieee' ? `[${n}]` : `${n}`
  const a = r.authors
  const who = !a.length ? (r.publisher || r.title.slice(0, 30)) : a.length === 1 ? a[0].family : a.length === 2 ? `${a[0].family} ${style === 'apa' ? '&' : 'and'} ${a[1].family}` : `${a[0].family} et al.`
  return `(${who}, ${r.year ?? 's. f.'})`
}

// Importación ------------------------------------------------------------------

const yearOf = (s: unknown) => { const m = String(s ?? '').match(/\b(1[89]\d\d|20\d\d)\b/); return m ? Number(m[1]) : null }

export function cleanDoi(s: string) {
  const m = s.trim().match(/10\.\d{4,9}\/[^\s"<>]+/i)
  return m ? m[0].replace(/[.,;)]+$/, '') : null
}

export async function fromDoi(doi: string): Promise<RefInput | null> {
  const res = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`)
  if (!res.ok) return null
  const m = (await res.json()).message as Record<string, unknown>
  const arr = (k: string) => ((m[k] as string[] | undefined) ?? [])[0] ?? null
  const type = String(m.type ?? '')
  const issued = ((m.issued as { 'date-parts'?: number[][] } | undefined)?.['date-parts']?.[0]?.[0]) ?? yearOf(m.created)
  return {
    kind: type.includes('chapter') ? 'capitulo' : type.includes('book') ? 'libro' : type.includes('dissertation') ? 'tesis' : 'articulo',
    title: stripHtml(arr('title') ?? ''),
    authors: ((m.author as { family?: string; given?: string; name?: string }[] | undefined) ?? []).map((a) => ({ family: a.family ?? a.name ?? '', given: a.given ?? '' })),
    editors: ((m.editor as { family?: string; given?: string }[] | undefined) ?? []).map((a) => ({ family: a.family ?? '', given: a.given ?? '' })),
    container: arr('container-title'), container_abbr: arr('short-container-title'),
    year: issued ?? null, volume: (m.volume as string) ?? null, issue: (m.issue as string) ?? null, pages: (m.page as string) ?? null,
    doi: String(m.DOI ?? doi), url: (m.URL as string) ?? null, publisher: (m.publisher as string) ?? null,
  }
}

interface PubmedSummary {
  uid: string; title: string; authors?: { name: string; authtype?: string }[]; fulljournalname?: string; source?: string
  pubdate?: string; volume?: string; issue?: string; pages?: string; articleids?: { idtype: string; value: string }[]
}

function fromSummary(s: PubmedSummary): RefInput {
  return {
    kind: 'articulo',
    title: s.title.replace(/\.$/, ''),
    authors: (s.authors ?? []).filter((a) => a.authtype !== 'CollectiveName').map((a) => {
      const parts = a.name.split(' ')
      const ini = parts.length > 1 ? parts.pop()! : ''
      return { family: parts.join(' '), given: ini.split('').join(' ') }
    }),
    container: s.fulljournalname ?? null, container_abbr: s.source ?? null,
    year: yearOf(s.pubdate), volume: s.volume || null, issue: s.issue || null, pages: s.pages || null,
    doi: s.articleids?.find((x) => x.idtype === 'doi')?.value ?? null, pmid: s.uid,
    url: `https://pubmed.ncbi.nlm.nih.gov/${s.uid}/`,
  }
}

export async function fromPmids(ids: string[]): Promise<RefInput[]> {
  if (!ids.length) return []
  const res = await fetch(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(',')}`)
  if (!res.ok) return []
  const j = await res.json()
  return (j.result?.uids ?? []).map((u: string) => fromSummary(j.result[u] as PubmedSummary))
}

export async function searchPubmed(q: string, n = 10): Promise<RefInput[]> {
  const res = await fetch(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&sort=relevance&retmax=${n}&term=${encodeURIComponent(q)}`)
  if (!res.ok) return []
  const ids = (await res.json()).esearchresult?.idlist ?? []
  return fromPmids(ids)
}

function splitName(full: string): Person {
  const s = full.trim()
  if (s.includes(',')) { const [family, given] = s.split(',', 2); return { family: family.trim(), given: (given ?? '').trim() } }
  const parts = s.split(/\s+/)
  return { family: parts.pop() ?? '', given: parts.join(' ') }
}

export function parseRis(text: string): RefInput[] {
  const out: RefInput[] = []
  let cur: Record<string, string[]> = {}
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^([A-Z][A-Z0-9])\s{2}-\s?(.*)$/)
    if (!m) continue
    const [, tag, val] = m
    if (tag === 'ER') {
      const g = (k: string) => cur[k]?.[0] ?? null
      const ty = g('TY') ?? ''
      out.push({
        kind: ty === 'BOOK' ? 'libro' : ty === 'CHAP' ? 'capitulo' : ty === 'ELEC' ? 'web' : ty === 'THES' ? 'tesis' : 'articulo',
        title: g('TI') ?? g('T1') ?? '',
        authors: [...(cur.AU ?? []), ...(cur.A1 ?? [])].map(splitName),
        container: g('T2') ?? g('JF') ?? g('JO'), container_abbr: g('J2') ?? g('JA'),
        year: yearOf(g('PY') ?? g('Y1') ?? g('DA')), volume: g('VL'), issue: g('IS'),
        pages: g('SP') ? `${g('SP')}${g('EP') ? '-' + g('EP') : ''}` : null,
        doi: g('DO') ? cleanDoi(g('DO')!) : null, url: g('UR'), publisher: g('PB'), place: g('CY'), abstract: g('AB'),
      })
      cur = {}
    } else (cur[tag] ??= []).push(val.trim())
  }
  return out.filter((r) => r.title)
}

export function parseBibtex(text: string): RefInput[] {
  const out: RefInput[] = []
  const re = /@(\w+)\s*\{\s*[^,]*,([\s\S]*?)\n\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    const type = m[1].toLowerCase()
    const fields: Record<string, string> = {}
    const fr = /(\w+)\s*=\s*(\{((?:[^{}]|\{[^{}]*\})*)\}|"([^"]*)"|(\d+))/g
    let f: RegExpExecArray | null
    while ((f = fr.exec(m[2]))) fields[f[1].toLowerCase()] = (f[3] ?? f[4] ?? f[5] ?? '').replace(/[{}]/g, '').trim()
    out.push({
      kind: type === 'book' ? 'libro' : type === 'incollection' || type === 'inbook' ? 'capitulo' : type.includes('thesis') ? 'tesis' : type === 'misc' && fields.url ? 'web' : 'articulo',
      title: fields.title ?? '',
      authors: (fields.author ?? '').split(/\s+and\s+/).filter(Boolean).map(splitName),
      editors: (fields.editor ?? '').split(/\s+and\s+/).filter(Boolean).map(splitName),
      container: fields.journal ?? fields.booktitle ?? null, year: yearOf(fields.year), volume: fields.volume ?? null,
      issue: fields.number ?? null, pages: fields.pages?.replace(/-+/, '-') ?? null, doi: fields.doi ?? null,
      url: fields.url ?? null, publisher: fields.publisher ?? null, place: fields.address ?? null, edition: fields.edition ?? null,
    })
  }
  return out.filter((r) => r.title)
}

// Exportación ------------------------------------------------------------------

export function toRis(refs: Ref[]) {
  const ty: Record<RefKind, string> = { articulo: 'JOUR', libro: 'BOOK', capitulo: 'CHAP', guia: 'JOUR', web: 'ELEC', tesis: 'THES', otro: 'GEN' }
  return refs.map((r) => [
    `TY  - ${ty[r.kind]}`, ...r.authors.map((a) => `AU  - ${a.family}, ${a.given}`), `TI  - ${r.title}`,
    r.container && `T2  - ${r.container}`, r.container_abbr && `J2  - ${r.container_abbr}`, r.year && `PY  - ${r.year}`,
    r.volume && `VL  - ${r.volume}`, r.issue && `IS  - ${r.issue}`,
    r.pages && `SP  - ${r.pages.split(/[-–]/)[0]}`, r.pages?.match(/[-–]/) && `EP  - ${r.pages.split(/[-–]/)[1]}`,
    r.doi && `DO  - ${r.doi}`, r.url && `UR  - ${r.url}`, r.publisher && `PB  - ${r.publisher}`, 'ER  - ',
  ].filter(Boolean).join('\n')).join('\n\n')
}

export function toBibtex(refs: Ref[]) {
  return refs.map((r, k) => {
    const key = `${(r.authors[0]?.family ?? 'ref').replace(/[^A-Za-z]/g, '').toLowerCase()}${r.year ?? ''}${k}`
    const type = r.kind === 'libro' ? 'book' : r.kind === 'capitulo' ? 'incollection' : r.kind === 'web' ? 'misc' : 'article'
    const f: [string, string | number | null][] = [
      ['author', r.authors.map((a) => `${a.family}, ${a.given}`).join(' and ')], ['title', r.title],
      [type === 'incollection' ? 'booktitle' : 'journal', r.container], ['year', r.year], ['volume', r.volume],
      ['number', r.issue], ['pages', r.pages?.replace(/[-–]/, '--') ?? null], ['doi', r.doi], ['url', r.url], ['publisher', r.publisher],
    ]
    return `@${type}{${key},\n${f.filter(([, v]) => v).map(([k2, v]) => `  ${k2} = {${v}}`).join(',\n')}\n}`
  }).join('\n\n')
}

/** Convierte la forma que devuelve la IA (cadenas vacías) a filas para la base. */
export function fromAI(r: Record<string, unknown>): RefInput {
  const v = (k: string) => { const x = String(r[k] ?? '').trim(); return x || null }
  return {
    kind: (KINDS.some((k) => k.value === r.kind) ? r.kind : 'articulo') as RefKind,
    title: String(r.title ?? '').trim(),
    authors: ((r.authors as Person[] | undefined) ?? []).filter((a) => a.family || a.given),
    container: v('container'), container_abbr: v('container_abbr'), year: yearOf(r.year), volume: v('volume'), issue: v('issue'),
    pages: v('pages'), doi: v('doi') ? cleanDoi(v('doi')!) : null, pmid: /^\d{1,10}$/.test(v('pmid') ?? '') ? v('pmid') : null,
    url: /^https?:\/\//.test(v('url') ?? '') ? v('url') : null, publisher: v('publisher'),
  }
}

/** Datos listos para insertar (sin campos vacíos inválidos). */
export function toRow(r: RefInput) {
  return {
    kind: r.kind ?? 'articulo', title: r.title.slice(0, 1000), authors: r.authors ?? [], editors: r.editors ?? [],
    container: r.container ?? null, container_abbr: r.container_abbr ?? null, year: r.year ?? null, volume: r.volume ?? null,
    issue: r.issue ?? null, pages: r.pages ?? null, doi: r.doi ?? null, pmid: r.pmid ?? null,
    url: r.url && /^https?:\/\//.test(r.url) ? r.url : null, publisher: r.publisher ?? null, place: r.place ?? null,
    edition: r.edition ?? null, accessed: r.accessed ?? null, abstract: r.abstract?.slice(0, 10000) ?? null,
  }
}
