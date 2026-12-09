import { Award, Check, Clock, GraduationCap, Users } from 'lucide-react'
import { ListCard } from '../../../components/ui/ListCard'
import { ErrorBlock, LoadingBlock } from '../../../components/ui/State'
import { DownloadButton, Pager, ReportPage, StatTiles } from '../reportUi'
import { EmployeeFilters } from './components/EmployeeFilters'
import { EmployeeTable } from './components/EmployeeTable'
import { useEmployeeHistory } from './hooks/useEmployeeHistory'
import { recordPath } from './mappers'

/** Reports > Employee Training History: every employee with the totals of their trainings; a row opens the full record. */
export default function EmployeeHistoryPage() {
  const h = useEmployeeHistory()
  const s = h.data?.summary
  const rows = h.data?.items ?? []
  const total = h.data?.total ?? 0
  const period = { dateFrom: h.applied.dateFrom, dateTo: h.applied.dateTo }

  return (
    <ReportPage>
      <StatTiles
        tiles={[
          { label: 'Employees', value: s?.employees ?? 0, hint: 'Matching the filters', icon: <Users size={20} />, tone: 'purple' },
          { label: 'With Training', value: s?.withTraining ?? 0, hint: 'Enrolled at least once', icon: <GraduationCap size={20} />, tone: 'blue' },
          { label: 'Trainings Completed', value: `${s?.completed ?? 0} / ${s?.trainings ?? 0}`, hint: 'Completed of all trainings', icon: <Check size={20} />, tone: 'green' },
          { label: 'Training Hours', value: s?.trainingHours ?? 0, hint: 'Of completed courses', icon: <Clock size={20} />, tone: 'amber' },
          { label: 'Certificates', value: s?.certificates ?? 0, hint: 'Issued and not revoked', icon: <Award size={20} />, tone: 'slate' },
        ]}
      />

      <ListCard className="audit-list wrap-heads">
        <h6 className="visually-hidden">Employee Training History</h6>
        <EmployeeFilters
          draft={h.draft}
          onChange={h.setDraft}
          onApply={h.apply}
          onReset={h.reset}
          options={h.options}
          actions={<DownloadButton format="xlsx" download={h.download} />}
        />

        {h.loading && !h.data ? <LoadingBlock /> : h.error && !h.data ? <ErrorBlock error={h.error} onRetry={h.refetch} /> : (<>
          <EmployeeTable rows={rows} anyFilter={h.anyFilter} linkTo={(r) => recordPath(r.userId, period)} />
          {total > 0 && (
            <Pager
              page={h.data?.page ?? h.page}
              pageSize={h.data?.pageSize ?? h.pageSize}
              total={total}
              shown={rows.length}
              onPage={h.setPage}
              onPageSize={h.setPageSize}
            />
          )}
        </>)}
      </ListCard>
    </ReportPage>
  )
}
