import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, ConfigProvider } from 'antd'
import { BookOpen, HelpCircle, Layers, LucideProvider } from 'lucide-react'
import { listCertificateTemplates } from '../../api/admin'
import { getAuthoringOptions } from '../../api/authoring'
import type { CourseStatusFilter } from '../../api/learning'
import type { CourseDetail } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { Tabs } from '../../components/ui/Tabs'
import { useQuery } from '../../hooks/useQuery'
import { useContentTheme } from './content/contentTheme'
import './content/contentPage.css'
import { CourseFormModal } from './content/CourseFormModal'
import { approvalOf } from './content/courseApproval'
import { CoursesTab } from './content/CoursesTab'
import { DeactivateCourseModal } from './content/DeactivateCourseModal'
import { ModulesTab } from './content/ModulesTab'
import { QuizQuestionsTab } from './content/QuizQuestionsTab'
import { useContentCourses } from './content/useContentCourses'

type TabKey = 'courses' | 'modules' | 'quiz'
const TABS: { key: TabKey; label: string }[] = [
  { key: 'courses', label: 'Courses' },
  { key: 'modules', label: 'Modules' },
  { key: 'quiz', label: 'Quiz Questions' },
]
const TAB_ICONS = { courses: <BookOpen size={15} />, modules: <Layers size={15} />, quiz: <HelpCircle size={15} /> }
const isTab = (v: string | null): v is TabKey => TABS.some((t) => t.key === v)

/**
 * LMS Content: the organisation's courses, modules and quiz questions. Courses assigned from the platform are preview
 * only; courses the organisation created can be edited, deactivated and given modules and questions. The tab and the
 * selected course live in the URL (?tab=modules&course=12).
 */
export default function LmsContentPage() {
  const contentTheme = useContentTheme()
  const [params, setParams] = useSearchParams()
  const tab: TabKey = isTab(params.get('tab')) ? (params.get('tab') as TabKey) : 'courses'
  // The Courses tab asks the API for the selected status (?status=Active|Inactive; All sends none); the Modules and Quiz
  // pickers need every course the tenant created, Inactive ones included, so they read the unfiltered list.
  const { has } = useAuth()
  const canApprove = has(P.courseApprove)
  // an author's new course is not Active until approved, so authors start on All
  const [courseStatus, setCourseStatus] = useState<CourseStatusFilter>(canApprove ? 'Active' : 'All')
  const { courses, created, loading, error, refresh } = useContentCourses(tab === 'courses' ? courseStatus : 'All')
  const options = useQuery(getAuthoringOptions, 'authoring-options')
  const categoryTypes = options.data?.categoryTypes ?? []
  // The course form's certificate templates: the active ones made in this LMS (Admin Panel > Certificate), from the
  // same list that page shows (GET /lms/certificate-templates). The default is not a choice: it is what a course without
  // a template of its own draws.
  const templates = useQuery(listCertificateTemplates, 'certificate-templates')
  // A course is saved with a template's id. The choices are exactly those templates: nothing is added to the list.
  const certificateTemplateOptions = (templates.data ?? []).filter((t) => t.status === 'Active' && !t.isDefault).map((t) => ({ id: t.id, certificateId: t.certificateId, name: t.name, isDefault: t.isDefault }))
  const courseParam = Number(params.get('course')) || null
  // An approver sees every course here, anyone else those not yet approved (a pending one read only).
  const open = canApprove ? created : created.filter((c) => approvalOf(c) !== 'approved')
  // The Modules and Quiz tabs share one selected course; until one is picked the first open course is used.
  const selectedCourseId = open.find((c) => c.id === courseParam)?.id ?? open[0]?.id ?? null

  const go = (patch: { tab?: TabKey; course?: number | null }) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev)
      if (patch.tab !== undefined) { if (patch.tab === 'courses') next.delete('tab'); else next.set('tab', patch.tab) }
      if (patch.course !== undefined) { if (patch.course == null) next.delete('course'); else next.set('course', String(patch.course)) }
      return next
    }, { replace: true })

  const [form, setForm] = useState<{ open: boolean; course?: CourseDetail }>({ open: false })
  const [statusFor, setStatusFor] = useState<CourseDetail | null>(null)

  if (loading) return <LoadingBlock />
  if (error) return <ErrorBlock error={error} onRetry={refresh} />

  const newCourse = () => setForm({ open: true })
  const noCreated = (
    <EmptyBlock text={canApprove ? 'You have not created any courses yet.' : 'No course is open for changes. Approved courses are read-only.'}>
      <Button type="primary" onClick={() => { go({ tab: 'courses' }); newCourse() }}>New Course</Button>
    </EmptyBlock>
  )

  // The platform's antd theme and page styles: the same font sizes and weights as its Course Content screens.
  return (
    <ConfigProvider theme={contentTheme}>
    {/* the platform draws every icon with a 1.75 stroke */}
    <LucideProvider strokeWidth={1.75}>
    <div className="lms-content-page">
      <Tabs variant="line" icons={TAB_ICONS} tabs={TABS} active={tab} onChange={(key) => go({ tab: key as TabKey })} />

      {tab === 'courses' && (
        <CoursesTab courses={courses} status={courseStatus} onStatusChange={setCourseStatus} categoryTypes={categoryTypes} onNewCourse={newCourse} onEdit={(course) => setForm({ open: true, course })} onToggleStatus={setStatusFor} onAddModules={(course) => go({ tab: 'modules', course: course.id })} />
      )}
      {tab === 'modules' && (open.length === 0 ? noCreated : (
        <ModulesTab courses={open} categories={categoryTypes} selectedCourseId={selectedCourseId} onSelectCourse={(id) => go({ course: id })} onChanged={refresh} />
      ))}
      {tab === 'quiz' && (open.length === 0 ? noCreated : (
        <QuizQuestionsTab courses={open} categories={categoryTypes} selectedCourseId={selectedCourseId} onSelectCourse={(id) => go({ course: id })} onChanged={refresh} />
      ))}

      <CourseFormModal
        key={`${form.course?.id ?? 'new'}:${form.open}`}
        open={form.open}
        course={form.course}
        categoryTypes={categoryTypes}
        certificateTemplateOptions={certificateTemplateOptions}
        catalogOptions={options.data}
        onClose={() => setForm((f) => ({ ...f, open: false }))}
        onStale={refresh}
        onSaved={(saved, isNew) => {
          refresh()
          // A new course has no modules yet: take the user to the Modules tab with it selected so they add them next.
          if (isNew) go({ tab: 'modules', course: saved.id })
        }}
      />
      <DeactivateCourseModal key={statusFor?.id ?? 'none'} course={statusFor} onClose={() => setStatusFor(null)} onDone={refresh} />
    </div>
    </LucideProvider>
    </ConfigProvider>
  )
}
