import { useMemo, useState } from 'react'
import { Tooltip } from 'antd'
import { Pencil, Eye, Layers } from 'lucide-react'
import type { CourseDetail } from '../../../api/types'
import { useAuth } from '../../../auth/AuthContext'
import { P } from '../../../auth/privileges'
import { Badge, type BadgeTone } from '../../../components/ui/Badge'
import { IconButton } from '../../../components/ui/IconButton'
import { ListCard } from '../../../components/ui/ListCard'
import { PillToolbar } from '../../../components/ui/Toolbar'
import { durationLabel } from '../../../utils/duration'
import { ContentModulePreview } from '../ContentCoursePreview'
import { ApprovalBar } from './ApprovalBar'
import { ContentTable } from './ContentTable'
import { CoursePicker } from './CoursePicker'
import { CourseSummary } from './CourseSummary'
import { isLocked } from './courseApproval'
import { moduleKindLabel, moduleTypeIcon } from './courseCover'
import './courseContent.css'
import { ModuleFormModal, type CourseModule } from './ModuleFormModal'
import { useFitRows } from './useFitRows'

const typeTone: Record<string, BadgeTone> = { hybrid: 'purple', text: 'blue', document: 'slate', image: 'green', video: 'amber', scorm: 'red' }
const statusFilters = ['All', 'Active', 'Inactive'] as const

/**
 * Modules of the selected course - the platform's Modules tab: course picker on the left, the course summary and a
 * table that fills the screen on the right. Only courses the tenant created are listed; modules are never deleted.
 */
export function ModulesTab({
  courses, categories, selectedCourseId, onSelectCourse, onChanged,
}: {
  courses: CourseDetail[]
  categories: string[]
  selectedCourseId: number | null
  onSelectCourse: (id: number) => void
  onChanged: () => void
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<(typeof statusFilters)[number]>('All')
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<CourseModule | undefined>(undefined)
  const [previewing, setPreviewing] = useState<CourseModule | null>(null)
  // Rows per page follow the window height so the table fits without the page scrolling.
  const pageSize = useFitRows(210 + 72 + 200)

  const selectedCourse = courses.find((c) => c.id === selectedCourseId)
  const scoped = useMemo(() => selectedCourse?.modules ?? [], [selectedCourse])
  const rows = useMemo(
    () =>
      [...scoped.filter((m) => m.title.toLowerCase().includes(query.toLowerCase()) && (filter === 'All' || (m.status ?? 'Active') === filter))].sort(
        (a, b) => a.order - b.order || a.title.localeCompare(b.title),
      ),
    [scoped, query, filter],
  )
  const nextOrder = scoped.length > 0 ? Math.max(...scoped.map((m) => m.order)) + 1 : 1
  const { has } = useAuth()
  const locked = !!selectedCourse && isLocked(selectedCourse, has(P.courseApprove))

  const openCreate = () => {
    setEditing(undefined)
    setModalOpen(true)
  }
  const openEdit = (m: CourseModule) => {
    setEditing(m)
    setModalOpen(true)
  }

  return (
    <div className="lms-split d-flex gap-3" style={{ height: 'calc(100vh - 207px)', minHeight: 320 }}>
      <CoursePicker courses={courses} selectedId={selectedCourseId} onSelect={onSelectCourse} categories={categories} />

      <div className="lms-split-main flex-grow-1 d-flex flex-column" style={{ minWidth: 0, overflow: 'hidden' }}>
        <CourseSummary course={selectedCourse} count={scoped.length} noun="Module" />

        {selectedCourse && <ApprovalBar course={selectedCourse} onChanged={onChanged} />}

        <ListCard className="fill-height">
          <PillToolbar
            query={query}
            onQueryChange={setQuery}
            searchPlaceholder="Search modules..."
            searchLabel="Search Modules"
            filters={statusFilters}
            activeFilter={filter}
            onFilterChange={setFilter}
            filterLabel="Status"
            newLabel="New Module"
            onNew={openCreate}
            newDisabled={!selectedCourse || locked}
          />
          <ContentTable<CourseModule>
            serial={false}
            pageSize={pageSize}
            rowKey="id"
            dataSource={rows}
            locale={{
              emptyText: (
                <div className="cc-empty">
                  <Layers size={30} aria-hidden="true" />
                  <strong>{query || filter !== 'All' ? 'No modules match' : 'No modules yet for this course.'}</strong>
                  <span>{query || filter !== 'All' ? 'Clear the search or choose All.' : 'Use New Module to add the first one.'}</span>
                </div>
              ),
            }}
            columns={[
              {
                title: 'Title',
                dataIndex: 'title',
                render: (title: string, m: CourseModule) => {
                  const Icon = moduleTypeIcon(m.type)
                  return (
                    <div className="mt-title">
                      <span className="mt-num">{m.order}</span>
                      <span className="mt-icon" aria-hidden="true"><Icon size={16} /></span>
                      <span className="mt-name" title={title}>{title}</span>
                    </div>
                  )
                },
              },
              {
                title: 'Type',
                width: 120,
                dataIndex: 'type',
                render: (type: string, m: CourseModule) => {
                  const badge = <Badge tone={typeTone[type] ?? 'slate'}>{type}</Badge>
                  const kind = moduleKindLabel(m)
                  // Hovering a Document badge tells which kind of file it is (PDF / Word / PowerPoint).
                  return type === 'document' && kind !== 'Document' ? (
                    <Tooltip title={kind}>
                      <span style={{ cursor: 'help' }}>{badge}</span>
                    </Tooltip>
                  ) : (
                    badge
                  )
                },
              },
              { title: 'Duration', width: 120, dataIndex: 'duration', render: (d: CourseModule['duration']) => <span className="tenant-muted">{durationLabel(d) || '—'}</span> },
              { title: 'Status', width: 130, dataIndex: 'status', render: (status: CourseModule['status']) => <Badge>{status ?? 'Active'}</Badge> },
              {
                title: 'Actions',
                width: 140,
                key: 'actions',
                render: (_: unknown, m: CourseModule) => (
                  <div className="d-flex align-items-center gap-2">
                    <IconButton icon={<Pencil size={14} />} onClick={() => openEdit(m)} title="Edit Module" ariaLabel={`Edit module ${m.title}`} tone="blue" disabled={locked} />
                    <IconButton icon={<Eye size={14} />} onClick={() => setPreviewing(m)} title={m.type === 'scorm' ? 'Preview SCORM' : 'View Module'} ariaLabel={`Preview module ${m.title}`} tone="purple" />
                  </div>
                ),
              },
            ]}
          />
        </ListCard>
      </div>

      {selectedCourse && (
        <ModuleFormModal
          key={`${selectedCourse.id}:${editing?.id ?? 'new'}:${modalOpen}`}
          open={modalOpen}
          course={selectedCourse}
          module={editing}
          nextOrder={nextOrder}
          onClose={() => setModalOpen(false)}
          onSaved={onChanged}
        />
      )}
      {selectedCourse && <ContentModulePreview key={previewing?.id ?? 'none'} course={selectedCourse} module={previewing} onClose={() => setPreviewing(null)} />}
    </div>
  )
}
