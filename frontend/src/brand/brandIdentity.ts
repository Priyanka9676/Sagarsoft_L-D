import { brandImagePath } from '../api/brand'
import type { Brand } from '../api/types'
import { absoluteUrl } from '../config/env'

/**
 * The domain's name, logo and tab icon (GET /api/brands/by-host). Anything the brand leaves empty keeps the Sagarsoft
 * default where it is shown. The tab title and icon are set here; the logo and name are read with useBrandIdentity().
 */
export interface BrandIdentity {
  /** tenantName: the tab title (the brand's display name when the API sends none) */
  tenantName: string | null
  /** displayName: the line under the sidebar logo */
  name: string | null
  /** shortName: its first letter is the collapsed sidebar's mark when there is no icon */
  shortName: string | null
  /** loginHeadline: shown under the name beside the sidebar logo, as on the sign-in page */
  headline: string | null
  logoUrl: string | null
  /** the tab icon, also the collapsed sidebar's mark */
  faviconUrl: string | null
}

/** The last identity seen on this domain; index.html reads it too, to open a repeat visit in the brand. */
export const BRAND_IDENTITY_KEY = 'kanvas.brandIdentity'

const DEFAULT_TITLE = 'Sagarsoft - Enterprise Capability System'
const DEFAULT_ICON = { href: '/favicon.png', type: 'image/png' }

/** Whether the name is the one written in the company logo picture (no name saved counts): the picture then stands alone. */
export const isCompanyName = (name: string | null | undefined) => !name?.trim() || name.trim().toLowerCase() === 'sagarsoft'

/** A non-empty, trimmed string, or null. */
export const brandText = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** Images only from the API host (a path) or an http(s) address. */
export const imageUrl = (v: unknown): string | null => {
  const s = brandText(v)
  return s && (/^https?:\/\//i.test(s) || /^\/(?!\/)/.test(s)) ? absoluteUrl(s) : null
}

/** A bare image file name (`acme-logo.png`): no scheme, no slash. */
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(png|jpe?g|gif|webp|svg|ico)$/i

/**
 * What the brand stores for an image is its file name; the picture is GET /api/brands/{brandId}?image=<file name>.
 * A full address or a path (older rows) is still used as it is.
 */
export function brandImageUrl(brandId: number | null | undefined, value: unknown): string | null {
  const s = brandText(value)
  if (s && brandId != null && FILE_NAME.test(s)) return absoluteUrl(brandImagePath(brandId, s))
  return imageUrl(s)
}

export const identityOf = (brand: Brand): BrandIdentity => ({
  tenantName: brandText(brand.tenantName),
  name: brandText(brand.displayName),
  shortName: brandText(brand.shortName),
  headline: brandText(brand.loginHeadline),
  logoUrl: brandImageUrl(brand.brandId, brand.logoUrl),
  faviconUrl: brandImageUrl(brand.brandId, brand.faviconUrl),
})

let current: BrandIdentity | null = null

function show(identity: BrandIdentity | null) {
  document.title = identity?.tenantName ?? identity?.name ?? DEFAULT_TITLE
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (!icon) return
  icon.href = identity?.faviconUrl ?? DEFAULT_ICON.href
  // the brand's icon may be a PNG or ICO: let the browser tell from the file
  if (identity?.faviconUrl) icon.removeAttribute('type')
  else icon.type = DEFAULT_ICON.type
}

/** Shows the brand's tab title and icon and remembers its identity for the next visit. */
export function applyBrandIdentity(brand: Brand) {
  current = identityOf(brand)
  show(current)
  try { localStorage.setItem(BRAND_IDENTITY_KEY, JSON.stringify(current)) } catch { /* blocked storage: this page load still has it */ }
}

/** Shows the remembered identity, if any (a repeat visit, before the lookup answers). */
export function restoreBrandIdentity() {
  try {
    const saved = JSON.parse(localStorage.getItem(BRAND_IDENTITY_KEY) ?? 'null')
    if (!saved || typeof saved !== 'object') return
    current = { tenantName: brandText(saved.tenantName), name: brandText(saved.name), shortName: brandText(saved.shortName), headline: brandText(saved.headline), logoUrl: imageUrl(saved.logoUrl), faviconUrl: imageUrl(saved.faviconUrl) }
    show(current)
  } catch { /* junk or blocked storage: the defaults stay */ }
}

/** This domain has no brand: forget the identity and go back to the Sagarsoft title and icon. */
export function clearBrandIdentity() {
  try { localStorage.removeItem(BRAND_IDENTITY_KEY) } catch { /* blocked storage */ }
  current = null
  show(null)
}

/** The identity on the page now (null: the Sagarsoft defaults). */
export const shownBrandIdentity = () => current
