import type { CSSProperties, ReactNode } from 'react'

/**
 * A popup's title: an optional icon chip tinted in `tone` (a CSS colour, the brand's primary by default), the title,
 * and an optional quieter line under it. Styles: styles/modals/modal.css.
 */
export function ModalTitle({ icon, title, subtitle, tone, titleClassName }: {
  icon?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  tone?: string
  titleClassName?: string
}) {
  return (
    <div className="modal-title">
      {icon && (
        <span className="modal-title-icon" style={tone ? ({ '--tone': tone } as CSSProperties) : undefined} aria-hidden="true">
          {icon}
        </span>
      )}
      <div className="modal-title-text">
        <div className={`modal-title-main${titleClassName ? ` ${titleClassName}` : ''}`}>{title}</div>
        {subtitle && <div className="modal-title-sub">{subtitle}</div>}
      </div>
    </div>
  )
}
