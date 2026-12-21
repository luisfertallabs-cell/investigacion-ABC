import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'

// Tejón de SARA dibujado en línea, con orejas, cabeza y ojos separados para animarlos.
// Mismas proporciones y colores que public/sara.svg.

type Reaction = 'blink' | 'wink' | 'ears' | 'tilt' | 'bounce' | 'angry'

const DURATION: Record<Reaction, number> = { blink: 320, wink: 420, ears: 620, tilt: 700, bounce: 650, angry: 1200 }
const RANDOM: Reaction[] = ['blink', 'wink', 'ears', 'tilt', 'bounce']

export type BadgerHandle = { react: () => void }

type Props = {
  size?: number
  className?: string
  /** Parpadeo espontáneo cada 6 a 12 s mientras está visible. */
  idle?: boolean
  /** Botón propio (Enter y espacio). Si va dentro de un enlace, dejarlo en false y llamar react() desde el enlace. */
  interactive?: boolean
}

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

const HEAD = 'M77 268C77 182 160 132 256 132C352 132 435 182 435 268C435 345 342 393 292 414C272 422 240 422 220 414C170 393 77 345 77 268Z'

const Badger = forwardRef<BadgerHandle, Props>(function Badger({ size = 48, className = '', idle = false, interactive = false }, ref) {
  const clip = 'sara-head-' + useId().replace(/[^a-zA-Z0-9]/g, '')
  const [reaction, setReaction] = useState<Reaction | null>(null)
  const [nonce, setNonce] = useState(0)
  const timer = useRef<number>()
  const last = useRef<Reaction | null>(null)
  const clicks = useRef<number[]>([])
  const svg = useRef<SVGSVGElement>(null)

  const play = useCallback((r: Reaction) => {
    if (reducedMotion()) return
    window.clearTimeout(timer.current)
    last.current = r
    setReaction(r)
    setNonce((n) => n + 1)
    timer.current = window.setTimeout(() => setReaction(null), DURATION[r])
  }, [])

  const react = useCallback(() => {
    const now = Date.now()
    clicks.current = [...clicks.current.filter((t) => now - t < 2000), now]
    if (clicks.current.length >= 5) {
      clicks.current = []
      play('angry')
      return
    }
    const options = RANDOM.filter((r) => r !== last.current)
    play(options[Math.floor(Math.random() * options.length)])
  }, [play])

  useImperativeHandle(ref, () => ({ react }), [react])

  useEffect(() => () => window.clearTimeout(timer.current), [])

  // Parpadeo espontáneo solo cuando el logo está en pantalla y la pestaña visible.
  useEffect(() => {
    if (!idle || reducedMotion() || !svg.current) return
    let visible = true
    let t: number
    const io = 'IntersectionObserver' in window ? new IntersectionObserver(([e]) => { visible = e.isIntersecting }) : null
    io?.observe(svg.current)
    const schedule = () => {
      t = window.setTimeout(() => {
        if (visible && document.visibilityState === 'visible') {
          setReaction((cur) => {
            if (cur) return cur
            window.clearTimeout(timer.current)
            timer.current = window.setTimeout(() => setReaction(null), DURATION.blink)
            return 'blink'
          })
          setNonce((n) => n + 1)
        }
        schedule()
      }, 6000 + Math.random() * 6000)
    }
    schedule()
    return () => { window.clearTimeout(t); io?.disconnect() }
  }, [idle])

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); react() }
  }

  return (
    <svg
      ref={svg}
      viewBox="0 0 512 512"
      width={size}
      height={size}
      className={`badger${reaction ? ` r-${reaction}` : ''}${interactive ? ' interactive' : ''} ${className}`}
      data-n={nonce}
      role={interactive ? 'button' : 'img'}
      aria-label="SARA"
      tabIndex={interactive ? 0 : undefined}
      onClick={interactive ? react : undefined}
      onKeyDown={interactive ? onKey : undefined}
    >
      <defs><clipPath id={clip}><path d={HEAD} /></clipPath></defs>
      <rect className="bd-tile" width="512" height="512" rx="116" />
        <g className="bd-head">
          <circle className="bd-ear bd-ear-l bd-fur" cx="74" cy="266" r="17" />
          <circle className="bd-ear bd-ear-r bd-fur" cx="438" cy="266" r="17" />
          <path className="bd-fur" d={HEAD} />
          <path className="bd-stripe" clipPath={`url(#${clip})`} d="M40 100H472V258Q256 236 40 258Z" />
          <g className="bd-eye bd-eye-l">
            <circle className="bd-ink" cx="196" cy="302" r="20" />
            <circle className="bd-shine" cx="203" cy="295" r="6.5" />
          </g>
          <g className="bd-eye bd-eye-r">
            <circle className="bd-ink" cx="316" cy="302" r="20" />
            <circle className="bd-shine" cx="323" cy="295" r="6.5" />
          </g>
          <path className="bd-brows" d="M166 266L224 286M346 266L288 286" />
          <path className="bd-teeth" d="M232 404L244 394L256 404L268 394L280 404" />
          <ellipse className="bd-ink" cx="256" cy="372" rx="27" ry="18" />
          <ellipse className="bd-nose-hi" cx="249" cy="366" rx="9" ry="4.5" />
        </g>
    </svg>
  )
})

export default Badger
