import type { EmployeePolicy } from '../../../../api/types'
import { Badge } from '../../../../components/ui/Badge'
import { TruncatedText } from '../../../../components/ui/TruncatedText'
import { ContentTable } from '../../../learning-management/content/ContentTable'
import { fmtDate } from '../../reportUi'

/** The published policies that apply to the employee, and when they read and acknowledged each. */
export function PolicyTable({ rows }: { rows: EmployeePolicy[] }) {
  return (
    <ContentTable<EmployeePolicy>
      rowKey={(p) => `${p.policyNumber}-${p.versionNumber}`}
      dataSource={rows}
      pagination={false}
      scroll={{ x: 820 }}
      locale={{ emptyText: 'No published policy applies to this employee.' }}
      columns={[
        {
          title: 'Policy', key: 'policy',
          render: (_, p) => (
            <>
              <TruncatedText>{p.policyName}</TruncatedText>
              <TruncatedText className="tenant-muted">{[p.policyNumber, p.category].filter(Boolean).join(' · ')}</TruncatedText>
            </>
          ),
        },
        { title: 'Version', className: 'col-center', width: 90, dataIndex: 'versionNumber' },
        { title: 'Mandatory', className: 'col-center', width: 110, dataIndex: 'isMandatory', render: (v: boolean) => (v ? <Badge tone="red">Mandatory</Badge> : <span className="tenant-muted">Optional</span>) },
        { title: 'Viewed', width: 120, dataIndex: 'viewedAt', render: (v?: string | null) => <span className="tenant-muted">{fmtDate(v)}</span> },
        {
          title: 'Acknowledged', className: 'col-center', width: 150, dataIndex: 'acknowledgedAt',
          render: (v?: string | null) => (v
            ? <span className="tenant-status is-green"><span className="dot" />{fmtDate(v)}</span>
            : <span className="tenant-status is-amber"><span className="dot" />Pending</span>),
        },
      ]}
    />
  )
}
