import { Tag } from 'antd'

const tones: Record<string, { color: string; label?: string }> = {
  completed: { color: 'green', label: 'Completed' },
  passed: { color: 'green' },
  scheduled: { color: 'green', label: 'Scheduled' },
  sent: { color: 'green', label: 'Sent' },
  pending: { color: 'gold', label: 'Pending' },
  resolved: { color: 'green', label: 'Resolved' },
  in_progress: { color: 'blue', label: 'In Progress' },
  enrolled: { color: 'default', label: 'Not Started' },
  open: { color: 'blue', label: 'Open' },
  closed: { color: 'default', label: 'Closed' },
  pending_approval: { color: 'orange', label: 'Pending Approval' },
  rejected: { color: 'red', label: 'Rejected' },
  failed: { color: 'red', label: 'Failed' },
  expired: { color: 'red', label: 'Expired' },
  skipped_no_recipient: { color: 'default', label: 'Skipped (No Recipient)' },
  skipped_not_configured: { color: 'default', label: 'Skipped (Not Configured)' },
  low: { color: 'default', label: 'Low' },
  medium: { color: 'blue', label: 'Medium' },
  high: { color: 'orange', label: 'High' },
  urgent: { color: 'red', label: 'Urgent' },
}

const humanize = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())

export function StatusBadge({ status }: { status: string }) {
  const t = tones[status]
  return <Tag color={t?.color ?? 'default'}>{t?.label ?? humanize(status)}</Tag>
}
