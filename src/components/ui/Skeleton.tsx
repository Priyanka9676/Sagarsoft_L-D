import type { CSSProperties } from 'react'

/** A grey shimmering placeholder block: the stand-in for a value that is still loading. */
export function Sk({ w = '100%', h = 14, r, inline, style }: { w?: number | string; h?: number; r?: number | string; inline?: boolean; style?: CSSProperties }) {
  return <span className="sk" aria-hidden="true" style={{ display: inline ? 'inline-block' : 'block', width: w, height: h, borderRadius: r, verticalAlign: 'middle', ...style }} />
}
