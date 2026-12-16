import { useState } from 'react'
import { Link } from 'react-router-dom'
import dayjs from 'dayjs'
import { ArrowRight, CircleCheck, Star } from 'lucide-react'
import type { CourseSearchItem } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { CatalogRequestActions } from '../enrollment-requests/components/CatalogRequestActions'
import { courseCoverUrl } from '../learning-management/content/courseCover'
import { courseOutlinePath } from './learningTabs'

/** The pieces a catalog card and the course details panel are both made of. */

export const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`
export const day = (iso?: string | null) => (iso ? dayjs(iso).format('DD MMM YYYY') : '')

/** "45 min", "1.5 h", "12 h". */
export function hoursLabel(hours?: number | null): string {
  if (hours == null || hours <= 0) return ''
  return hours < 1 ? `${Math.round(hours * 60)} min` : `${Number(hours.toFixed(2))} h`
}

export function Cover({ item }: { item: CourseSearchItem }) {
  const [failed, setFailed] = useState<string | null>(null)
  const src = courseCoverUrl({ coverImageUrl: item.coverImageUrl, category: item.category }, failed)
  return <img src={src} alt="" onError={() => setFailed(src)} />
}

const STARS = [1, 2, 3, 4, 5]
const stars = <>{STARS.map((n) => <Star key={n} size={14} aria-hidden="true" />)}</>

/** Five stars filled up to the average, shown for every course: an unrated one has them empty and says so. */
export function Rating({ item }: { item: CourseSearchItem }) {
  const rated = item.rating != null
  const label = rated ? `Rated ${item.rating} out of 5 by ${plural(item.ratingCount, 'learner')}` : 'No ratings yet'
  return (
    <span className="catalog-rating" aria-label={label}>
      <span className="catalog-stars">
        {stars}
        <span className="catalog-stars-on" style={{ width: `${(item.rating ?? 0) * 20}%` }}>{stars}</span>
      </span>
      {rated ? <><strong>{item.rating!.toFixed(1)}</strong><span className="catalog-muted">({item.ratingCount})</span></> : <span className="catalog-muted">No ratings yet</span>}
    </span>
  )
}

/** One state per course: being enrolled matters more to the learner than whether others can still join. Open for
 *  enrollment is the normal case, so it is only spelled out where `always` asks for it. */
export function CourseState({ item, always }: { item: CourseSearchItem; always?: boolean }) {
  if (item.myEnrollmentId != null) {
    const done = item.myEnrollmentStatus === 'completed'
    return <span className={`catalog-status ${done ? 'is-completed' : 'is-enrolled'}`}><CircleCheck size={13} aria-hidden="true" />{done ? 'Completed' : 'Enrolled'}</span>
  }
  const closed = item.enrollmentOpen === false
  if (!closed && !always) return null
  return <span className={`catalog-status ${closed ? 'is-closed' : 'is-open'}`}><span className="dot" />{closed ? 'Enrollment Closed' : 'Open for Enrollment'}</span>
}

/** What can be done with the course: the request to enroll, or the way into it. */
export function CourseActions({ item, onChanged }: { item: CourseSearchItem; onChanged: () => void }) {
  const { has } = useAuth()
  return (
    <>
      <CatalogRequestActions item={item} onChanged={onChanged} />
      {item.myEnrollmentId != null && has(P.learningLaunch) && (
        <Link to={courseOutlinePath(item.myEnrollmentId)} className="catalog-open">Go to Course<ArrowRight size={15} aria-hidden="true" /></Link>
      )}
    </>
  )
}
