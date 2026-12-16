import { Link } from 'react-router-dom'
import { Layers } from 'lucide-react'
import type { CourseSearchItem } from '../../../api/types'

/** The scheduler's side of the course details: batches, completion and waiting requests. Batches are made under LMS
 *  Administration. The numbers come only to someone with batch.manage, so their presence is what shows the line. */
export function CatalogAdminLine({ item }: { item: CourseSearchItem }) {
  if (item.batchCount == null) return null
  const done = item.learnerCount ? Math.round((100 * (item.completedCount ?? 0)) / item.learnerCount) : 0
  return (
    <div className="catalog-admin-line">
      {item.batchCount === 0 ? <span className="catalog-admin-none"><Layers size={13} aria-hidden="true" />No batch yet</span> : (
        <>
          <Link className="catalog-admin-batches" to={`/course-admin?courseId=${item.id}`}>
            <Layers size={13} aria-hidden="true" />{item.batchCount} {item.batchCount === 1 ? 'batch' : 'batches'}
          </Link>
          <span className="catalog-admin-progress">
            <span className="catalog-admin-track" aria-hidden="true"><span style={{ width: `${done}%` }} /></span>
            {done}% completed
          </span>
        </>
      )}
      {!!item.waitingRequestCount && (
        <Link className="catalog-admin-waiting" to={`/course-requests?courseId=${item.id}`}>{item.waitingRequestCount} waiting</Link>
      )}
    </div>
  )
}
