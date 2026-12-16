import { useState } from 'react'
import { Button, Dropdown, Tag, Tooltip } from 'antd'
import { Select } from '../../../components/ui/Select'
import { BellRing, CheckCircle2, Download, Mail, MailX, RotateCw, SkipForward } from 'lucide-react'
import { exportNotificationLogs, getNotificationLogSummary, listNotificationLogs, resendNotification } from '../../../api/notifications'
import type { NotificationLogItem } from '../../../api/types'
import { useAuth } from '../../../auth/AuthContext'
import { P } from '../../../auth/privileges'
import { DateRangeFilter } from '../../../components/ui/DateRangeFilter'
import { ListCard } from '../../../components/ui/ListCard'
import { StatCard, StatGrid } from '../../../components/ui/StatCard'
import { ErrorBlock, LoadingBlock } from '../../../components/ui/State'
import { StatusBadge } from '../../../components/ui/StatusBadge'
import { PillToolbar, SearchInput } from '../../../components/ui/Toolbar'
import { useNotify } from '../../../hooks/useNotify'
import { useQuery } from '../../../hooks/useQuery'
import { PAGE_SIZES, useSearchText, useUrlFilters } from '../../../hooks/useUrlFilters'
import { ContentTable } from '../../learning-management/content/ContentTable'
import { fmtDateTime } from '../../../utils/dates'

const FILTERS = ['All', 'Sent', 'Pending', 'Failed', 'No Recipient', 'Not Configured'] as const
const STATUS_OF: Record<(typeof FILTERS)[number], string> = {
  All: '',
  Sent: 'sent',
  Pending: 'pending',
  Failed: 'failed',
  'No Recipient': 'skipped_no_recipient',
  'Not Configured': 'skipped_not_configured',
}
const CHANNELS = [
  { value: '', label: 'All channels' },
  { value: 'email', label: 'E-mail' },
  { value: 'in_app', label: 'In-app' },
]

/**
 * The notification history: every notification sent, one row per recipient and channel - recipient, type, sent date and
 * delivery status (and for in-app ones whether it was read). Summary cards, filters, export, and resending a failed e-mail
 * (offered only while e-mail notifications are on).
 */
export default function NotificationLogPage() {
  const { values, set, page, pageSize } = useUrlFilters({ q: '', eventType: '', status: '', channel: '', dateFrom: '', dateTo: '' })
  const filters = { ...values }
  const query = { ...filters, page, pageSize }
  const { data, loading, error, refetch } = useQuery((signal) => listNotificationLogs(query, signal), JSON.stringify(query))
  const summary = useQuery((signal) => getNotificationLogSummary(filters, signal), JSON.stringify(filters))
  const [text, setText] = useSearchText(values.q, (q) => set({ q }))
  const activeFilter = FILTERS.find((f) => STATUS_OF[f] === values.status) ?? 'All'
  const canResend = useAuth().has(P.templateManage)
  const notify = useNotify()
  const [resending, setResending] = useState<number | null>(null)

  const resend = async (row: NotificationLogItem) => {
    setResending(row.id)
    try {
      await resendNotification(row.id)
      notify.success('E-mail queued again', 'It is sent in the background; refresh to see the result.')
      refetch()
      summary.refetch()
    } catch (e) {
      notify.error(e, 'Could not resend')
    } finally {
      setResending(null)
    }
  }

  const exportAs = async (format: 'xlsx' | 'csv') => {
    try {
      await exportNotificationLogs(filters, format)
    } catch (e) {
      notify.error(e, 'Export failed')
    }
  }

  const s = summary.data
  return (
    <>
      <StatGrid>
        <StatCard icon={<BellRing size={22} />} label="Notifications" value={s?.total} hint="One per recipient and channel" />
        <StatCard icon={<CheckCircle2 size={22} />} tone="green" label="Delivered" value={s?.sent} hint={s ? `${s.pending} pending` : undefined} />
        <StatCard icon={<MailX size={22} />} tone="red" label="Failed" value={s?.failed} />
        <StatCard icon={<SkipForward size={22} />} tone="slate" label="Skipped" value={s?.skipped} hint="No e-mail address, or no mail account connected" />
        <StatCard icon={<Mail size={22} />} tone="blue" label="In-app read" value={s && `${s.inAppRead} / ${s.inAppRead + s.inAppUnread}`} />
      </StatGrid>
      <ListCard className="audit-list">
        <PillToolbar
          query={text}
          onQueryChange={setText}
          searchPlaceholder="Search recipient, e-mail or subject"
          filters={FILTERS}
          activeFilter={activeFilter}
          onFilterChange={(f) => set({ status: STATUS_OF[f] })}
          filterLabel="Filter by Status"
          extra={
            <div className="audit-toolbar-extra d-flex align-items-center gap-2 flex-wrap">
              <Select aria-label="Channel" style={{ width: 140 }} value={values.channel} options={CHANNELS} onChange={(channel) => set({ channel })} />
              <SearchInput value={values.eventType} onChange={(eventType) => set({ eventType })} placeholder="Event type" label="Event Type" />
              <DateRangeFilter dateFrom={values.dateFrom} dateTo={values.dateTo} onChange={set} />
              <Dropdown
                menu={{ items: [{ key: 'xlsx', label: 'Excel (.xlsx)' }, { key: 'csv', label: 'CSV (.csv)' }], onClick: ({ key }) => exportAs(key as 'xlsx' | 'csv') }}
              >
                <Button icon={<Download size={16} />}>Export</Button>
              </Dropdown>
            </div>
          }
        />
        {loading && !data ? (
          <LoadingBlock />
        ) : error && !data ? (
          <ErrorBlock error={error} onRetry={refetch} />
        ) : (
          <ContentTable<NotificationLogItem>
            rowKey="id"
            dataSource={data?.items ?? []}
            loading={loading}
            locale={{ emptyText: 'No notifications match these filters.' }}
            pagination={{
              current: data?.page ?? page,
              pageSize: data?.pageSize ?? pageSize,
              total: data?.total ?? 0,
              showSizeChanger: true,
              pageSizeOptions: PAGE_SIZES.map(String),
              onChange: (p, sz) => set({ page: String(p), pageSize: String(sz) }),
              showTotal: (total, [from, to]) => (total === 0 ? '0 items' : `Showing ${from}–${to} of ${total} ${total === 1 ? 'item' : 'items'}`),
            }}
            columns={[
              { title: 'When', width: 180, dataIndex: 'createdAt', render: (v: string) => <span className="text-nowrap tenant-muted">{fmtDateTime(v)}</span> },
              { title: 'Notification', width: 190, dataIndex: 'eventType', render: (v: string, r) => r.eventName ?? v },
              {
                title: 'Channel', width: 100, dataIndex: 'channel',
                render: (c?: string) => (c === 'in_app' ? <Tag color="purple">In-app</Tag> : <Tag color="blue">E-mail</Tag>),
              },
              {
                title: 'Recipient', width: 240, dataIndex: 'recipient',
                render: (v: string | null | undefined, r) => (
                  <div className="min-w-0">
                    <div>{r.recipientName ?? v}</div>
                    {r.channel !== 'in_app' && r.recipientName && v && v !== r.recipientName && <small className="tenant-muted">{v}</small>}
                  </div>
                ),
              },
              { title: 'Subject / Title', dataIndex: 'subject', render: (v?: string | null) => <span className="audit-details">{v}</span> },
              {
                title: 'Status', width: 210, dataIndex: 'status',
                render: (v: string, r) => (
                  <div className="d-flex align-items-center gap-1 flex-wrap">
                    {r.errorMessage ? <Tooltip title={r.errorMessage}><span><StatusBadge status={v} /></span></Tooltip> : <StatusBadge status={v} />}
                    {r.channel === 'in_app' && v === 'sent' && (
                      r.readAt
                        ? <Tooltip title={`Read ${fmtDateTime(r.readAt)}`}><Tag color="green">Read</Tag></Tooltip>
                        : <Tag>Unread</Tag>
                    )}
                    {canResend && r.canResend && (
                      <Tooltip title="Send this e-mail again">
                        <Button size="small" type="text" aria-label={`Resend to ${r.recipientName ?? r.recipient ?? ''}`}
                          icon={<RotateCw size={14} />} loading={resending === r.id} onClick={() => resend(r)} />
                      </Tooltip>
                    )}
                  </div>
                ),
              },
            ]}
          />
        )}
      </ListCard>
    </>
  )
}
