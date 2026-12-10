// Cálculo de tamaño de muestra con aproximación normal.

/** Cuantil de la normal estándar (algoritmo de Acklam, error relativo < 1.2e-9). */
export function qnorm(p: number): number {
  if (p <= 0 || p >= 1) return NaN
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239]
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572]
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783]
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416]
  const lo = 0.02425
  if (p < lo) {
    const q = Math.sqrt(-2 * Math.log(p))
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  }
  if (p > 1 - lo) return -qnorm(1 - p)
  const q = p - 0.5, r = q * q
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
}

const za = (alpha: number) => qnorm(1 - alpha / 2)
const zb = (power: number) => qnorm(power)

/** Ajuste por pérdidas: n / (1 - pérdidas). */
export const withLosses = (n: number, losses: number) => Math.ceil(n / (1 - Math.min(Math.max(losses, 0), 0.9)))

/** Comparación de dos proporciones, grupos iguales (Fleiss sin corrección). n por grupo. */
export function nTwoProportions(p1: number, p2: number, alpha = 0.05, power = 0.8) {
  if (p1 === p2) return NaN
  const pbar = (p1 + p2) / 2
  const num = za(alpha) * Math.sqrt(2 * pbar * (1 - pbar)) + zb(power) * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2))
  return Math.ceil((num * num) / ((p1 - p2) ** 2))
}

/** Comparación de dos medias, grupos iguales. n por grupo. */
export function nTwoMeans(diff: number, sd: number, alpha = 0.05, power = 0.8) {
  if (!diff || !sd) return NaN
  return Math.ceil((2 * (za(alpha) + zb(power)) ** 2 * sd * sd) / (diff * diff))
}

/** Estimar una proporción con precisión absoluta d. Corrección por población finita opcional. */
export function nProportion(p: number, d: number, alpha = 0.05, population?: number) {
  if (!d) return NaN
  const n0 = (za(alpha) ** 2 * p * (1 - p)) / (d * d)
  return Math.ceil(population ? n0 / (1 + (n0 - 1) / population) : n0)
}

/** Casos y controles: OR esperada, exposición en controles, controles por caso. Devuelve casos. */
export function nCaseControl(or: number, p0: number, ratio = 1, alpha = 0.05, power = 0.8) {
  if (or <= 0 || or === 1) return NaN
  const p1 = (or * p0) / (1 + p0 * (or - 1))
  const pbar = (p1 + ratio * p0) / (1 + ratio)
  const num = za(alpha) * Math.sqrt((1 + 1 / ratio) * pbar * (1 - pbar)) + zb(power) * Math.sqrt(p1 * (1 - p1) + (p0 * (1 - p0)) / ratio)
  return Math.ceil((num * num) / ((p1 - p0) ** 2))
}
