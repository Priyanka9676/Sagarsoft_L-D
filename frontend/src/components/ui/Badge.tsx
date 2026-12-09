import type { ReactNode } from 'react'
import { Tag } from 'antd'

export type BadgeTone = 'green' | 'amber' | 'red' | 'purple' | 'blue' | 'slate'

const toneStyle: Record<BadgeTone, { background: string; color: string }> = {
  green: { background: 'var(--tone-dcfce7)', color: 'var(--tone-16a34a)' },
  amber: { background: 'var(--tone-fef3c7)', color: 'var(--tone-d97706)' },
  red: { background: 'var(--tone-fee2e2)', color: 'var(--tone-dc2626)' },
  purple: { background: 'var(--shell-tint-200)', color: 'var(--shell-primary)' },
  blue: { background: 'var(--tone-e0f2fe)', color: 'var(--tone-0369a1)' },
  slate: { background: 'var(--tone-f1f5f9)', color: 'var(--tone-475569)' },
}

const statusTone: Record<string, BadgeTone> = { Active: 'green', Inactive: 'slate' }

/** A status/type pill. Pass `tone`, or let Active / Inactive pick the dot pill used on the course cards. */
export function Badge({ children: raw, tone }: { children: ReactNode; tone?: BadgeTone }) {
  const children = typeof raw === 'string' ? raw.charAt(0).toUpperCase() + raw.slice(1) : raw
  if (!tone && typeof children === 'string' && statusTone[children]) {
    return (
      <span className={`course-status-pill ${children === 'Active' ? 'is-active' : 'is-inactive'}`}>
        <span className="dot" />
        {children}
      </span>
    )
  }
  return (
    <Tag variant="filled" style={{ ...toneStyle[tone ?? 'slate'], borderRadius: 999, fontWeight: 600, fontSize: 11, margin: 0, paddingInline: 10 }}>
      {children}
    </Tag>
  )
}
