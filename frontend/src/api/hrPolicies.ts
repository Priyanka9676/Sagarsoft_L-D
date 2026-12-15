import { buildPath, del, downloadFile, get, getBlob, post, put, sendKeepalive, type Query } from './client'
import type { Paged } from './types'

/** API paths used by this module (relative to VITE_API_BASE_URL). {param} placeholders are filled by buildPath. */
export const hrPolicyPaths = {
  HRP_ADMIN: '/lms/hr-policies/admin',
  HRP_ADMIN_FILTERS: '/lms/hr-policies/admin/filters',
  HRP_CREATE: '/lms/hr-policies',
  HRP_UPLOAD_MEDIA: '/lms/hr-policies/uploads/media',
  HRP_POLICY: '/lms/hr-policies/{policyId}',
  HRP_RESTORE: '/lms/hr-policies/{policyId}/restore',
  HRP_NEW_VERSION: '/lms/hr-policies/{policyId}/versions',
  HRP_VERSION_ACTION: '/lms/hr-policies/versions/{versionId}/{action}',
  HRP_VERSION_FILE: '/lms/hr-policies/versions/{versionId}/file',
  HRP_MY: '/lms/hr-policies/my',
  HRP_MY_PENDING: '/lms/hr-policies/my/pending',
  HRP_VIEW: '/lms/hr-policies/view/{versionId}',
  HRP_VIEW_FILE: '/lms/hr-policies/view/{versionId}/file',
  HRP_VIDEO_PROGRESS: '/lms/hr-policies/view/{versionId}/video-progress',
  HRP_ACKNOWLEDGE: '/lms/hr-policies/view/{versionId}/acknowledge',
  HRP_DASHBOARD: '/lms/hr-policies/dashboard',
  HRP_DASHBOARD_POLICIES: '/lms/hr-policies/dashboard/policies',
  HRP_REPORT_STATUS: '/lms/hr-policies/reports/employee-status',
  HRP_REPORT_VIEWED: '/lms/hr-policies/reports/viewed',
  HRP_REPORT_PENDING: '/lms/hr-policies/reports/pending',
  HRP_REPORT_DEPARTMENTS: '/lms/hr-policies/reports/department-compliance',
  HRP_REPORT_HISTORY: '/lms/hr-policies/reports/version-history',
  HRP_REPORT_EXPORT: '/lms/hr-policies/reports/{report}/export',
} as const

export type PolicyStatus = 'draft' | 'pending_review' | 'approved' | 'published' | 'archived'
export type VersionAction = 'submit' | 'approve' | 'reject' | 'publish' | 'archive'

export interface AdminPolicy {
  id: number
  policyNumber: string
  policyName: string
  category: string | null
  department: string | null
  location: string | null
  isMandatory: boolean
  isActive: boolean
  versionId: number | null
  versionNumber: string | null
  status: PolicyStatus | null
  effectiveDate: string | null
  fileName: string | null
  videoName: string | null
  videoUrl: string | null
  /** written (hybrid) content; its text is read from the policy */
  hasContent: boolean
}
export interface PolicyFilters {
  locations: string[]
  departments: string[]
}
export interface PolicyHistory { action: string; actorName: string | null; at: string; comment: string | null }
export interface PolicyVersion {
  id: number
  versionNumber: string
  status: PolicyStatus
  author: string | null
  effectiveDate: string | null
  expiryDate: string | null
  fileName: string | null
  fileSizeBytes: number | null
  videoName: string | null
  videoSizeBytes: number | null
  /** a link to the video (YouTube, Vimeo or a direct file); used only when there is no video file */
  videoUrl: string | null
  content: string | null
  uploadedAt: string
  rejectionReason: string | null
  history: PolicyHistory[]
}
export interface PolicyDetail {
  id: number
  policyNumber: string
  policyName: string
  category: string | null
  department: string | null
  location: string | null
  description: string | null
  isMandatory: boolean
  isActive: boolean
  currentVersionId: number | null
  publishedVersionId: number | null
  versions: PolicyVersion[]
}
export interface PolicyDetailsBody {
  policyName: string
  category: string
  department: string
  location: string
  description: string
  isMandatory: boolean
}
export interface MyPolicy {
  policyId: number
  policyNumber: string
  policyName: string
  category: string | null
  isMandatory: boolean
  versionId: number
  versionNumber: string
  effectiveDate: string | null
  viewedAt: string | null
  acknowledgedAt: string | null
}
export interface PolicyView {
  versionId: number
  versionNumber: string
  policyNumber: string
  policyName: string
  isMandatory: boolean
  /** the document and the video of the version; a version has at least one */
  fileName: string | null
  videoName: string | null
  videoUrl: string | null
  content: string | null
  /** where the video resumes (seconds), and whether it has been watched to the end */
  videoPosition: number
  videoWatched: boolean
  viewedAt: string | null
  acknowledgedAt: string | null
}
export interface PolicyDashboard { totalPublished: number; mandatoryPublished: number; pendingReview: number; totalAcknowledgements: number }
export interface PolicyOption { policyId: number; policyName: string; versionId: number | null; versionNumber: string | null }
export interface EmployeeStatusRow {
  policyId: number
  policyName: string
  versionId: number
  versionNumber: string
  totalEmployees: number
  viewedCount: number
  acknowledgedCount: number
  pendingCount: number
  pctCompleted: number
}
export interface PolicyEmployeeRow {
  userId: number
  employeeCode: string | null
  name: string
  location: string | null
  department: string | null
  viewedAt?: string
  acknowledgedAt?: string | null
  email?: string | null
  daysPending?: number | null
}
export interface DepartmentRow { department: string; totalEmployees: number; viewed: number; acknowledged: number; pending: number }
export interface VersionHistoryRow {
  versionId: number
  policyName: string
  versionNumber: string
  status: PolicyStatus
  uploadedBy: string | null
  uploadedAt: string
  approvalDate: string | null
  publishDate: string | null
}

const P = hrPolicyPaths
const policyPath = (path: string, policyId: number) => buildPath(path, { policyId })
const versionPath = (path: string, versionId: number) => buildPath(path, { versionId })

export const adminPolicies = (query: Query, signal?: AbortSignal) => get<Paged<AdminPolicy>>(P.HRP_ADMIN, { query, signal })
export const policyFilters = (signal?: AbortSignal) => get<PolicyFilters>(P.HRP_ADMIN_FILTERS, { signal })
export const getPolicy = (id: number, signal?: AbortSignal) => get<PolicyDetail>(policyPath(P.HRP_POLICY, id), { signal })
/** A picture or video for the written content's editor; the file's name. */
export const uploadPolicyMedia = (file: File, kind: 'image' | 'video') => {
  const form = new FormData()
  form.append('file', file)
  return post<{ media: string }>(P.HRP_UPLOAD_MEDIA, { query: { kind }, form })
}
export const createPolicy = (form: FormData) => post<PolicyDetail>(P.HRP_CREATE, { form })
export const updatePolicy = (id: number, body: PolicyDetailsBody) => put<PolicyDetail>(policyPath(P.HRP_POLICY, id), { body })
export const removePolicy = (id: number) => del<PolicyDetail>(policyPath(P.HRP_POLICY, id))
export const restorePolicy = (id: number) => post<PolicyDetail>(policyPath(P.HRP_RESTORE, id))
export const uploadVersion = (id: number, form: FormData) => post<PolicyDetail>(policyPath(P.HRP_NEW_VERSION, id), { form })
export const versionAction = (versionId: number, action: VersionAction, comment?: string) =>
  post<PolicyDetail>(buildPath(P.HRP_VERSION_ACTION, { versionId, action }), comment === undefined ? {} : { body: { comment } })

/** A version's file for the admin screens (any status). */
export const versionFile = (versionId: number, signal?: AbortSignal) => getBlob(versionPath(P.HRP_VERSION_FILE, versionId), undefined, signal)
export const downloadVersion = (versionId: number, fileName: string) =>
  downloadFile(versionPath(P.HRP_VERSION_FILE, versionId), { download: true }, fileName)
export const versionVideo = (versionId: number, signal?: AbortSignal) =>
  getBlob(versionPath(P.HRP_VERSION_FILE, versionId), { video: true }, signal)
export const downloadVersionVideo = (versionId: number, fileName: string) =>
  downloadFile(versionPath(P.HRP_VERSION_FILE, versionId), { download: true, video: true }, fileName)

export const myPolicies = (query: Query, signal?: AbortSignal) => get<Paged<MyPolicy>>(P.HRP_MY, { query, signal })
export const myPendingPolicies = (signal?: AbortSignal) => get<MyPolicy[]>(P.HRP_MY_PENDING, { signal })
/** The file of a published version, for the employee viewer. */
export const publishedFile = (versionId: number, signal?: AbortSignal) => getBlob(versionPath(P.HRP_VIEW_FILE, versionId), undefined, signal)
export const downloadPublished = (versionId: number, fileName: string) =>
  downloadFile(versionPath(P.HRP_VIEW_FILE, versionId), undefined, fileName)
export const publishedVideo = (versionId: number, signal?: AbortSignal) => getBlob(versionPath(P.HRP_VIEW_FILE, versionId), { video: true }, signal)
export const downloadPublishedVideo = (versionId: number, fileName: string) =>
  downloadFile(versionPath(P.HRP_VIEW_FILE, versionId), { video: true }, fileName)
/** `leaving`: the page or the player is going away, so the save must not be cut off with it. */
export function saveVideoProgress(versionId: number, position: number, watched: boolean, leaving: boolean): Promise<void> {
  const path = versionPath(P.HRP_VIDEO_PROGRESS, versionId)
  if (!leaving) return post<void>(path, { body: { position, watched } })
  sendKeepalive('POST', path, { position, watched })
  return Promise.resolve()
}
export const acknowledgePolicy = (versionId: number) =>
  post<{ message: string }>(versionPath(P.HRP_ACKNOWLEDGE, versionId), { body: { confirm: true } })

// Opening records the first view, so it is a POST; identical calls in flight share one request (StrictMode).
const opening = new Map<number, Promise<PolicyView>>()
export function openPolicy(versionId: number): Promise<PolicyView> {
  let pending = opening.get(versionId)
  if (!pending) {
    pending = post<PolicyView>(versionPath(P.HRP_VIEW, versionId)).finally(() => opening.delete(versionId))
    opening.set(versionId, pending)
  }
  return pending
}

export const policyDashboard = (signal?: AbortSignal) => get<PolicyDashboard>(P.HRP_DASHBOARD, { signal })
export const policyOptions = (includeUnpublished: boolean, signal?: AbortSignal) =>
  get<PolicyOption[]>(P.HRP_DASHBOARD_POLICIES, { query: includeUnpublished ? { includeUnpublished: true } : {}, signal })
export const employeeStatusReport = (query: Query, signal?: AbortSignal) => get<Paged<EmployeeStatusRow>>(P.HRP_REPORT_STATUS, { query, signal })
export const viewedReport = (query: Query, signal?: AbortSignal) => get<Paged<PolicyEmployeeRow>>(P.HRP_REPORT_VIEWED, { query, signal })
export const pendingReport = (query: Query, signal?: AbortSignal) => get<Paged<PolicyEmployeeRow>>(P.HRP_REPORT_PENDING, { query, signal })
export const departmentReport = (query: Query, signal?: AbortSignal) => get<Paged<DepartmentRow>>(P.HRP_REPORT_DEPARTMENTS, { query, signal })
export const versionHistoryReport = (query: Query, signal?: AbortSignal) => get<Paged<VersionHistoryRow>>(P.HRP_REPORT_HISTORY, { query, signal })

/** The five dashboard reports, as the address names them. */
export type PolicyReportKey = 'employee-status' | 'viewed' | 'pending' | 'departments' | 'version-history'

/** A report as an Excel file: every row, for the policy / version the screen shows (page and size are dropped). */
export function exportPolicyReport(report: PolicyReportKey, query: Query) {
  const { page: _p, pageSize: _s, ...rest } = query
  return downloadFile(buildPath(P.HRP_REPORT_EXPORT, { report }), { ...rest, format: 'xlsx' }, `${report}.xlsx`)
}
