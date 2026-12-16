import { REFERENCE_TTL_MS, buildPath, get, invalidate, post, type Query } from './client'
import type {
  EnrollmentRequestPage,
  Batch, BatchApproval, BatchCreated, BatchDetail, BatchInput, BatchesCreated, BatchesInput, BatchSummary, CertificateDetail, ContentQuizQuestion, Course, CourseDetail,
  CourseApprovalPage, CourseSearchItem, CourseSearchOptions, CourseSearchQuery, Enrollment, EnrollmentSummary, Paged,
} from './types'

/** API paths used by this module (relative to VITE_API_BASE_URL). {param} placeholders are filled by buildPath. */
export const learningPaths = {
  COURSES: '/lms/courses',
  COURSE_SEARCH: '/lms/courses/search',
  COURSE_SEARCH_OPTIONS: '/lms/courses/search/options',
  COURSE: '/lms/courses/{id}',
  CONTENT_PREVIEW: '/lms/content/{courseId}/preview',
  CONTENT_COURSES: '/lms/content/courses',
  CONTENT_QUIZ: '/lms/content/courses/{courseId}/quiz',
  CONTENT_CERTIFICATE_SAMPLE: '/lms/content/courses/{courseId}/certificate/sample',
  BATCHES: '/lms/batches',
  BATCHES_MULTIPLE: '/lms/batches/multiple',
  BATCHES_SUMMARY: '/lms/batches/summary',
  BATCH_APPROVALS: '/lms/batch-approvals',
  ENROLLMENT_REQUESTS: '/lms/enrollment-requests',
  ENROLLMENT_REQUEST_APPROVE: '/lms/enrollment-requests/{requestId}/approve',
  ENROLLMENT_REQUEST_REJECT: '/lms/enrollment-requests/{requestId}/reject',
  ENROLLMENT_REQUEST_CANCEL: '/lms/enrollment-requests/{requestId}/cancel',
  COURSE_APPROVALS: '/lms/course-approvals',
  COURSE_APPROVE: '/lms/course-approvals/{courseId}/approve',
  COURSE_REJECT: '/lms/course-approvals/{courseId}/reject',
  COURSE_SUBMIT: '/lms/course-approvals/{courseId}/submit',
  COURSE_WITHDRAW: '/lms/course-approvals/{courseId}/withdraw',
  BATCH: '/lms/batches/{batchId}',
  BATCH_APPROVE: '/lms/batches/{batchId}/approve',
  BATCH_REJECT: '/lms/batches/{batchId}/reject',
  ENROLLMENTS: '/lms/enrollments',
  ENROLLMENTS_SUMMARY: '/lms/enrollments/summary',
  ENROLLMENT: '/lms/enrollments/{id}',
} as const

// Assigned courses are reference data: cached, shared by LMS Admin, filters and LMS Content.
export const listCourses = (signal?: AbortSignal) => get<Course[] | Paged<Course>>(learningPaths.COURSES, { ttl: REFERENCE_TTL_MS, signal })
export const getCourse = (id: number, signal?: AbortSignal) => get<CourseDetail>(buildPath(learningPaths.COURSE, { id }), { signal })

/** Course Catalog: the organisation's published courses that match, a page at a time. Multi-value filters are comma-separated. */
export const searchCourses = (query: CourseSearchQuery, signal?: AbortSignal) =>
  get<Paged<CourseSearchItem>>(learningPaths.COURSE_SEARCH, { query: { ...query }, signal })
/** The Course Catalog's filter choices. */
export const getCourseSearchOptions = (signal?: AbortSignal) => get<CourseSearchOptions>(learningPaths.COURSE_SEARCH_OPTIONS, { signal })
export type CourseStatusFilter = 'Active' | 'Inactive' | 'All'

/**
 * No parameter (or `status: 'All'`): every course of the tenant, Active and Inactive; `isTenantCreation` on each course
 * says whether the tenant created it. `status: 'Active'` / `'Inactive'` narrows by course status (batch creation uses
 * Active). `isTenantCreation: true` narrows to the courses the tenant created.
 */
export const listContentCourses = (
  { status, isTenantCreation }: { status?: CourseStatusFilter; isTenantCreation?: boolean } = {},
  signal?: AbortSignal,
) => {
  const query: Query = {}
  if (status && status !== 'All') query.status = status
  if (isTenantCreation) query.isTenantCreation = true
  return get<CourseDetail[] | Paged<CourseDetail>>(learningPaths.CONTENT_COURSES, { query: Object.keys(query).length ? query : undefined, signal })
}

export const getContentQuiz = (courseId: number, signal?: AbortSignal) =>
  get<ContentQuizQuestion[]>(buildPath(learningPaths.CONTENT_QUIZ, { courseId }), { signal })

/** The course's certificate for a sample learner as details (nothing is issued): drawn by CertificateSheet, on screen and in its PDF. */
export const getContentCertificateSample = (courseId: number, signal?: AbortSignal) =>
  get<CertificateDetail>(buildPath(learningPaths.CONTENT_CERTIFICATE_SAMPLE, { courseId }), { signal })

/** Starts a progress-free player session for a course module (content.view privilege, no enrollment needed). */
export const previewCourseContent = (courseId: number, moduleId?: number) =>
  post<{ playerUrl: string }>(buildPath(learningPaths.CONTENT_PREVIEW, { courseId }), { body: moduleId != null ? { moduleId } : {} })

export const listBatches = (query: Query, signal?: AbortSignal) => get<Paged<Batch>>(learningPaths.BATCHES, { query, signal })
/** The Approvals tab's list: only the batches that went through approval. The Batches tab keeps using listBatches. */
export const listBatchApprovals = (query: Query, signal?: AbortSignal) => get<Paged<BatchApproval>>(learningPaths.BATCH_APPROVALS, { query, signal })
export const getBatchSummary =(signal?: AbortSignal) => get<BatchSummary>(learningPaths.BATCHES_SUMMARY, { signal })
export const getBatch = (batchId: string, signal?: AbortSignal) => get<BatchDetail>(buildPath(learningPaths.BATCH, { batchId }), { signal })

/** The request body of a batch, without the course: empty choices are left out. */
function batchFields(input: Omit<BatchInput, 'courseId'>): Omit<BatchInput, 'courseId'> {
  return {
    name: input.name,
    startDate: input.startDate,
    endDate: input.endDate,
    ...(input.userIds?.length ? { userIds: input.userIds } : {}),
    ...(input.location ? { location: input.location } : {}),
    ...(input.department ? { department: input.department } : {}),
    ...(input.org ? { org: input.org } : {}),
    ...(input.band ? { band: input.band } : {}),
    ...(input.grade ? { grade: input.grade } : {}),
    ...(input.excludeUserIds?.length ? { excludeUserIds: input.excludeUserIds } : {}),
    ...(input.dueDate ? { dueDate: input.dueDate } : {}),
  }
}

/** Never sends a batchId: the backend generates it. */
export function createBatch(input: BatchInput) {
  const body: BatchInput = { courseId: input.courseId, ...batchFields(input) }
  return post<BatchCreated>(learningPaths.BATCHES, { body })
}

/** One batch for each of the courses, with the same name, dates and learners. */
export function createBatches(input: BatchesInput) {
  const body: BatchesInput = { courseIds: input.courseIds, ...batchFields(input) }
  return post<BatchesCreated>(learningPaths.BATCHES_MULTIPLE, { body })
}
export const approveBatch = (batchId: string) => post(buildPath(learningPaths.BATCH_APPROVE, { batchId }))
export const rejectBatch = (batchId: string, reason: string) => post(buildPath(learningPaths.BATCH_REJECT, { batchId }), { body: { reason } })

export const listEnrollments = (query: Query, signal?: AbortSignal) => get<Paged<Enrollment>>(learningPaths.ENROLLMENTS, { query, signal })
export const getEnrollmentSummary = (signal?: AbortSignal) => get<EnrollmentSummary>(learningPaths.ENROLLMENTS_SUMMARY, { signal })
export const getEnrollment = (id: number, signal?: AbortSignal) => get<Enrollment>(buildPath(learningPaths.ENROLLMENT, { id }), { signal })
export const invalidateCourses = () => invalidate(learningPaths.COURSES)

/** The Approvals page: the courses that needed approval (all of them for an approver, else the user's own). */
export const listCourseApprovals = (query: Query, signal?: AbortSignal) => get<CourseApprovalPage>(learningPaths.COURSE_APPROVALS, { query, signal })
// a decision publishes (or holds back) a course, so the cached course list is dropped with it
export const approveCourse = (courseId: number) =>
  post(buildPath(learningPaths.COURSE_APPROVE, { courseId })).then(invalidateCourses)
export const rejectCourse = (courseId: number, reason: string) =>
  post(buildPath(learningPaths.COURSE_REJECT, { courseId }), { body: { reason } }).then(invalidateCourses)
export const submitCourse = (courseId: number) => post(buildPath(learningPaths.COURSE_SUBMIT, { courseId })).then(invalidateCourses)
export const withdrawCourse = (courseId: number) => post(buildPath(learningPaths.COURSE_WITHDRAW, { courseId })).then(invalidateCourses)

/** Request to Enroll: the employee asks, their manager approves, an admin puts them in a batch. */
export const requestEnrollment = (courseId: number, note?: string) =>
  post(learningPaths.ENROLLMENT_REQUESTS, { body: { courseId, note } })
export const listEnrollmentRequests = (query: Query, signal?: AbortSignal) =>
  get<EnrollmentRequestPage>(learningPaths.ENROLLMENT_REQUESTS, { query, signal })
export const approveEnrollmentRequest = (requestId: number) =>
  post(buildPath(learningPaths.ENROLLMENT_REQUEST_APPROVE, { requestId }))
export const rejectEnrollmentRequest = (requestId: number, reason: string) =>
  post(buildPath(learningPaths.ENROLLMENT_REQUEST_REJECT, { requestId }), { body: { reason } })
export const cancelEnrollmentRequest = (requestId: number) =>
  post(buildPath(learningPaths.ENROLLMENT_REQUEST_CANCEL, { requestId }))
