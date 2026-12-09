import { useState } from 'react'
import { Table } from 'antd'
import { Building2, CircleCheck, Clock, GraduationCap, Hourglass, Users } from 'lucide-react'
import { groupTrainingReport } from '../../api/reports'
import { ListCard } from '../../components/ui/ListCard'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { PillToolbar } from '../../components/ui/Toolbar'
import { TruncatedText } from '../../components/ui/TruncatedText'
import { useQuery } from '../../hooks/useQuery'
import { useUrlFilters } from '../../hooks/useUrlFilters'
import { ContentTable } from '../learning-management/content/ContentTable'
import { countCell, ExportButton, matches, PeriodFilter, ReportCount, ReportPage, RowLink, StatTiles } from './reportUi'

/** Group-wise Training Data: one row per unit / location with a TOTAL row, each row drilling into who completed / is pending. */
export default function GroupTrainingPage() {
  const { values, set } = useUrlFilters({ dateFrom: '', dateTo: '' })
  const { data, loading, error, refetch } = useQuery((signal) => groupTrainingReport(values, signal), JSON.stringify(values))
  const [term, setTerm] = useState('')

  if (loading && !data) return <LoadingBlock />
  if (error && !data) return <ErrorBlock error={error} onRetry={refetch} />
  const rows = data?.items ?? []
  const totals = data?.totals
  const visible = rows.filter((r) => matches([r.location], term))
  const drill = (location: string, view: 'completed' | 'pending') => {
    const q = new URLSearchParams({ dim: 'location', key: location, view })
    if (values.dateFrom) q.set('dateFrom', values.dateFrom)
    if (values.dateTo) q.set('dateTo', values.dateTo)
    return `/reports/training-participation?${q}`
  }

  return (
    <ReportPage>
      <StatTiles
        tiles={[
          { label: 'Units / Locations', value: rows.length, hint: 'With active employees', icon: <Building2 size={20} />, tone: 'purple' },
          { label: 'Employees', value: totals?.employees ?? 0, hint: 'Active employees', icon: <Users size={20} />, tone: 'blue' },
          { label: 'Participants', value: totals?.participants ?? 0, hint: 'Completed a course', icon: <GraduationCap size={20} />, tone: 'green' },
          { label: 'Total Training Hours', value: totals?.totalTrainingHours ?? 0, hint: 'Across completed courses', icon: <Clock size={20} />, tone: 'amber' },
          { label: 'Pending Participants', value: totals?.pendingParticipants ?? 0, hint: 'Not completed any course', icon: <Hourglass size={20} />, tone: 'red' },
        ]}
      />

      <ListCard className="audit-list wrap-heads report-rows">
        <h6 className="visually-hidden">Location-Wise Training</h6>
        <PillToolbar
          query={term}
          onQueryChange={setTerm}
          searchPlaceholder="Search locations..."
          searchLabel="Search locations..."
          extra={
            <div className="audit-toolbar-extra d-flex align-items-center gap-2">
              <PeriodFilter applied={values} onApply={(p) => set(p)} />
              <ExportButton report="groupTraining" format="xlsx" filters={values} />
            </div>
          }
        />
        <ContentTable
          rowKey="location"
          dataSource={visible}
          pagination={false}
          scroll={{ x: 1000 }}
          locale={{ emptyText: rows.length === 0 ? 'No active employees found — nothing to summarise yet.' : 'No locations match your search — try a different term.' }}
          columns={[
            { title: 'Unit / Location', width: '12%', dataIndex: 'location', render: (v: string) => <TruncatedText>{v}</TruncatedText> },
            { title: 'Employees', width: '8%', className: 'col-center', dataIndex: 'employees', render: countCell },
            { title: 'E-learning Sessions', width: '14%', className: 'col-center', dataIndex: 'elearningSessions', render: countCell },
            { title: 'Participants', width: '10%', className: 'col-center', dataIndex: 'participants', render: (v: number) => <ReportCount value={v} tone="green" /> },
            { title: 'Total Training Hours', width: '15%', className: 'col-center', dataIndex: 'totalTrainingHours', render: countCell },
            { title: 'Male', width: '5%', className: 'col-center', dataIndex: 'male', render: countCell },
            { title: 'Female', width: '7%', className: 'col-center', dataIndex: 'female', render: countCell },
            { title: 'Pending Participants', width: '15%', className: 'col-center', dataIndex: 'pendingParticipants', render: (v: number) => <ReportCount value={v} tone="red" /> },
            {
              title: 'Actions', key: 'actions',
              render: (_, r) => (
                <div className="d-inline-flex gap-2">
                  <RowLink title="View Completed" ariaLabel={`View completed in ${r.location}`} to={drill(r.location, 'completed')} icon={<CircleCheck size={15} />} />
                  <RowLink title="View Pending" ariaLabel={`View pending in ${r.location}`} to={drill(r.location, 'pending')} icon={<Hourglass size={15} />} />
                </div>
              ),
            },
          ]}
          summary={() => (rows.length > 0 && totals ? (
            <Table.Summary.Row className="report-total">
              <Table.Summary.Cell index={0}>{totals.location}</Table.Summary.Cell>
              <Table.Summary.Cell index={1} align="center">{totals.employees}</Table.Summary.Cell>
              <Table.Summary.Cell index={2} align="center">{totals.elearningSessions}</Table.Summary.Cell>
              <Table.Summary.Cell index={3} align="center">{totals.participants}</Table.Summary.Cell>
              <Table.Summary.Cell index={4} align="center">{totals.totalTrainingHours}</Table.Summary.Cell>
              <Table.Summary.Cell index={5} align="center">{totals.male}</Table.Summary.Cell>
              <Table.Summary.Cell index={6} align="center">{totals.female}</Table.Summary.Cell>
              <Table.Summary.Cell index={7} align="center">{totals.pendingParticipants}</Table.Summary.Cell>
              <Table.Summary.Cell index={8} />
            </Table.Summary.Row>
          ) : null)}
        />
        <p className="table-note">
          <strong>Participants</strong> = employees who have completed at least one e-learning course.{' '}
          <strong>E-learning sessions</strong> = distinct courses the location's employees are enrolled in.{' '}
          <strong>Total Training Hours</strong> = sum of course duration across completed enrollments.{' '}
          <strong>Male / Female</strong> = gender split of Participants.{' '}
          <strong>Pending Participants</strong> = active employees who have not completed any course.
        </p>
      </ListCard>
    </ReportPage>
  )
}
