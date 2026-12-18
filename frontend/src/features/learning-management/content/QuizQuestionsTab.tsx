import { useMemo, useState } from 'react'
import { App, Pagination } from 'antd'
import { CheckCircle2, HelpCircle, Lightbulb, Pencil, Plus, Trash2 } from 'lucide-react'
import { deleteQuizQuestion } from '../../../api/authoring'
import { getContentQuiz } from '../../../api/learning'
import type { ContentQuizQuestion, CourseDetail } from '../../../api/types'
import { useAuth } from '../../../auth/AuthContext'
import { P } from '../../../auth/privileges'
import { Badge } from '../../../components/ui/Badge'
import { confirmDialog } from '../../../components/ui/confirmOptions'
import { IconButton } from '../../../components/ui/IconButton'
import { ListCard } from '../../../components/ui/ListCard'
import { ErrorBlock, LoadingBlock } from '../../../components/ui/State'
import { PillToolbar } from '../../../components/ui/Toolbar'
import { useNotify } from '../../../hooks/useNotify'
import { useQuery } from '../../../hooks/useQuery'
import { ApprovalBar } from './ApprovalBar'
import { isLocked } from './courseApproval'
import { CoursePicker } from './CoursePicker'
import { CourseSummary } from './CourseSummary'
import { QuizQuestionFormModal } from './QuizQuestionFormModal'
import { useFitRows } from './useFitRows'
import './courseContent.css'

/**
 * Quiz questions of the selected course - the platform's Quiz Questions tab: course picker on the left, the course
 * summary and a list of question cards that fills the screen (page size follows the window) on the right. Only
 * courses the tenant created are listed; an inactive course is read only.
 */
export function QuizQuestionsTab({
  courses, categories, selectedCourseId, onSelectCourse, onChanged,
}: {
  courses: CourseDetail[]
  categories: string[]
  selectedCourseId: number | null
  onSelectCourse: (id: number) => void
  onChanged: () => void
}) {
  const { notification } = App.useApp()
  const notify = useNotify()
  const course = courses.find((c) => c.id === selectedCourseId)
  const { has } = useAuth()
  const locked = !!course && isLocked(course, has(P.courseApprove))
  // Questions can only be written once the course has at least one module (the server also answers 409).
  const needsModule = !!course && course.modules.length === 0
  const [reload, setReload] = useState(0)
  const quiz = useQuery<ContentQuizQuestion[]>((s) => getContentQuiz(course!.id, s), `quiz-${course?.id ?? 'none'}-${reload}`, course != null)
  const [query, setQuery] = useState('')
  // Questions per page follow the window height (a card is ~210-240px) so the list fits without scrolling.
  const PAGE_SIZE = useFitRows(210 + 72 + 155, 210, 1)
  // the page restarts at 1 whenever the course or the search changes
  const pageKey = `${selectedCourseId}|${query}`
  const [pageState, setPageState] = useState({ key: pageKey, page: 1 })
  const rawPage = pageState.key === pageKey ? pageState.page : 1
  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<ContentQuizQuestion | undefined>(undefined)

  const scoped = useMemo(() => (course ? (quiz.data ?? []) : []), [course, quiz.data])
  const rows = useMemo(() => scoped.filter((q) => q.text.toLowerCase().includes(query.toLowerCase())), [scoped, query])
  const lastPage = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const page = Math.min(rawPage, lastPage)
  const setPage = (p: number) => setPageState({ key: pageKey, page: p })
  const pageRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  const saved = () => {
    setReload((n) => n + 1)
    onChanged()
  }
  const openCreate = () => {
    if (needsModule) {
      notification.warning({ title: 'Add a Module First', description: 'Add at least one module to this course before creating quiz questions.' })
      return
    }
    setEditing(undefined)
    setModalOpen(true)
  }
  const openEdit = (q: ContentQuizQuestion) => {
    setEditing(q)
    setModalOpen(true)
  }
  const handleDelete = (q: ContentQuizQuestion) =>
    confirmDialog({
      title: 'Delete Question?',
      content: (
        <>
          Are you sure you want to delete this question?
          <span className="cc-quote">{q.text.length > 160 ? `${q.text.slice(0, 160)}…` : q.text}</span>
        </>
      ),
      okText: 'Delete Question',
      okButtonProps: { danger: true },
      onOk: async () => {
        if (!course) return
        try {
          await deleteQuizQuestion(course.id, q.id)
          notification.success({ title: 'Question Deleted', description: q.text.slice(0, 80) })
          saved()
        } catch (e) {
          notify.error(e, 'Could Not Delete the Question')
        }
      },
    })

  return (
    <div className="lms-split d-flex gap-3" style={{ height: 'calc(100vh - 207px)', minHeight: 320 }}>
      <CoursePicker courses={courses} selectedId={selectedCourseId} onSelect={onSelectCourse} categories={categories} />

      <div className="lms-split-main flex-grow-1 d-flex flex-column" style={{ minWidth: 0, overflow: 'hidden' }}>
        <CourseSummary course={course} count={scoped.length} noun="Question" />

        {course && <ApprovalBar course={course} onChanged={onChanged} />}
        {needsModule && !locked && (
          <p className="small mb-2" style={{ color: 'var(--tone-b45309)' }}>This course has no modules yet. Add a module first, then you can create quiz questions.</p>
        )}

        <ListCard className="fill-height">
          <PillToolbar
            query={query}
            onQueryChange={setQuery}
            searchPlaceholder="Search questions..."
            searchLabel="Search Questions"
            newLabel="Create Question"
            onNew={openCreate}
            newIcon={<Plus size={14} />}
            newDisabled={!course || locked}
          />

          {quiz.loading && !quiz.data && course ? (
            <LoadingBlock />
          ) : quiz.error && !quiz.data ? (
            <ErrorBlock error={quiz.error} onRetry={quiz.refetch} />
          ) : (
            <div className="d-flex flex-column p-3 gap-3 flex-grow-1 scrollbar-thin" style={{ minHeight: 0, overflowY: 'auto' }}>
              {pageRows.map((q, index) => (
                <div key={q.id} className="qq-card" data-testid="quiz-question">
                  <div className="qq-head">
                    <span className="qq-num">Q{(page - 1) * PAGE_SIZE + index + 1}</span>
                    <Badge tone="green">{q.type}</Badge>
                    <Badge tone="purple">{q.category}</Badge>
                    <span className="qq-marks">{q.marks} mark{q.marks === 1 ? '' : 's'}</span>
                    <div className="qq-actions">
                      <IconButton icon={<Pencil size={14} />} onClick={() => openEdit(q)} title="Edit Question" ariaLabel={`Edit question ${q.id}`} tone="blue" disabled={locked} />
                      <IconButton icon={<Trash2 size={14} />} onClick={() => void handleDelete(q)} title="Delete Question" ariaLabel={`Delete question ${q.id}`} tone="red" disabled={locked} />
                    </div>
                  </div>

                  <p className="qq-text">{q.text}</p>
                  <ul className="qq-options">
                    {q.options.map((opt, i) => {
                      const correct = q.correctIndices.includes(i)
                      return (
                        <li key={i} className={correct ? 'is-correct' : ''}>
                          <span className="qq-letter" aria-hidden="true">{String.fromCharCode(65 + i)}</span>
                          <span>{opt}</span>
                          {correct && <CheckCircle2 size={16} aria-label="Correct Answer" />}
                        </li>
                      )
                    })}
                  </ul>
                  {q.explanation && (
                    <div className="qq-why"><Lightbulb size={14} aria-hidden="true" /><span>{q.explanation}</span></div>
                  )}
                </div>
              ))}
              {rows.length === 0 && (
                <div className="cc-empty">
                  <HelpCircle size={30} aria-hidden="true" />
                  <strong>{query ? 'No questions match' : 'No questions yet for this course.'}</strong>
                  <span>{query ? 'Clear the search to see them all.' : 'Use Create Question to add the first one.'}</span>
                </div>
              )}
            </div>
          )}
          <div className="ant-table-wrapper tenant-table flex-shrink-0">
            <Pagination
              current={page}
              pageSize={PAGE_SIZE}
              total={rows.length}
              onChange={setPage}
              showSizeChanger={false}
              showTitle={false}
              hideOnSinglePage={false}
              size="small"
              showTotal={(total, [from, to]) => (total === 0 ? '0 items' : `Showing ${from}–${to} of ${total} ${total === 1 ? 'item' : 'items'}`)}
            />
          </div>
        </ListCard>
      </div>

      {course && (
        <QuizQuestionFormModal
          key={`${course.id}:${editing?.id ?? 'new'}:${modalOpen}`}
          open={modalOpen}
          course={course}
          question={editing}
          onClose={() => setModalOpen(false)}
          onSaved={saved}
        />
      )}
    </div>
  )
}
