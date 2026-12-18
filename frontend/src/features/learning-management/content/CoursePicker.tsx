import { useState } from 'react'
import { Empty, Input } from 'antd'
import { Select } from '../../../components/ui/Select'
import { BookOpen, Search } from 'lucide-react'
import type { CourseDetail } from '../../../api/types'
import { courseStateLabel } from './courseApproval'
import { courseCoverUrl } from './courseCover'
import './courseContent.css'

function Thumb({ course }: { course: CourseDetail }) {
  const [failed, setFailed] = useState<string | null>(null)
  const src = courseCoverUrl(course, failed)
  return <img className="cp-thumb" src={src} alt="" onError={() => setFailed(src)} />
}

/** Left-hand "pick a course" card shared by the Modules and Quiz Questions tabs (only courses the tenant created). */
export function CoursePicker({ courses, selectedId, onSelect, categories }: { courses: CourseDetail[]; selectedId: number | null; onSelect: (id: number) => void; categories: string[] }) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('All')
  const q = query.trim().toLowerCase()
  const rows = courses.filter((c) => `${c.name} ${c.code}`.toLowerCase().includes(q) && (category === 'All' || c.category === category))
  const options = [...new Set([...categories, ...courses.map((c) => c.category)])]

  return (
    <div
      className="p-3 d-flex flex-column course-picker"
      style={{ width: 280, flexShrink: 0, borderRadius: 14, border: '1px solid var(--shell-line-100)', background: 'var(--shell-surface)', overflow: 'hidden', height: 'calc(100vh - 207px)', minHeight: 320 }}
    >
      <p className="mb-2 flex-shrink-0 d-flex align-items-center gap-2 small fw-bold text-body">
        <BookOpen size={14} color="var(--shell-primary)" aria-hidden="true" /> Course
        <span className="fw-semibold" style={{ color: 'var(--shell-primary)', background: 'var(--shell-tint-200)', borderRadius: 999, padding: '0 8px', fontSize: 11, lineHeight: '18px' }}>{rows.length}</span>
      </p>
      <div className="d-flex flex-column gap-2 flex-shrink-0">
        <Input allowClear aria-label="Search Courses" placeholder="Search courses..." prefix={<Search size={14} aria-hidden="true" />} value={query} onChange={(e) => setQuery(e.target.value)} />
        <Select aria-label="Category" value={category} onChange={setCategory} options={[{ value: 'All', label: 'All Categories' }, ...options.map((c) => ({ value: c, label: c }))]} style={{ width: '100%' }} />
      </div>
      <div className="mt-3 flex-grow-1" style={{ minHeight: 0, overflowX: 'hidden', overflowY: 'auto' }}>
        {rows.length > 0 ? (
          <ul className="course-picker-list list-unstyled mb-0">
            {rows.map((c) => (
              <li key={c.id}>
                <button type="button" className={`course-picker-item cp-row${c.id === selectedId ? ' is-active' : ''}`} aria-pressed={c.id === selectedId} onClick={() => onSelect(c.id)}>
                  <Thumb course={c} />
                  <span className="cp-text">
                    <span className="name">{c.name}</span>
                    <span className="code">{c.code}{courseStateLabel(c) === 'Active' ? '' : ` · ${courseStateLabel(c)}`}</span>
                  </span>
                  <span className="cp-count" aria-hidden="true" title={`${c.modules?.length ?? 0} modules`}>{c.modules?.length ?? 0}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="No courses match." />
        )}
      </div>
    </div>
  )
}
