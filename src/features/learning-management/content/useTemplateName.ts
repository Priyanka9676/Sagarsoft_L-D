import { listCertificateTemplates } from '../../../api/admin'
import type { CourseDetail } from '../../../api/types'
import { useQuery } from '../../../hooks/useQuery'

type CourseCertificateFields = Pick<CourseDetail, 'isTenantCreation' | 'courseCertificateId' | 'tenantCertificateId' | 'tenantCertificateName' | 'certificateId'>

/**
 * Which certificate a course shows and issues, the way the server decides it: a course this organisation made itself
 * (isTenantCreation) uses the course's own certificate, a course assigned from the platform uses the organisation's.
 */
export function certificateIdOf(course: CourseCertificateFields | null | undefined): string | null | undefined {
  if (!course) return undefined
  return course.isTenantCreation ? (course.courseCertificateId ?? course.certificateId) : course.tenantCertificateId
}

/**
 * The name of a course's certificate template, for showing. A course carries only the template's certificateId (shared by
 * every version of it). An assigned course's certificate is the organisation's, which may be a platform template that this
 * organisation's own list does not hold, so the server sends its name (tenantCertificateName; none for the default).
 * Otherwise the name is looked up by that id in this organisation's own template list (the same list the Certificate page
 * shows, which holds the active version). The list is read only for that lookup: not when the server sent the name, and
 * not when there is no certificateId (a closed preview, the default template).
 */
export function useTemplateName(course: CourseCertificateFields | null | undefined): string {
  const serverName = course && !course.isTenantCreation ? course.tenantCertificateName : null
  const certificateId = certificateIdOf(course)
  const templates = useQuery(listCertificateTemplates, 'certificate-templates', !serverName && !!certificateId)
  if (serverName) return serverName
  return templates.data?.find((t) => t.certificateId === certificateId)?.name ?? 'Default template'
}
