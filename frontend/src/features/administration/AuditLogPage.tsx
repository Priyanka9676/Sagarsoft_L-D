import { useState } from 'react'
import { Button } from 'antd'
import { Select } from '../../components/ui/Select'
import { Download } from 'lucide-react'
import { exportAuditLog, listAuditLog, type AuditEntry } from '../../api/platform'
import { DateRangeFilter } from '../../components/ui/DateRangeFilter'
import { ListCard } from '../../components/ui/ListCard'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { PillToolbar } from '../../components/ui/Toolbar'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { PAGE_SIZES, useSearchText, useUrlFilters } from '../../hooks/useUrlFilters'
import { ContentTable } from '../learning-management/content/ContentTable'
import { fmtDateTime } from '../../utils/dates'

const words = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())

/** {"name":"Safety","changed":["code"]} as "Name: Safety; Changed: code" */
function detailsText(details: AuditEntry['details']): string {
  if (!details) return ''
  const value = (v: unknown): string =>
    Array.isArray(v) ? v.map(value).join(', ') : v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k} ${value(x)}`).join(', ') : String(v ?? '')
  return Object.entries(details).map(([k, v]) => `${words(k)}: ${value(v)}`).join('; ')
}

/** What was done in the application, by whom and when. */
export default function AuditLogPage() {
  const { values, set, page, pageSize } = useUrlFilters({ q: '', entityType: '', dateFrom: '', dateTo: '' })
  const query = { ...values, page, pageSize }
  const { data, loading, error, refetch } = useQuery((signal) => listAuditLog(query, signal), JSON.stringify(query))
  const [text, setText] = useSearchText(values.q, (q) => set({ q }))
  const [exporting, setExporting] = useState(false)
  const notify = useNotify()

  const download = async () => {
    setExporting(true)
    try {
      await exportAuditLog(values)
    } catch (e) {
      notify.error(e, 'Could Not Export')
    } finally {
      setExporting(false)
    }
  }

  return (
    <ListCard className="audit-list">
      <PillToolbar
        query={text}
        onQueryChange={setText}
        searchPlaceholder="Search action or person"
        extra={
          <div className="audit-toolbar-extra d-flex align-items-center gap-2">
            <Select
              aria-label="Area"
              allowClear
              placeholder="All areas"
              style={{ width: 190 }}
              value={values.entityType || undefined}
              onChange={(v?: string) => set({ entityType: v ?? '' })}
              options={(data?.entityTypes ?? []).map((t) => ({ value: t, label: words(t) }))}
            />
            <DateRangeFilter dateFrom={values.dateFrom} dateTo={values.dateTo} onChange={set} />
            <Button icon={<Download size={15} />} loading={exporting} onClick={download}>Export</Button>
          </div>
        }
      />
      {loading && !data ? (
        <LoadingBlock />
      ) : error && !data ? (
        <ErrorBlock error={error} onRetry={refetch} />
      ) : (
        <ContentTable<AuditEntry>
          rowKey="id"
          dataSource={data?.items ?? []}
          loading={loading}
          locale={{ emptyText: 'No entries match these filters.' }}
          pagination={{
            current: data?.page ?? page,
            pageSize: data?.pageSize ?? pageSize,
            total: data?.total ?? 0,
            showSizeChanger: true,
            pageSizeOptions: PAGE_SIZES.map(String),
            onChange: (p, s) => set({ page: String(p), pageSize: String(s) }),
            showTotal: (total, [from, to]) => (total === 0 ? '0 items' : `Showing ${from}–${to} of ${total} ${total === 1 ? 'item' : 'items'}`),
          }}
          columns={[
            { title: 'When', width: 200, dataIndex: 'createdAt', render: (v: string) => <span className="text-nowrap tenant-muted">{fmtDateTime(v)}</span> },
            { title: 'Action', width: 220, dataIndex: 'action', render: words },
            { title: 'Area', width: 160, dataIndex: 'entityType', render: (v: string | null) => (v ? words(v) : '') },
            { title: 'Performed By', width: 180, dataIndex: 'performedBy' },
            { title: 'Outcome', width: 120, dataIndex: 'outcome', render: (v: string) => <StatusBadge status={v} /> },
            { title: 'Details', dataIndex: 'details', render: (v: AuditEntry['details']) => <span className="audit-details">{detailsText(v)}</span> },
            { title: 'IP Address', width: 140, dataIndex: 'ipAddress' },
          ]}
        />
      )}
    </ListCard>
  )
}
