import { Tag } from 'antd'
import { Select } from '../../../components/ui/Select'
import { Plus } from 'lucide-react'
import { REMINDER_CHOICES, dayLabel } from './meta'

interface Props {
  value?: number[]
  onChange?: (days: number[]) => void
  max: number
  maxDays: number
  target: string
  disabled?: boolean
}

/**
 * Reminder days as a timeline counting down to `target` (e.g. "Due date"): one marker per reminder, chips to remove
 * them, and a picker to add one. A form control: `value` / `onChange` (days, largest first).
 */
export function ReminderEditor({ value = [], onChange, max, maxDays, target, disabled }: Props) {
  const days = [...value].sort((a, b) => b - a)
  const scale = Math.max(7, ...days)
  const set = (next: number[]) => onChange?.([...new Set(next)].sort((a, b) => b - a))
  const choices = REMINDER_CHOICES.filter((d) => d <= maxDays && !days.includes(d))

  return (
    <div className={`ns-reminders${disabled ? ' is-disabled' : ''}`}>
      <div className="ns-timeline" role="img" aria-label={`Reminders: ${days.map(dayLabel).join(', ') || 'none'}, then ${target.toLowerCase()}`}>
        <div className="ns-timeline-track" />
        {days.map((d) => (
          <div key={d} className="ns-timeline-mark" style={{ left: `${(1 - d / scale) * 100}%` }}>
            <span className="ns-timeline-dot" />
            <span className="ns-timeline-label">{d === 0 ? 'Day' : `${d}d`}</span>
          </div>
        ))}
        <div className="ns-timeline-end" style={{ left: '100%' }}>
          <span className="ns-timeline-flag" />
          <span className="ns-timeline-label is-end">{target}</span>
        </div>
      </div>

      <div className="d-flex flex-wrap align-items-center gap-2 mt-3">
        {days.map((d) => (
          <Tag
            key={d}
            className="ns-day-chip"
            closable={!disabled && days.length > 1}
            onClose={(e) => { e.preventDefault(); set(days.filter((x) => x !== d)) }}
            closeIcon={<span aria-label={`Remove ${dayLabel(d)}`}>×</span>}
          >
            {dayLabel(d)}
          </Tag>
        ))}
        {days.length < max && (
          <Select<number>
            aria-label="Add a reminder"
            size="small"
            className="ns-day-add"
            placeholder={<span className="d-inline-flex align-items-center gap-1"><Plus size={13} /> Add reminder</span>}
            value={null as unknown as number}
            disabled={disabled || !choices.length}
            options={choices.map((d) => ({ value: d, label: dayLabel(d) }))}
            onChange={(d) => set([...days, d])}
            popupMatchSelectWidth={false}
          />
        )}
      </div>
      <p className="ns-help">Up to {max} reminders. Each one is sent once per learner, on that day.</p>
    </div>
  )
}
