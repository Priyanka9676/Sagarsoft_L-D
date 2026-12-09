import { DatePicker } from 'antd'
import dayjs from 'dayjs'

const DATE_FMT = 'YYYY-MM-DD'

/** The "90 days" chip and date range with presets of the platform's Audit Logs toolbar. No dates means no date filter. */
export function DateRangeFilter({ dateFrom, dateTo, onChange }: { dateFrom: string; dateTo: string; onChange: (range: { dateFrom: string; dateTo: string }) => void }) {
  const from = dateFrom ? dayjs(dateFrom) : null
  const to = dateTo ? dayjs(dateTo) : null
  const spanDays = from && to ? to.diff(from, 'day') + 1 : null // both end days count
  return (
    <>
      {spanDays !== null && (
        <span className="audit-duration">
          {spanDays} {spanDays === 1 ? 'day' : 'days'}
        </span>
      )}
      <DatePicker.RangePicker
        aria-label="Date Range"
        allowEmpty
        value={[from, to]}
        format="DD MMM YYYY"
        presets={[
          { label: 'Last 7 Days', value: [dayjs().subtract(6, 'day'), dayjs()] },
          { label: 'Last 30 Days', value: [dayjs().subtract(29, 'day'), dayjs()] },
          { label: 'Last 90 Days', value: [dayjs().subtract(89, 'day'), dayjs()] },
          { label: 'Last 12 Months', value: [dayjs().subtract(12, 'month'), dayjs()] },
        ]}
        onChange={(v) => onChange({ dateFrom: v?.[0]?.format(DATE_FMT) ?? '', dateTo: v?.[1]?.format(DATE_FMT) ?? '' })}
      />
    </>
  )
}
