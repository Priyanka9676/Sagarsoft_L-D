import type { ReactNode } from 'react'
import { Button } from 'antd'
import { Select } from '../../../../components/ui/Select'
import { Funnel } from 'lucide-react'
import type { EmployeeHistoryFilters } from '../../../../api/types'
import { DateRangeFilter } from '../../../../components/ui/DateRangeFilter'
import { PillToolbar } from '../../../../components/ui/Toolbar'
import { STATE_OPTIONS, type HistoryFilterValues } from '../types'

/** The list's search, period, place and status filters. They edit the draft; Filter applies it, Reset clears it. */
export function EmployeeFilters({ draft, onChange, onApply, onReset, options, actions }: {
  draft: HistoryFilterValues
  onChange: (next: HistoryFilterValues) => void
  onApply: () => void
  onReset: () => void
  options: EmployeeHistoryFilters
  /** the export button, beside the period */
  actions?: ReactNode
}) {
  const choose = (key: keyof HistoryFilterValues) => (value: string) => onChange({ ...draft, [key]: value })
  return (
    <form onSubmit={(e) => { e.preventDefault(); onApply() }}>
      <PillToolbar
        query={draft.q}
        onQueryChange={choose('q')}
        searchPlaceholder="Employee Name, Code or Email"
        searchLabel="Employee Name, Code or Email"
        extra={
          <div className="audit-toolbar-extra d-flex align-items-center gap-2">
            <DateRangeFilter dateFrom={draft.dateFrom} dateTo={draft.dateTo} onChange={(range) => onChange({ ...draft, ...range })} />
            {actions}
          </div>
        }
      />
      <div className="report-filters">
        <Select size="small" aria-label="Location" value={draft.location} onChange={choose('location')}
          options={[{ value: '', label: 'All Locations' }, ...options.locations.map((l) => ({ value: l, label: l }))]} />
        <Select size="small" aria-label="Department" value={draft.department} onChange={choose('department')}
          options={[{ value: '', label: 'All Departments' }, ...options.departments.map((d) => ({ value: d, label: d }))]} />
        <Select size="small" aria-label="Employee Status" value={draft.state} onChange={choose('state')} options={STATE_OPTIONS} />
        <div className="ms-auto d-flex gap-2">
          <Button onClick={onReset}>Reset</Button>
          <Button type="primary" htmlType="submit" icon={<Funnel size={14} />}>Filter</Button>
        </div>
      </div>
    </form>
  )
}
