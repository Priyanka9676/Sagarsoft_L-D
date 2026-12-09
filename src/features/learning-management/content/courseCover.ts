import { FileText, Image as ImageIcon, Layers, MonitorPlay, PlayCircle } from 'lucide-react'
import functionBased from '../../../assets/course-covers/function-based.webp'
import industryAndSector from '../../../assets/course-covers/industry-and-sector.webp'
import organizationWide from '../../../assets/course-covers/organization-wide.webp'
import roleBased from '../../../assets/course-covers/role-based.webp'
import { absoluteUrl } from '../../../config/env'

/** The built-in cover for each category (same artwork as the platform app), used when a course has no cover image. */
const DEFAULT_COVERS: Record<string, string> = {
  'Organization-wide': organizationWide,
  'Function-based': functionBased,
  'Role-based': roleBased,
  'Industry and sector': industryAndSector,
}

/** The category's default cover (Organization-wide when the category is unknown). */
export const defaultCoverUrl = (category: string | null | undefined) => (category && DEFAULT_COVERS[category]) || organizationWide

/**
 * What to show for a course:its uploaded cover, or the category's default artwork when there is none or the upload
 * failed to load (`failed` = the cover URL that errored, so a newly uploaded one is tried again straight away).
 */
export const courseCoverUrl = (course: { coverImageUrl?: string | null; category: string }, failed?: string | null) => {
  const src = absoluteUrl(course.coverImageUrl)
  return src && src !== failed ? src : DEFAULT_COVERS[course.category] ?? organizationWide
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
