import { Link } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { useAuth } from '../../../auth/AuthContext'
import { P } from '../../../auth/privileges'
import { ListCard } from '../../../components/ui/ListCard'
import { ErrorBlock, LoadingBlock } from '../../../components/ui/State'
import { DownloadButton, PeriodFilter, ReportPage } from '../reportUi'
import { CertificateTable } from './components/CertificateTable'
import { EmployeeProfileCard } from './components/EmployeeProfileCard'
import { PolicyTable } from './components/PolicyTable'
import { RecordSummary } from './components/RecordSummary'
import { RecordTabs } from './components/RecordTabs'
import { TrainingPreviews } from './components/TrainingPreviews'
import { TrainingTable } from './components/TrainingTable'
import { useEmployeeRecord } from './hooks/useEmployeeRecord'
import { LIST_PATH, TRAINING_FILTERS } from './mappers'

function BackLink() {
  return (
    <Link to={LIST_PATH} className="report-back-link text-decoration-none d-inline-flex align-items-center gap-1 mb-3">
      <ArrowLeft size={16} /> Employee Training History
    </Link>
  )
}

/** One employee's complete learning record: who they are, the figures, then their trainings, certificates and policy
 *  acknowledgements in tabs. The period narrows the trainings; the export is this same record as an Excel file.
 *  `self`: My Training History, the signed-in employee's own record - no way to the organisation's list, the export
 *  without a report privilege, and no question-by-question score report (it shows the correct answers). */
export default function EmployeeRecordPage({ self = false }: { self?: boolean }) {
  const r = useEmployeeRecord(self)
  const { user, has } = useAuth()
  const back = self ? null : <BackLink />

  if (!r.valid) return <ReportPage>{back}<ErrorBlock message="Employee not found." /></ReportPage>
  if (r.loading && !r.data) return <ReportPage>{back}<LoadingBlock /></ReportPage>
  if (r.error && !r.data) return <ReportPage>{back}<ErrorBlock error={r.error} onRetry={r.refetch} /></ReportPage>
  if (!r.data) return null

  const { employee, summary: s, trainings, policies } = r.data
  const filterLabel = TRAINING_FILTERS.find((f) => f.value === r.show)!.label.toLowerCase()
  return (
    <ReportPage>
      {back}
      <EmployeeProfileCard
        employee={employee}
        actions={<>
          <PeriodFilter applied={r.period} onApply={r.setPeriod} submitLabel="Apply" />
          <DownloadButton format="xlsx" download={r.download} label={self ? 'Export My History' : 'Export Record'} own={self} />
        </>}
      />

      <RecordSummary summary={s} onCertificates={() => r.setTab('certificates')} onOverdue={r.showOverdue} />

      <ListCard className="audit-list erd-records">
        <RecordTabs
          tab={r.tab}
          onTab={r.setTab}
          counts={{ trainings: trainings.length, certificates: r.certificates.length, policies: `${s.policiesAcknowledged} of ${s.policies}` }}
          policies={policies != null}
          show={r.show}
          onShow={r.setShow}
          filterCounts={r.counts}
        />
        {r.tab === 'trainings' && (
          <TrainingTable
            rows={r.shownTrainings}
            emptyText={trainings.length ? `No ${filterLabel} trainings.` : 'No trainings in this period.'}
            onPreview={r.setPreview}
            scoreReports={!self}
            canContinue={has(P.learningLaunch) && (self || employee.userId === user?.id)}
          />
        )}
        {r.tab === 'certificates' && <CertificateTable rows={r.certificates} onPreview={r.setPreview} />}
        {r.tab === 'policies' && policies && <PolicyTable rows={policies} />}
      </ListCard>

      <TrainingPreviews preview={r.preview} onClose={() => r.setPreview(null)} />
    </ReportPage>
  )
}
