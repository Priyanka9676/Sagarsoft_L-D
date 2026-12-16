import { Button, Tag, Tooltip } from 'antd'
import { ArrowRight, ListChecks, RefreshCw } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { getNotificationLogSummary, listNotificationLogs } from '../../api/notifications'
import type { NotificationLogItem } from '../../api/types'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { StatusBadge } from '../../components/ui/StatusBadge'
import { useQuery } from '../../hooks/useQuery'
import { fmtDateTime } from '../../utils/dates'
import { ContentTable } from '../learning-management/content/ContentTable'

const EMAILS = { channel: 'email' }

/** The latest notification e-mails and how they ended; the whole history is on the Notification Log page. */
export default function EmailLogCard() {
  const navigate = useNavigate()
  const log = useQuery((signal) => listNotificationLogs({ ...EMAILS, page: 1, pageSize: 5 }, signal), 'email-log-recent')
  const summary = useQuery((signal) => getNotificationLogSummary(EMAILS, signal), 'email-log-summary')
  const s = summary.data
  const reload = () => {
    log.refetch()
    summary.refetch()
  }

  return (
    <section className="es-card es-log">
      <header>
        <h3><ListChecks size={16} />Notification Log</h3>
        {s && (
          <div className="es-counts">
            <Tag color="green">{s.sent} sent</Tag>
            <Tag color="gold">{s.pending} pending</Tag>
            <Tag color="red">{s.failed} failed</Tag>
            <Tag>{s.skipped} skipped</Tag>
          </div>
        )}
        <Button size="small" icon={<RefreshCw size={13} />} loading={log.loading} onClick={reload}>Refresh</Button>
        <Button size="small" type="link" onClick={() => navigate('/admin/notification-log')}>
          View full log <ArrowRight size={13} />
        </Button>
      </header>
      {log.loading && !log.data ? (
        <LoadingBlock />
      ) : log.error && !log.data ? (
        <ErrorBlock error={log.error} onRetry={reload} />
      ) : (
        <ContentTable<NotificationLogItem>
          rowKey="id"
          dataSource={log.data?.items ?? []}
          pagination={false}
          locale={{ emptyText: 'No emails yet. Send a test email to see it here.' }}
          columns={[
            { title: 'When', width: 180, dataIndex: 'createdAt', render: (v: string) => <span className="text-nowrap tenant-muted">{fmtDateTime(v)}</span> },
            { title: 'Notification', width: 200, dataIndex: 'eventType', render: (v: string, r) => r.eventName ?? v },
            { title: 'Recipient', width: 240, dataIndex: 'recipient', render: (v: string | null | undefined, r) => r.recipientName ?? v },
            { title: 'Subject', dataIndex: 'subject' },
            {
              title: 'Status', width: 190, dataIndex: 'status',
              render: (v: string, r) =>
                r.errorMessage ? <Tooltip title={r.errorMessage}><span><StatusBadge status={v} /></span></Tooltip> : <StatusBadge status={v} />,
            },
          ]}
        />
      )}
    </section>
  )
}
