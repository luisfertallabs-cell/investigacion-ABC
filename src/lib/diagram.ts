// Validación de diagramas Mermaid escritos por la IA (ver components/study/Diagram.tsx).

/** Deja solo diagramas de flujo seguros; devuelve '' si el texto no sirve. */
export function cleanDiagram(code: string | null | undefined) {
  const c = String(code ?? '').replace(/\r/g, '').replace(/^```(?:mermaid)?\s*|```\s*$/g, '').trim()
  if (!c || c.length > 4000) return ''
  if (!/^(flowchart|graph)\s+(TD|TB|LR|RL|BT)\b/.test(c)) return ''
  // Cifras como "< 2 cm" o ">= 38 °C" se escriben con entidades de Mermaid.
  const t = c.replace(/(?<![-=.<])(<=|>=|<|>)(?=\s*\d)/g, (m) => ({ '<': '#lt;', '>': '#gt;', '<=': '#le;', '>=': '#ge;' })[m] ?? m)
  if (/<|javascript:|https?:|%%\{|\bclick\b|\bstyle\b|\bclassDef\b|\blinkStyle\b|\bcall\b|\bhref\b/i.test(t.replace(/<-->|<-\.->|<==>|-->|==>|-\.->|--o|--x/g, ''))) return ''
  return t
}
