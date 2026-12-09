import type { ReactNode } from 'react'
import { Tooltip } from 'antd'
import { Info } from 'lucide-react'

/**
 * A form label the way the platform app draws it: the text, a red * when required or a muted "(Optional)", and an
 * info icon whose tooltip carries the hint. Used as an antd Form.Item `label` (the Form sets `requiredMark={false}`).
 */
export function FieldLabel({ label, required, optional, hint }: { label: ReactNode; required?: boolean; optional?: boolean; hint?: ReactNode }) {
  return (
    <span className="field-label d-inline-flex align-items-center gap-1">
      <span>{label}</span>
      {required ? (
        <span style={{ color: 'var(--tone-dc2626)' }}>*</span>
      ) : (
        optional && <span className="fw-normal" style={{ fontSize: 12, color: 'var(--tone-6b7280)' }}>(Optional)</span>
      )}
      {hint && (
        <Tooltip title={hint} placement="top">
          <span
            tabIndex={0}
            aria-label="More Info"
            className="d-inline-flex align-items-center"
            style={{ color: 'var(--tone-9ca3af)', cursor: 'help', marginLeft: 2 }}
            onClick={(e) => e.preventDefault()} // a click on the icon must not focus the field via the <label>
          >
            <Info size={14} />
          </span>
        </Tooltip>
      )}
    </span>
  )
}

/** Small uppercase heading of a form section ("BASIC DETAILS"). */
export function SectionTitle({ children }: { children: ReactNode }) {
  return <p className="mb-0 fw-bold text-uppercase" style={{ fontSize: 11, letterSpacing: '.04em', color: 'var(--shell-text-400)' }}>{children}</p>
}

/** The popup's own Cancel / primary buttons, at the end of the form above a divider (as on the platform). */
export function FormButtons({ children }: { children: ReactNode }) {
  return <div className="d-flex justify-content-end gap-3 pt-3 border-top">{children}</div>
}
