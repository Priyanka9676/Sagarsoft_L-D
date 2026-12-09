import { env } from '../config/env'
import { ApiError, get } from './client'
import type { Brand } from './types'

/**
 * Kept out of ROUTES on purpose: this is the Kanvas platform API (/api/...), not the tenant LMS API, and ROUTES is
 * asserted to hold /lms/ paths only. It is public, so it works before anyone has signed in.
 */
export const brandPaths = {
  BRAND_BY_HOST: '/api/brands/by-host',
} as const

/** One image of a brand: GET /api/brands/{brandId}?image=<file name>. Public, so a plain <img src> can use it. */
export const brandImagePath = (brandId: number, fileName: string) =>
  `/api/brands/${brandId}?image=${encodeURIComponent(fileName)}`

/**
 * The branding of the domain the visitor is on, e.g. host = window.location.host ("acme.localhost:5174").
 * Rejects with ApiError status 404 when the domain is not an active one (the API answers 200 with
 * `isUserDomainActive: false`); resolves null in mock mode (not checked, the mock transport only knows /lms paths).
 * The images (logo, icon, login picture) come back as file names only; the page asks for each one with
 * brandImagePath(brandId, fileName).
 */
export async function getBrandByHost(host: string, signal?: AbortSignal): Promise<Brand | null> {
  if (env.useMock) return null
  const brand = await get<Brand>(brandPaths.BRAND_BY_HOST, { query: { host }, auth: false, signal })
  if (brand.isUserDomainActive === false) throw new ApiError('No brand is configured for this host', 404)
  return brand
}
