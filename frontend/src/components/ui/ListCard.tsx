import type { ReactNode } from 'react'

/** The rounded bordered card every list lives in: toolbar on top, content below, one shared border. */
export function ListCard({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`pill-card list-card shadow-sm ${className}`}>{children}</div>
}
