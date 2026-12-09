import { buildPath, del, downloadFile, get, patch, post, put, type Query } from './client'
import type { BrandLoginPage, Paged } from './types'

/** The application's own administration: categories, audit log, login branding. */
export const platformPaths = {
  COURSE_CATEGORIES: '/lms/course-categories',
  COURSE_CATEGORY: '/lms/course-categories/{id}',
  AUDIT_LOG: '/lms/audit-log',
  AUDIT_LOG_EXPORT: '/lms/audit-log/export',
  LOGIN_BRAND: '/lms/brand',
  LOGIN_BRAND_IMAGES: '/lms/brand/images',
  CERTIFICATE_LOGO: '/lms/certificate-templates/default-logo',
} as const

// ---- course categories ----
export const CATEGORY_TYPES = ['Organization-wide', 'Function-based', 'Role-based', 'Industry and sector'] as const
export type CategoryType = (typeof CATEGORY_TYPES)[number]
export interface CourseCategory {
  id: number
  name: string
  type: CategoryType
  code: string | null
  description: string | null
  status: 'Active' | 'Inactive'
  courseCount: number
}
export interface CategoryInput { name: string; type: CategoryType; code: string | null; description: string | null }

export const listCategories = (signal?: AbortSignal) => get<CourseCategory[]>(platformPaths.COURSE_CATEGORIES, { signal })
export const createCategory = (body: CategoryInput) => post<CourseCategory>(platformPaths.COURSE_CATEGORIES, { body })
export const updateCategory = (id: number, body: Partial<CategoryInput> & { status?: CourseCategory['status'] }) =>
  patch<CourseCategory>(buildPath(platformPaths.COURSE_CATEGORY, { id }), { body })

// ---- audit log ----
export interface AuditEntry {
  id: number
  createdAt: string
  action: string
  entityType: string | null
  entityId: string | null
  outcome: string
  performedBy: string | null
  role: string | null
  ipAddress: string | null
  details: Record<string, unknown> | null
}
export interface AuditPage extends Paged<AuditEntry> { entityTypes: string[] }

export const listAuditLog = (query: Query, signal?: AbortSignal) => get<AuditPage>(platformPaths.AUDIT_LOG, { query, signal })
export const exportAuditLog = (query: Query) => downloadFile(platformPaths.AUDIT_LOG_EXPORT, { ...query, format: 'xlsx' }, 'audit-log.xlsx')

// ---- login branding ----
export interface LoginBrandInput {
  displayName: string
  shortName: string
  /** each image: what the API gave for it, an upload's url, or null for none */
  logoUrl: string | null
  faviconUrl: string | null
  loginHeroImageUrl: string | null
  primaryColor: string
  secondaryColor: string
  accentColor: string | null
  loginHeadline: string
  loginTagline: string
  loginFeaturePoints: { title: string; text: string }[]
  loginPage: BrandLoginPage
  supportEmail: string
}
export type LoginBrand = LoginBrandInput & { id: number }
export type BrandImageKind = 'logo' | 'favicon' | 'hero'

/** null until a brand is saved */
export const getLoginBrand = (signal?: AbortSignal) => get<LoginBrand | null>(platformPaths.LOGIN_BRAND, { signal })
export const saveLoginBrand = (body: LoginBrandInput) => put<LoginBrand>(platformPaths.LOGIN_BRAND, { body })
export const uploadBrandImage = (kind: BrandImageKind, file: File) => {
  const form = new FormData()
  form.append('file', file)
  return post<{ url: string }>(platformPaths.LOGIN_BRAND_IMAGES, { query: { kind }, form })
}

// ---- the logo of every "Company Default" certificate ----
export const uploadCertificateLogo = (file: File) => {
  const form = new FormData()
  form.append('file', file)
  return post<{ logo: string | null }>(platformPaths.CERTIFICATE_LOGO, { form })
}
export const removeCertificateLogo = () => del(platformPaths.CERTIFICATE_LOGO)
