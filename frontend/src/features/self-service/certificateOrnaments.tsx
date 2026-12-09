import type { CSSProperties } from 'react'

/* The certificate designs' ornaments, as the Kanvas platform draws them (its certificateSheetParts.tsx) and the PDF
   does (kanvas_backend lms/services/certificates.py). Inline SVG only. */

/** Elegant: a laurel branch (leaves along a curved stem) beside the medal. `flip`: the right-hand one. */
export function Laurel({ color, flip, style }: { color: string; flip?: boolean; style: CSSProperties }) {
  const P0 = [62, 190]
  const P1 = [10, 110]
  const P2 = [38, 14]
  const at = (t: number) => {
    const x = (1 - t) ** 2 * P0[0] + 2 * (1 - t) * t * P1[0] + t ** 2 * P2[0]
    const y = (1 - t) ** 2 * P0[1] + 2 * (1 - t) * t * P1[1] + t ** 2 * P2[1]
    const dx = 2 * (1 - t) * (P1[0] - P0[0]) + 2 * t * (P2[0] - P1[0])
    const dy = 2 * (1 - t) * (P1[1] - P0[1]) + 2 * t * (P2[1] - P1[1])
    return { x, y, angle: (Math.atan2(dy, dx) * 180) / Math.PI }
  }
  const leaves = Array.from({ length: 9 }, (_, i) => 0.08 + i * 0.105)
  return (
    <svg viewBox="0 0 100 200" style={{ position: 'absolute', height: 'auto', pointerEvents: 'none', transform: flip ? 'scaleX(-1)' : undefined, ...style }} aria-hidden="true">
      <path d={`M${P0[0]} ${P0[1]}Q${P1[0]} ${P1[1]} ${P2[0]} ${P2[1]}`} fill="none" stroke={color} strokeWidth="1.6" />
      {leaves.flatMap((t, i) => {
        const p = at(t)
        const size = 11 - i * 0.55
        return [-1, 1].map((side) => (
          <ellipse
            key={`${i}-${side}`}
            cx={p.x + side * 7}
            cy={p.y}
            rx={size * 0.42}
            ry={size}
            fill={color}
            transform={`rotate(${p.angle + 90 + side * 38} ${p.x + side * 7} ${p.y})`}
          />
        ))
      })}
    </svg>
  )
}

/** Classic and elegant: a gold award seal with a check mark and two ribbon tails in the primary colour. */
export function Seal({ id, ribbon, style }: { id: string; ribbon: string; style: CSSProperties }) {
  const points = Array.from({ length: 56 }, (_, i) => {
    const r = i % 2 === 0 ? 47 : 43.5
    const a = (i / 56) * Math.PI * 2
    return `${(50 + r * Math.cos(a)).toFixed(2)},${(50 + r * Math.sin(a)).toFixed(2)}`
  }).join(' ')
  return (
    <svg viewBox="0 0 100 130" style={{ position: 'absolute', height: 'auto', pointerEvents: 'none', ...style }} aria-hidden="true">
      <defs>
        <radialGradient id={`${id}-g`} cx="0.35" cy="0.3" r="0.9">
          <stop offset="0" stopColor="#f8dc86" />
          <stop offset="0.55" stopColor="#d9a93a" />
          <stop offset="1" stopColor="#a87a1c" />
        </radialGradient>
      </defs>
      <path d="M33 74L17 126L36 115L47 128L55 80Z" fill={ribbon} />
      <path d="M67 74L83 126L64 115L53 128L45 80Z" fill={ribbon} opacity="0.85" />
      <polygon points={points} fill={`url(#${id}-g)`} />
      <circle cx="50" cy="50" r="34" fill="none" stroke="#f6e3a4" strokeWidth="1.6" opacity="0.9" />
      <circle cx="50" cy="50" r="30" fill="#e8c35e" opacity="0.5" />
      <path d="M34 51l11 11 22-24" fill="none" stroke="#7a5210" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}
