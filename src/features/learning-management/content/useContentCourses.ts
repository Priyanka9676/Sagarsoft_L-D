import { useCallback, useMemo } from 'react'
import { ApiError, asItems } from '../../../api/client'
import { invalidateCourses, listContentCourses, type CourseStatusFilter } from '../../../api/learning'
import { useQuery } from '../../../hooks/useQuery'

/**
 * The course list of the LMS Content page: one call to GET /lms/content/courses?status=<status>, re-read whenever the
 * status changes ('All' sends no param: Active and Inactive). `courses` feeds the Courses tab; `created` is the ones the
 * tenant created (`isTenantCreation`), which the Modules / Quiz pickers use (the page asks for 'All' while those tabs show).
 */
export function useContentCourses(status: CourseStatusFilter = 'All') {
  const all = useQuery((s) => listContentCourses({ status }, s), `content-courses-${status}`)
  const courses = useMemo(() => asItems(all.data), [all.data])
  const created = useMemo(() => courses.filter((c) => c.isTenantCreation), [courses])
  const { refetch } = all
  /** After any create, edit or deactivate: drop the cached reference list and re-read the list. */
  const refresh = useCallback(() => {
    invalidateCourses()
    refetch()
  }, [refetch])
  return {
    courses,
    created,
    loading: all.loading && !all.data,
    error: all.error && !all.data ? all.error : undefined,
    refresh,
  }
}

/** A write to a course the tenant does not own (or that no longer exists) answers 404: show the message and re-read. */
export const isNotFound = (e: unknown) => e instanceof ApiError && e.status === 404
