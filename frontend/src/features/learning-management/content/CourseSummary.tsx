import { useState } from 'react'
import { BookOpen } from 'lucide-react'
import type { CourseDetail } from '../../../api/types'
import { courseStateLabel } from './courseApproval'
import { courseCoverUrl } from './courseCover'
import { KeywordTags } from './KeywordTags'
import './courseContent.css'

/** Header card above the Modules / Quiz Questions lists: the selected course's cover, name, code, keywords and count. */
export function CourseSummary({ course, count, noun }: { course: CourseDetail | undefined; count: number; noun: string }) {
  const [failed, setFailed] = useState<string | null>(null)
  const cover = course ? courseCoverUrl(course, failed) : null
  return (
    <div className="cs-card">
      {cover ? (
        <img className="cs-cover" src={cover} alt="" onError={() => setFailed(cover)} />
      ) : (
        <span className="cs-cover is-empty" aria-hidden="true"><BookOpen size={22} /></span>
      )}
      <div className="cs-main">
        <div className="cs-title">
          <h2>{course ? course.name : 'All courses'}</h2>
          {course && (
            <span className={`course-status-pill ${course.status === 'Inactive' ? 'is-inactive' : 'is-active'}`}><span className="dot" />{courseStateLabel(course)}</span>
          )}
        </div>
        <div className="cs-sub">
          {course ? (
            <>
              <span className="cs-code">{course.code}</span>
              <span>{course.category}</span>
              <KeywordTags keywords={course.keywords} max={5} />
            </>
          ) : (
            <span>Pick a course on the left.</span>
          )}
        </div>
      </div>
      <div className="cs-stat">
        <strong>{count}</strong>
        <span>{noun}s</span>
      </div>
    </div>
  )
}
