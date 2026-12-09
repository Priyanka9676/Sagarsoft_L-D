import { Fragment, useState, type ReactNode } from 'react'
import { ColorPicker, Input, Tooltip } from 'antd'
import { Check, CircleAlert, CircleCheck, LayoutGrid, X } from 'lucide-react'

/*
 * Copied from kavas_frontend src/components/editor/EditorParts.tsx: the parts of Kanvas's full-page editors, so the
 * Certificate and Branding tabs look the same as Kanvas's Certificates and Branding editors (styles in
 * kanvasEditor.css). Keep them in step.
 */

const toLin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => toLin(parseInt(hex.slice(i, i + 2), 16) / 255))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
/** WCAG contrast ratio of two hex colours (1 to 21). */
export const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

export function Section<T extends string>({
  n,
  id,
  tab,
  title,
  desc,
  action,
  children,
}: {
  n: number
  id: T
  /** the open tab: the section shows on its own tab and on "All" */
  tab: 'all' | T
  title: string
  desc: string
  action?: ReactNode
  children: ReactNode
}) {
  // hidden, not unmounted: a picked picture carries on while another tab is open
  return (
    <section id={`be-${id}`} className="be-card" hidden={tab !== 'all' && tab !== id}>
      <div className="be-card-head">
        <span className="be-num">{n}</span>
        <div className="min-w-0 flex-grow-1">
          <h3 className="be-card-title font-display">{title}</h3>
          <p className="be-card-desc">{desc}</p>
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

/**
 * A field whose label carries a used / allowed count on the right. At the limit it says so under the field
 * ("Maximum 120 characters allowed."): the input itself takes no more.
 */
export function CountedField({
  label,
  count,
  max,
  unit = 'characters',
  error,
  required = false,
  children,
}: {
  label: string
  /** a red asterisk after the label */
  required?: boolean
  count: number
  max: number
  unit?: string
  error?: string
  children: ReactNode
}) {
  return (
    <div>
      <div className="be-count-label">
        <span>
          {label}
          {required && <span style={{ color: 'var(--tone-dc2626)', marginLeft: 3 }}>*</span>}
        </span>
        <span className={count >= max ? 'is-over' : undefined}>
          {count}/{max} {unit}
        </span>
      </div>
      {children}
      {error ? (
        <div data-field-error className="brand-error">
          {error}
        </div>
      ) : (
        count >= max && (
          <div className="be-limit" role="status">
            Maximum {max} {unit} allowed.
          </div>
        )
      )}
    </div>
  )
}

/** A field's label (a red * when required), the field, then its error: Kanvas's form field look. */
export function Field({
  label,
  required,
  optional,
  error,
  children,
}: {
  label: string
  required?: boolean
  optional?: boolean
  error?: string
  children: ReactNode
}) {
  return (
    <div>
      <label className="d-flex align-items-center gap-1 fw-semibold" style={{ fontSize: 13, lineHeight: '18px', color: 'var(--shell-text-900)', marginBottom: 6 }}>
        <span>{label}</span>
        {required && <span style={{ color: 'var(--tone-dc2626)' }}>*</span>}
        {optional && <span style={{ fontSize: 12, fontWeight: 400, color: 'var(--shell-text-500)' }}>(Optional)</span>}
      </label>
      {children}
      {error && (
        <div data-field-error style={{ fontSize: 12, lineHeight: '16px', color: 'var(--tone-dc2626)', marginTop: 6 }}>
          {error}
        </div>
      )}
    </div>
  )
}

/** "#abc", "abc", "#aabbcc" or "aabbcc" as "#aabbcc"; null when it is not a hex colour. */
export function hexOf(raw: string): string | null {
  const v = raw.trim().replace(/^#/, '')
  if (/^[0-9a-f]{3}$/i.test(v)) return `#${v.replace(/./g, (c) => c + c)}`.toLowerCase()
  if (/^[0-9a-f]{6}$/i.test(v)) return `#${v}`.toLowerCase()
  return null
}

/** One colour: a swatch that opens the picker, its name and use, and a hex box to paste into (with an × when `onReset` is given). */
export function ColorCard({
  label,
  role,
  value,
  onChange,
  onReset,
  resetLabel = 'Use the Primary Color',
}: {
  label: string
  role: string
  value: string
  onChange: (hex: string) => void
  onReset?: () => void
  resetLabel?: string
}) {
  // what is being typed into the hex box, for the colour it was typed over (a new colour from elsewhere shows as it is)
  const [typed, setTyped] = useState<{ over: string; text: string } | null>(null)
  const text = typed && typed.over === value ? typed.text : value.toUpperCase()
  const light = contrast('#ffffff', value) < 3
  const invalid = hexOf(text) === null
  return (
    <div className="be-color">
      <ColorPicker value={value} disabledAlpha format="hex" placement="bottomLeft" onChange={(c) => onChange(c.toHexString())}>
        <button type="button" className={`be-color-swatch${light ? ' is-light' : ''}`} style={{ background: value }} aria-label={`Pick the ${label.toLowerCase()} color`}>
          <span className="be-color-pick">Pick</span>
        </button>
      </ColorPicker>
      <div className="be-color-body">
        <div className="be-color-meta">
          <strong>{label}</strong>
          <span>{role}</span>
        </div>
        <Input
          value={text}
          maxLength={7}
          spellCheck={false}
          aria-label={`${label} hex value`}
          status={invalid ? 'error' : undefined}
          onChange={(e) => {
            const hex = hexOf(e.target.value)
            setTyped({ over: hex ?? value, text: e.target.value })
            if (hex) onChange(hex)
          }}
          onBlur={() => setTyped(null)}
          // always a suffix (an empty one when there is nothing to reset): adding one while the box has focus would
          // rebuild the input and drop the focus mid-typing (the accent's x appears once it differs from the primary)
          suffix={
            onReset ? (
              <Tooltip title={resetLabel}>
                <button type="button" className="be-color-reset" onClick={onReset} aria-label={`${resetLabel} (${label.toLowerCase()})`}>
                  <X size={13} />
                </button>
              </Tooltip>
            ) : (
              <span aria-hidden="true" />
            )
          }
        />
      </div>
    </div>
  )
}

/** How much is filled in, and while it isn't all done, which sections are left (each opens its tab). */
export function SetupProgress<T extends string>({
  done,
  total,
  missing,
  onOpen,
}: {
  done: number
  total: number
  missing: readonly { id: T; label: string }[]
  onOpen: (id: T) => void
}) {
  const full = done === total
  return (
    <div className={`be-setup${full ? ' is-done' : ''}`} aria-label={`${done} of ${total} sections configured`}>
      <div className="be-setup-top">
        <span>
          {full && <Check size={14} strokeWidth={3} />}
          {full ? `All ${total} sections configured` : `${done} of ${total} sections configured`}
        </span>
        <strong>{Math.round((done / total) * 100)}%</strong>
      </div>
      <div className="be-setup-bar">
        <span style={{ width: `${(done / total) * 100}%` }} />
      </div>
      {!full && (
        <div className="be-setup-todo">
          Remaining:{' '}
          {missing.map((sec, i) => (
            <Fragment key={sec.id}>
              {i > 0 && ', '}
              <button type="button" onClick={() => onOpen(sec.id)}>
                {sec.label}
              </button>
            </Fragment>
          ))}
        </div>
      )}
    </div>
  )
}

/** Where a section stands: everything required is filled in, something is still missing, or it has a mistake to fix. */
export type SectionState = 'done' | 'todo' | 'error'
const STATE_LABEL: Record<SectionState, string> = { done: 'Complete', todo: 'Incomplete', error: 'Has errors' }

/**
 * The section tabs along the bottom of the title card: "All sections (n)", then one per section, with a dot while it
 * has unsaved changes and, when `states` is given, a mark for whether it is complete, incomplete or has errors.
 */
export function SectionTabs<T extends string>({
  sections,
  icons,
  tab,
  onTab,
  changed,
  states,
}: {
  sections: readonly { id: T; label: string }[]
  icons: Record<T, ReactNode>
  tab: 'all' | T
  onTab: (tab: 'all' | T) => void
  changed: ReadonlySet<T>
  states?: Partial<Record<T, SectionState>>
}) {
  const mark = (state: SectionState | undefined) =>
    state && (
      <Tooltip title={STATE_LABEL[state]}>
        <span className={`be-tab-state is-${state}`} role="img" aria-label={STATE_LABEL[state]}>
          {state === 'done' ? <CircleCheck size={14} strokeWidth={2.25} /> : state === 'error' ? <CircleAlert size={14} strokeWidth={2.25} /> : null}
        </span>
      </Tooltip>
    )
  const item = (id: 'all' | T, icon: ReactNode, label: string, dirty = false, state?: SectionState) => (
    <button key={id} type="button" role="tab" aria-selected={tab === id} className={`line-tab${tab === id ? ' is-active' : ''}`} onClick={() => onTab(id)}>
      <span className="line-tab-icon">{icon}</span>
      {label}
      {mark(state)}
      {dirty && <span className="be-tab-dot" title="Unsaved Changes" aria-label="Unsaved Changes" />}
    </button>
  )
  return (
    <div className="line-tabs be-line-tabs" role="tablist" aria-label="Sections">
      {item('all', <LayoutGrid size={16} />, `All sections (${sections.length})`)}
      <span className="be-tabs-divider" aria-hidden />
      {sections.map((sec) => item(sec.id, icons[sec.id], sec.label, changed.has(sec.id), states?.[sec.id]))}
    </div>
  )
}

