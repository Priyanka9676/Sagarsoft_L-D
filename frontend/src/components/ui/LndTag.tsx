import './LndTag.css'

/** The "L&D" (Learning & Development) badge beside the brand name. A brand name that already says L&D gets none. */
export function LndTag({ name, className = '' }: { name: string; className?: string }) {
  if (/\bl\s*&\s*d\b/i.test(name)) return null
  return <span className={`lnd-tag ${className}`.trim()}>L&amp;D</span>
}
