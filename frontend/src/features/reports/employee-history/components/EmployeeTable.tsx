import { Link } from 'react-router-dom'
import { History } from 'lucide-react'
import type { EmployeeHistoryRow } from '../../../../api/types'
import { TruncatedText } from '../../../../components/ui/TruncatedText'
import { ContentTable } from '../../../learning-management/content/ContentTable'
import { fmtDate, ReportCount, RowLink } from '../../reportUi'
import { hoursText } from '../mappers'

/** The employees and the totals of their trainings; the name and the row action open the employee's record. */
export function EmployeeTable({ rows, anyFilter, linkTo }: {
  rows: EmployeeHistoryRow[]
  anyFilter: boolean
  linkTo: (row: EmployeeHistoryRow) => string
}) {
  return (
    <ContentTable<EmployeeHistoryRow>
      rowKey="userId"
      dataSource={rows}
      pagination={false}
      scroll={{ x: 1180 }}
      locale={{ emptyText: anyFilter ? 'No employees match these filters — try adjusting your search or clearing a filter.' : 'No employees yet.' }}
      columns={[
        { title: 'Emp Code', width: 110, dataIndex: 'employeeCode', render: (v?: string | null) => v || '-' },
        {
          title: 'Employee', key: 'employee',
          render: (_, r) => (
            <>
              <Link to={linkTo(r)} className="fw-semibold text-decoration-none"><TruncatedText>{r.name}</TruncatedText></Link>
              <TruncatedText className="tenant-muted">{r.email || 'no email'}</TruncatedText>
            </>
          ),
        },
        { title: 'Department', width: 130, dataIndex: 'department', render: (v?: string | null) => <TruncatedText>{v || '-'}</TruncatedText> },
        { title: 'Location', width: 120, dataIndex: 'location', render: (v?: string | null) => <TruncatedText>{v || '-'}</TruncatedText> },
        {
          title: 'Status', className: 'col-center', width: 110, dataIndex: 'isActive',
          render: (active: boolean) => (
            <span className={`tenant-status is-${active ? 'green' : 'slate'}`}><span className="dot" />{active ? 'Active' : 'Inactive'}</span>
          ),
        },
        { title: 'Trainings', className: 'col-center', width: 96, dataIndex: 'trainings', render: (v: number) => <ReportCount value={v} /> },
        { title: 'Completed', className: 'col-center', width: 104, dataIndex: 'completed', render: (v: number) => <ReportCount value={v} tone="green" /> },
        { title: 'In Progress', className: 'col-center', width: 104, dataIndex: 'inProgress', render: (v: number) => <ReportCount value={v} tone="amber" /> },
        { title: 'Completion', className: 'col-center', width: 104, dataIndex: 'completionRate', render: (v: number, r) => (r.trainings ? `${v}%` : <span className="tenant-muted">-</span>) },
        { title: 'Hours', className: 'col-center', width: 84, dataIndex: 'trainingHours', render: (v: number) => (v ? hoursText(v) : <span className="tenant-muted">-</span>) },
        { title: 'Certificates', className: 'col-center', width: 110, dataIndex: 'certificates', render: (v: number) => <ReportCount value={v} /> },
        { title: 'Last Completed', width: 130, dataIndex: 'lastCompletedAt', render: (v?: string | null) => <span className="tenant-muted">{fmtDate(v)}</span> },
        {
          title: 'History', className: 'col-center', width: 84, key: 'open',
          render: (_, r) => <RowLink to={linkTo(r)} title="View Training History" ariaLabel={`View the training history of ${r.name}`} icon={<History size={16} />} />,
        },
      ]}
    />
  )
}
