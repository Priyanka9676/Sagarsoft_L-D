import { useMemo, useState } from 'react'
import { Select } from '../../components/ui/Select'
import { CheckCircle2, Clock, Users } from 'lucide-react'
import { asItems } from '../../api/client'
import { listCourses, listEnrollments } from '../../api/learning'
import type { Enrollment, EnrollmentSummary } from '../../api/types'
import { ListCard } from '../../components/ui/ListCard'
import { StatCard, StatGrid } from '../../components/ui/StatCard'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { PillToolbar } from '../../components/ui/Toolbar'
import { TruncatedText } from '../../components/ui/TruncatedText'
import { useQuery } from '../../hooks/useQuery'
import { useUrlFilters } from '../../hooks/useUrlFilters'
import { Pager } from '../reports/reportUi'
import { CountSegmented, StatusPill, UsageCell, type PillTone } from './adminParts'
import { ContentTable } from './content/ContentTable'

const STATUS: Record<string, { tone: PillTone; label: string }> = {
  enrolled: { tone: 'grey', label: 'Not Started' },
  in_progress: { tone: 'blue', label: 'In Progress' },
  completed: { tone: 'green', label: 'Completed' },
  expired: { tone: 'red', label: 'Expired' },
}


export function EnrollmentsTab({ summary }: { summary?: EnrollmentSummary }) {
  const { values, set, page, pageSize } = useUrlFilters({ courseId: '', status: '' })
  const query = { courseId: values.courseId, status: values.status, page, pageSize }
  const { data, loading, error, refetch } = useQuery((signal) => listEnrollments(query, signal), JSON.stringify(query))
  const courses = useQuery(listCourses, 'courses')
  const [search, setSearch] = useState('')
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return (data?.items ?? []).filter((e) => !q || (e.employeeName ?? '').toLowerCase().includes(q))
  }, [data, search])

  return (
    <>
      {/* the KPIs come from the enrollment summary read by LmsAdminPage (a placeholder until it has loaded, never a made-up 0) */}
      <StatGrid>
        <StatCard icon={<Users size={20} />} label="Enrollments" value={summary?.totalEnrollments} tone="purple" />
        <StatCard icon={<Clock size={20} />} label="In Progress" value={summary?.totalInProgress} tone="blue" />
        <StatCard icon={<CheckCircle2 size={20} />} label="Completed" value={summary?.totalCompleted} tone="green" />
      </StatGrid>
      <ListCard className="audit-list wrap-heads">
        <PillToolbar
          query={search}
          onQueryChange={setSearch}
          searchPlaceholder="Search learner"
          searchLabel="Search Learners"
          extra={
            <Select
              size="small"
              aria-label="Filter by Course"
              showSearch
              optionFilterProp="label"
              style={{ width: 170 }}
              value={values.courseId}
              onChange={(v) => set({ courseId: v })}
              options={[{ value: '', label: 'All Courses' }, ...asItems(courses.data).map((c) => ({ value: String(c.id), label: c.name }))]}
            />
          }
        >
          <CountSegmented
            label="Filter by Status"
            value={values.status}
            onChange={(v) => set({ status: v })}
            options={[
              { value: '', label: 'All', count: summary?.totalEnrollments ?? null },
              { value: 'enrolled', label: 'Not Started', count: summary?.totalEnrolled ?? null },
              { value: 'in_progress', label: 'In Progress', count: summary?.totalInProgress ?? null },
              { value: 'completed', label: 'Completed', count: summary?.totalCompleted ?? null },
            ]}
          />
        </PillToolbar>
        {loading && !data ? <LoadingBlock /> : error && !data ? <ErrorBlock error={error} onRetry={refetch} /> : (
          <>
            <div className="report-split">
              <div className="report-split-table">
                <ContentTable<Enrollment>
                  rowKey="id"
                  dataSource={rows}
                  loading={loading}
                  locale={{ emptyText: 'No enrollments match these filters.' }}
                  pagination={false}
                  scroll={{ x: 860 }}
                  columns={[
                    { title: 'Learner', width: '20%', dataIndex: 'employeeName', render: (v?: string) => <TruncatedText>{v}</TruncatedText> },
                    { title: 'Course', width: '28%', dataIndex: 'courseName', render: (v: string) => <TruncatedText>{v}</TruncatedText> },
                    { title: 'Status', width: '14%', className: 'col-center', dataIndex: 'status', render: (s: string) => <StatusPill tone={STATUS[s]?.tone ?? 'grey'}>{STATUS[s]?.label ?? s}</StatusPill> },
                    { title: 'Progress', width: '16%', className: 'col-center', dataIndex: 'progressPct', render: (v: number) => <UsageCell pct={v} /> },
                  ]}
                />
              </div>
            </div>
            <Pager
              page={data?.page ?? page}
              pageSize={data?.pageSize ?? pageSize}
              total={data?.total ?? 0}
              shown={rows.length}
              onPage={(p) => set({ page: String(p) })}
              onPageSize={(s) => set({ pageSize: String(s) })}
            />
          </>
        )}
      </ListCard>
    </>
  )
}
