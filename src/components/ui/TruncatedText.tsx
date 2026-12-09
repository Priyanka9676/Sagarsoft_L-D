import { useState, type ReactNode } from 'react'
import { Tooltip } from 'antd'

/**
 * One line of text (or two with `twoLines`) ending in "…" when it does not fit; only then does hovering show the full text
 * in the app's tooltip. `tip`: what the tooltip says when the children aren't plain text (as Kanvas's TruncatedText).
 */
export function TruncatedText({
  children,
  className = '',
  twoLines = false,
  tip,
}: {
  children: ReactNode
  className?: string
  twoLines?: boolean
  tip?: ReactNode
}) {
  const [cutOff, setCutOff] = useState(false)
  return (
    <Tooltip title={cutOff ? (tip ?? children) : undefined}>
      <span
        className={`${twoLines ? 'text-two-lines' : 'd-block text-truncate'} ${className}`.trim()}
        onMouseEnter={(e) => setCutOff(twoLines ? e.currentTarget.scrollHeight > e.currentTarget.clientHeight : e.currentTarget.scrollWidth > e.currentTarget.clientWidth)}
      >
        {children}
      </span>
    </Tooltip>
  )
}
