import type { ReactNode } from 'react'
import { Tooltip } from 'antd'

export type IconTone = 'blue' | 'amber' | 'green' | 'red' | 'slate' | 'purple' | 'neutral'

/** A small tinted icon action for rows and card footers (button + tooltip). */
export function IconButton({ icon, onClick, title, tone, disabled = false, ariaLabel }: { icon: ReactNode; onClick?: () => void; title: string; tone: IconTone; disabled?: boolean; ariaLabel?: string }) {
  return (
    <Tooltip title={title}>
      <button type="button" className={`tenant-action is-${tone}`} onClick={onClick} disabled={disabled} aria-label={ariaLabel ?? title}>
        {icon}
      </button>
    </Tooltip>
  )
}
