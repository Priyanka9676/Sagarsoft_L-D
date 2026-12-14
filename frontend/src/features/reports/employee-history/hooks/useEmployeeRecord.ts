import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { employeeRecord, exportEmployeeRecord, exportMyTrainingHistory, myTrainingHistory } from '../../../../api/reports'
import { useQuery } from '../../../../hooks/useQuery'
import { useUrlFilters } from '../../../../hooks/useUrlFilters'
import { asRecordTab, asTrainingFilter, TRAINING_FILTERS } from '../mappers'
import type { Period, RecordTab, TrainingFilter, TrainingPreview } from '../types'

/**
 * A training record and what its rows open. `self`: the signed-in employee's own record (My Training History), which
 * the API answers for that employee only; otherwise the employee in the address (the report, for Admin / HR).
 * The period, open tab and quick filter live in the query; only the period goes to the API.
 */
export function useEmployeeRecord(self = false) {
  const { userId } = useParams()
  const id = Number(userId)
  const valid = self || (Number.isInteger(id) && id > 0)
  const { values, set } = useUrlFilters({ dateFrom: '', dateTo: '', tab: 'trainings', show: 'all' })
  const period: Period = { dateFrom: values.dateFrom, dateTo: values.dateTo }
  const record = useQuery(
    (signal) => (self ? myTrainingHistory(period, signal) : employeeRecord(id, period, signal)),
    `${self ? 'my-training-history' : `employee-record:${id}`}:${JSON.stringify(period)}`,
    valid,
  )
  const [preview, setPreview] = useState<TrainingPreview>(null)

  const trainings = record.data?.trainings ?? []
  const show = asTrainingFilter(values.show)
  const counts = Object.fromEntries(TRAINING_FILTERS.map((f) => [f.value, trainings.filter(f.keep).length])) as Record<TrainingFilter, number>
  const keep = TRAINING_FILTERS.find((f) => f.value === show)!.keep

  return {
    ...record,
    valid,
    period,
    setPeriod: (p: Period) => set(p),
    tab: asRecordTab(values.tab, Boolean(record.data?.policies)),
    setTab: (tab: RecordTab) => set({ tab }),
    show,
    setShow: (f: TrainingFilter) => set({ show: f }),
    showOverdue: () => set({ tab: 'trainings', show: 'overdue' }),
    counts,
    shownTrainings: trainings.filter(keep),
    certificates: trainings.filter((t) => t.certificateId != null),
    preview,
    setPreview,
    download: () => (self ? exportMyTrainingHistory('xlsx', period) : exportEmployeeRecord(id, 'xlsx', period)),
  }
}
