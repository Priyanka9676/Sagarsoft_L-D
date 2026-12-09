import type { ReactNode } from 'react'
import { Card } from 'antd'
import { Sk } from './Skeleton'

type Tone = 'purple' | 'green' | 'amber' | 'red' | 'blue' | 'slate'

// 'purple' is the brand colour
const toneColor: Record<Tone, string> = {
  purple: 'var(--shell-primary)',
  green: 'rgb(22, 163, 74)',
  amber: 'rgb(217, 119, 6)',
  red: 'rgb(220, 38, 38)',
  blue: 'rgb(37, 99, 235)',
  slate: 'rgb(107, 114, 128)',
}

/** A headline number with an icon (icon chip on the left, see specs/look-and-feel.md section 5). A value of null/undefined (not loaded yet) shows a placeholder, never a made-up 0. */
export function StatCard({ icon, label, value, hint, tone = 'purple' }: { icon: ReactNode; label: string; value: ReactNode; hint?: string; tone?: Tone }) {
  const color = toneColor[tone]
  return (
    <Card className="stat-card w-100" styles={{ body: { padding: '16px 20px' } }} style={{ borderRadius: 12, borderWidth: 1 }}>
      <div className="d-flex align-items-center" style={{ gap: 14 }}>
        <div
          className="d-flex align-items-center justify-content-center flex-shrink-0"
          style={{ width: 40, height: 40, borderRadius: 10, background: `color-mix(in srgb, ${color} 10%, transparent)`, color }}
          aria-hidden="true"
        >
          {icon}
        </div>
        <div style={{ minWidth: 0 }}>
          <p className="mb-1 text-truncate fw-medium" style={{ color: 'var(--shell-text-500)', fontSize: 12 }}>{label}</p>
          <p className="font-value fw-bold mb-0" style={{ color: 'var(--shell-text-900)', fontSize: 24, lineHeight: 1 }} aria-busy={value == null || undefined}>
            {value ?? <Sk w={56} h={24} r={6} inline />}
          </p>
          {hint && <p className="mb-0" style={{ color: 'var(--shell-text-400)', fontSize: 12, marginTop: 3 }}>{hint}</p>}
        </div>
      </div>
    </Card>
  )
}

export function StatGrid({ children }: { children: ReactNode }) {
  return <div className="stat-grid mb-3">{children}</div>
}
