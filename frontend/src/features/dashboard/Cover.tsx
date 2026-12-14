import { useState } from 'react'
import { courseCoverUrl } from '../learning-management/content/courseCover'

/** The course's cover, or its category's default artwork. */
export function Cover({ course }: { course: { coverImageUrl?: string | null; category?: string } }) {
  const [failed, setFailed] = useState<string | null>(null)
  const src = courseCoverUrl({ coverImageUrl: course.coverImageUrl, category: course.category ?? '' }, failed)
  return <img src={src} alt="" onError={() => setFailed(src)} />
}
