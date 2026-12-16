import { REFERENCE_TTL_MS, buildPath, downloadFile, get, invalidate, patch, post, put, type Query } from './client'
import type {
  CertificateTemplateInput, CertificateTemplateUpdate, CreatedUser, LmsSettings, LmsUser, Privilege, Role,
  ReportingToOption, TenantCertificateTemplate, UserFilterOptions, UserImportResult, AzureSyncResult, UserInput, UsersPage,
} from './types'

/** API paths used by this module (relative to VITE_API_BASE_URL). {param} placeholders are filled by buildPath. */
export const adminPaths = {
  USERS: '/lms/users',
  USER_FILTER_OPTIONS: '/lms/users/filter-options',
  USER_REPORTING_TO: '/lms/users/reporting-to',
  DEPARTMENTS: '/lms/departments',
  JOB_TITLES: '/lms/job-titles',
  USERS_EXPORT: '/lms/users/export',
  USERS_IMPORT: '/lms/users/import',
  USERS_SYNC_AZURE: '/lms/users/sync-azure',
  USER: '/lms/users/{id}',
  USER_RESET_PASSWORD: '/lms/users/{id}/reset-password',
  ROLES: '/lms/roles',
  PRIVILEGES: '/lms/privileges',
  ROLE_PRIVILEGES: '/lms/roles/{roleId}/privileges',
  ROLE_PRIVILEGES_RESET: '/lms/roles/{roleId}/privileges/reset',
  SETTINGS: '/lms/settings',
  CERTIFICATE_TEMPLATES: '/lms/certificate-templates',
  CERTIFICATE_TEMPLATE: '/lms/certificate-templates/{certificateId}',
  CERTIFICATE_DEFAULT_LOGO: '/lms/certificate-templates/default-logo',
  CERTIFICATE_UPLOAD_IMAGE: '/lms/certificate-templates/upload-image',
  CERTIFICATE_UPLOAD_SIGNATURE: '/lms/certificate-templates/upload-signature',
} as const

// ---- users ----
export const listUsers = (query: Query, signal?: AbortSignal) => get<UsersPage>(adminPaths.USERS, { query, signal })
/** The API's largest page; there is no "all" page size, so a full list is read page by page. */
const USERS_PAGE_SIZE = 30
const USERS_MAX = 5000
const USERS_CONCURRENCY = 5

/**
 * Every user matching `query` (location, department, courseId, ...), read page by page and returned as one list so
 * the caller can search it locally. The counters (eligibleCount/assignedCount) come from the first page and cover
 * the whole filter. Capped at 5000 users, the same ceiling the batch API has for explicit userIds.
 */
export async function listAllUsers(query: Query, signal?: AbortSignal): Promise<UsersPage> {
  const first = await listUsers({ ...query, page: 1, pageSize: USERS_PAGE_SIZE }, signal)
  const lastPage = Math.min(Math.ceil(first.total / USERS_PAGE_SIZE), Math.ceil(USERS_MAX / USERS_PAGE_SIZE))
  const items = [...first.items]
  for (let p = 2; p <= lastPage; p += USERS_CONCURRENCY) {
    const batch = []
    for (let n = p; n < p + USERS_CONCURRENCY && n <= lastPage; n++) {
      batch.push(listUsers({ ...query, page: n, pageSize: USERS_PAGE_SIZE }, signal))
    }
    for (const r of await Promise.all(batch)) items.push(...r.items)
  }
  return { ...first, items, page: 1, pageSize: items.length }
}

export const getUserFilterOptions = (signal?: AbortSignal) => get<UserFilterOptions>(adminPaths.USER_FILTER_OPTIONS, { signal })
/** The active admins, HR and managers of the tenant, by name: the choices of the "Reporting to" dropdown. Not cached, so a
 * manager added a moment ago is offered. */
export const listDepartments = (signal?: AbortSignal) => get<string[]>(adminPaths.DEPARTMENTS, { signal })
export interface JobTitle { name: string; org: string; band: string; grade: string }
export const listJobTitles = (signal?: AbortSignal) => get<JobTitle[]>(adminPaths.JOB_TITLES, { signal })
export const listReportingTo = (signal?: AbortSignal) => get<ReportingToOption[]>(adminPaths.USER_REPORTING_TO, { signal })
export const createUser = (body: UserInput) => post<CreatedUser>(adminPaths.USERS, { body })
export const updateUser = (id: number, body: Partial<UserInput> & { isActive?: boolean }) =>
  patch<LmsUser>(buildPath(adminPaths.USER, { id }), { body })
/** The blank Excel template for the bulk upload (saved by the browser under the name the server gives it). */
export const downloadUserTemplate = () => downloadFile(adminPaths.USERS_EXPORT, undefined, 'users_bulk_upload.xlsx')
/**
 * Bulk create / update users from the filled template. All or nothing: a file with any row problem is refused with a 422
 * whose `errors` (see `groupProblems` in bulkUserUpload.tsx) lists every problem, and nothing is saved.
 */
export function importUsers(file: File) {
  const form = new FormData()
  form.append('file', file)
  return post<UserImportResult>(adminPaths.USERS_IMPORT, { form })
}
/** Employees from Microsoft (Azure); `dryRun` only reports what would change. */
export const syncAzureUsers = (dryRun: boolean) => post<AzureSyncResult>(adminPaths.USERS_SYNC_AZURE, { query: { dryRun } })
export const resetUserPassword = (id: number) => post<{ temporaryPassword: string }>(buildPath(adminPaths.USER_RESET_PASSWORD, { id }))

// ---- roles and privileges (reference data, cached) ----
export const listRoles = (signal?: AbortSignal) => get<Role[]>(adminPaths.ROLES, { ttl: REFERENCE_TTL_MS, signal })
export const listPrivileges = (signal?: AbortSignal) => get<Privilege[]>(adminPaths.PRIVILEGES, { ttl: REFERENCE_TTL_MS, signal })
export async function saveRolePrivileges(roleId: number, privileges: string[]) {
  const r = await put<Role | { privileges: string[] }>(buildPath(adminPaths.ROLE_PRIVILEGES, { roleId }), { body: { privileges } })
  invalidate(adminPaths.ROLES)
  return r
}
export async function resetRolePrivileges(roleId: number) {
  const r = await post<Role | { privileges: string[] }>(buildPath(adminPaths.ROLE_PRIVILEGES_RESET, { roleId }))
  invalidate(adminPaths.ROLES)
  return r
}

// ---- settings (cached, invalidated on save) ----
export const getSettings = (signal?: AbortSignal) => get<LmsSettings>(adminPaths.SETTINGS, { ttl: REFERENCE_TTL_MS, signal })
export async function saveSettings(body: LmsSettings) {
  const r = await put<LmsSettings>(adminPaths.SETTINGS, { body })
  invalidate(adminPaths.SETTINGS)
  return r
}

// ---- certificate templates (Admin Panel > Certificate): the tenant's own, and the Kanvas ones it can use
export const listCertificateTemplates = (signal?: AbortSignal) => get<TenantCertificateTemplate[]>(adminPaths.CERTIFICATE_TEMPLATES, { signal })
export const createCertificateTemplate = (body: CertificateTemplateInput) => post<TenantCertificateTemplate>(adminPaths.CERTIFICATE_TEMPLATES, { body })
/** An edit is saved as a new version (new id, same certificateId, version + 1): the template is addressed by its certificateId. */
export const updateCertificateTemplate = (certificateId: string, body: CertificateTemplateUpdate) =>
  put<TenantCertificateTemplate>(buildPath(adminPaths.CERTIFICATE_TEMPLATE, { certificateId }), { body })
/** The Kanvas company default logo every "Company Default" template draws (null: the built-in Sagarsoft logo). */
export const getCertificateDefaultLogo = (signal?: AbortSignal) => get<{ logo: string | null }>(adminPaths.CERTIFICATE_DEFAULT_LOGO, { signal })
const certificateFile = (file: File) => {
  const form = new FormData()
  form.append('file', file)
  return form
}
/** A logo or background picture, stored now; save the template with the returned URL, which moves it into the template's folder. */
export const uploadCertificateImage = (file: File) => post<{ image: string }>(adminPaths.CERTIFICATE_UPLOAD_IMAGE, { form: certificateFile(file) })
/** A signature picture, stored now; save the template with the returned URL as the slot's image. */
export const uploadCertificateSignature = (file: File) =>
  post<{ signatureImage: string }>(adminPaths.CERTIFICATE_UPLOAD_SIGNATURE, { form: certificateFile(file) })
