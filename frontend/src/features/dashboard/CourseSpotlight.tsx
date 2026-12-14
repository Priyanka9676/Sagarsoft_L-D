import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import dayjs from 'dayjs'
import { Play } from 'lucide-react'
import type { CourseSearchItem, MyLearningItem } from '../../api/types'
import { courseOutlinePath, coursePath } from '../self-service/learningTabs'
import { Cover } from './Cover'
import { dueOf } from './employeeCourses'

export interface Slide {
  key: string
  tag: string
  name: string
  detail: string | null
  course: { coverImageUrl?: string | null; category?: string }
  link: { to: string; text: string }
  button: { to: string; content: ReactNode } | null
}

const startsLater = (i: MyLearningItem) => i.status === 'enrolled' && !!i.startDate && dayjs(i.startDate).isAfter(dayjs(), 'day')

function timeLeft(i: MyLearningItem) {
  const date = dueOf(i)
  if (!date) return null
  const days = dayjs(date).startOf('day').diff(dayjs().startOf('day'), 'day')
  return days < 0 ? 'Overdue' : days === 0 ? 'Ends today' : `${days} ${days === 1 ? 'day' : 'days'} left`
}

const catalogSlide = (c: CourseSearchItem, tag: string): Slide => ({
  key: `c${c.id}`,
  tag,
  name: c.name,
  detail: c.category,
  course: c,
  link: { to: '/course-catalog', text: 'Browse catalog' },
  button: { to: `/course-catalog?q=${encodeURIComponent(c.name)}`, content: 'View Course' },
})

/** What the banner rotates through: the course to do next, those about to start, the newest in the catalog and the most popular one. */
export function slidesOf({ todo, newest, popular, canLaunch }: {
  /** open courses, the one that ends first leading */
  todo: MyLearningItem[]
  /** catalog courses the employee is not enrolled in */
  newest: CourseSearchItem[]
  popular: CourseSearchItem[]
  canLaunch: boolean
}): Slide[] {
  const [next, ...rest] = todo
  const slides: Slide[] = []
  if (next) {
    slides.push({
      key: `e${next.enrollmentId}`,
      tag: 'Next up',
      name: next.courseName,
      detail: timeLeft(next),
      course: next,
      link: { to: courseOutlinePath(next.enrollmentId), text: 'View details' },
      button: canLaunch ? {
        to: coursePath(next.enrollmentId, next.status === 'in_progress' ? 'in_progress' : 'not_started'),
        content: <><Play size={15} aria-hidden="true" /> {next.status === 'in_progress' ? 'Continue Course' : 'Start Course'}</>,
      } : null,
    })
  }
  const upcoming = rest.filter(startsLater).sort((a, b) => a.startDate!.localeCompare(b.startDate!)).slice(0, 2)
  slides.push(...upcoming.map((i): Slide => ({
    key: `e${i.enrollmentId}`,
    tag: 'Upcoming',
    name: i.courseName,
    detail: `Starts ${dayjs(i.startDate).format('D MMM')}`,
    course: i,
    link: { to: '/my-learning', text: 'My Learning' },
    button: { to: courseOutlinePath(i.enrollmentId), content: 'View details' },
  })))
  const fresh = newest.slice(0, 3)
  slides.push(...fresh.map((c) => catalogSlide(c, 'Newly added')))
  const favourite = popular.find((c) => c.learnerCount > 0 && !fresh.some((f) => f.id === c.id))
  if (favourite) slides.push(catalogSlide(favourite, 'Popular'))
  return slides
}

/**
 * The course card in the welcome banner. It moves on when the active dot has filled (a CSS animation), so
 * hovering or keyboard focus pauses it, and it stays still for people who turn animations off.
 */
export function CourseSpotlight({ slides }: { slides: Slide[] }) {
  const [at, setAt] = useState(0)
  const index = at % slides.length
  const slide = slides[index]
  return (
    <section className="eh-spot" aria-roledescription="carousel" aria-label="Courses for you">
      <div className="eh-next" key={slide.key}>
        <span className="eh-next-cover" aria-hidden="true"><Cover course={slide.course} /></span>
        <span className="eh-next-text">
          <strong title={slide.name}>{slide.name}</strong>
          <span><em>{slide.tag}</em>{slide.detail && ` · ${slide.detail}`}</span>
          <Link to={slide.link.to}>{slide.link.text}</Link>
        </span>
        {slide.button && <Link to={slide.button.to} className="eh-next-start">{slide.button.content}</Link>}
      </div>
      {slides.length > 1 && (
        <div className="eh-dots">
          {slides.map((s, n) => (
            <button key={s.key} type="button" aria-label={`Show ${s.name}`} aria-current={n === index} onClick={() => setAt(n)}>
              {n === index && <span onAnimationEnd={() => setAt(index + 1)} />}
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
