import { useState } from 'react'
import { asItems } from '../../../api/client'
import { listContentCourses } from '../../../api/learning'
import type { CourseDetail } from '../../../api/types'
import { useNotify } from '../../../hooks/useNotify'

/** Loads the full course (modules included) for the preview an approver reads before deciding. */
export function useCoursePreview() {
  const notify = useNotify()
  const [course, setCourse] = useState<CourseDetail | null>(null)
  const open = async (courseId: number) => {
    try {
      const found = asItems(await listContentCourses()).find((c) => c.id === courseId)
      if (found) setCourse(found)
      else notify.error(new Error('This course is no longer available.'))
    } catch (e) { notify.error(e) }
  }
  return { course, open, close: () => setCourse(null) }
}
