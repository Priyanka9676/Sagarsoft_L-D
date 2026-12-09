import { Award } from 'lucide-react'
import type { EmployeeTraining } from '../../../../api/types'
import { IconButton } from '../../../../components/ui/IconButton'
import { TruncatedText } from '../../../../components/ui/TruncatedText'
import { ContentTable } from '../../../learning-management/content/ContentTable'
import { fmtDate } from '../../reportUi'
import { scoreText } from '../mappers'
import type { TrainingPreview } from '../types'

/** The certificates the employee earned (the trainings that have one): number, dates, whether it is still valid. */
export function CertificateTable({ rows, onPreview }: { rows: EmployeeTraining[]; onPreview: (p: NonNullable<TrainingPreview>) => void }) {
  return (
    <ContentTable<EmployeeTraining>
      rowKey="enrollmentId"
      dataSource={rows}
      pagination={false}
      scroll={{ x: 900 }}
      locale={{ emptyText: 'No certificates earned in this period yet.' }}
      columns={[
        {
          title: 'Course', key: 'course',
          render: (_, t) => (
            <div className="erd-course">
              <TruncatedText className="erd-course-name">{t.courseName}</TruncatedText>
              <TruncatedText className="tenant-muted">{t.courseCode || '-'}</TruncatedText>
            </div>
          ),
        },
        { title: 'Certificate No', width: 220, dataIndex: 'certificateNumber', render: (v: string) => <TruncatedText>{v}</TruncatedText> },
        { title: 'Score', className: 'col-center', width: 90, dataIndex: 'score', render: (v?: number | null) => scoreText(v) ?? <span className="tenant-muted">-</span> },
        { title: 'Issued', width: 130, dataIndex: 'certificateIssuedAt', render: (v?: string | null) => <span className="text-nowrap">{fmtDate(v)}</span> },
        { title: 'Valid Until', width: 130, dataIndex: 'certificateValidUntil', render: (v?: string | null) => <span className="text-nowrap">{v ? fmtDate(v) : 'No expiry'}</span> },
        {
          title: 'Validity', className: 'col-center', width: 120, key: 'validity',
          render: (_, t) => (
            <span className={`tenant-status is-${t.certificateExpired ? 'red' : 'green'}`}><span className="dot" />{t.certificateExpired ? 'Expired' : 'Valid'}</span>
          ),
        },
        {
          title: 'Preview', className: 'col-center', width: 90, key: 'preview',
          render: (_, t) => (
            <IconButton tone="amber" icon={<Award size={15} />} title="Preview Certificate" ariaLabel={`Preview the certificate of ${t.courseName}`}
              onClick={() => onPreview({ kind: 'certificate', training: t })} />
          ),
        },
      ]}
    />
  )
}
