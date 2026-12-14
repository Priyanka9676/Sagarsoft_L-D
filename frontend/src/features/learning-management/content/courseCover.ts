import { FileText, Image as ImageIcon, Layers, MonitorPlay, PlayCircle } from 'lucide-react'
import general from '../../../assets/course-covers/general.webp'
import management from '../../../assets/course-covers/management.webp'
import support from '../../../assets/course-covers/support.webp'
import technical from '../../../assets/course-covers/technical.webp'
import { absoluteUrl } from '../../../config/env'

/** The built-in Sagarsoft cover for each category, used when a course has no cover image. */
const DEFAULT_COVERS: Record<string, string> = {
  Technical: technical,
  Support: support,
  Management: management,
}

/** The category's default cover (a general one for a category without its own). */
export const defaultCoverUrl = (category: string | null | undefined) => (category && DEFAULT_COVERS[category]) || general

/**
 * What to show for a course:its uploaded cover, or the category's default artwork when there is none or the upload
 * failed to load (`failed` = the cover URL that errored, so a newly uploaded one is tried again straight away).
 */
export const courseCoverUrl = (course: { coverImageUrl?: string | null; category: string }, failed?: string | null) => {
  const src = absoluteUrl(course.coverImageUrl)
  return src && src !== failed ? src : DEFAULT_COVERS[course.category] ?? general
}

/** Icon per module type, the same set as the platform's course popup. */
export const moduleTypeIcon = (type: string) =>
  ({ text: FileText, image: ImageIcon, video: PlayCircle, document: FileText, hybrid: Layers, scorm: MonitorPlay })[type] ?? FileText

const DOCUMENT_KINDS: Record<string, string> = { pdf: 'PDF', doc: 'Word', docx: 'Word', ppt: 'PowerPoint', pptx: 'PowerPoint' }

/** A module's type for display, naming the file kind for documents: "PDF document", "Word document", "Text", ... */
export const moduleKindLabel = (m: { type: string; mediaUrl?: string | null }) => {
  if (m.type === 'document') {
    const ext = m.mediaUrl?.split('?')[0].split('.').pop()?.toLowerCase()
    const kind = ext && DOCUMENT_KINDS[ext]
    if (kind) return `${kind} document`
  }
  return m.type === 'scorm' ? 'SCORM' : m.type ? m.type[0].toUpperCase() + m.type.slice(1) : 'Module'
}
