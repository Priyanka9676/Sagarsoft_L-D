import type { Brand, BrandLoginPage } from '../../../api/types'
import { brandImageUrl, brandText } from '../../../brand/brandIdentity'
import { DEFAULT_ACCENT, DEFAULT_PRIMARY, DEFAULT_SECONDARY, isHex } from '../../../brand/palette'

/**
 * What the Branding tab's preview draws: the brand Kanvas gave this tenant, with the colours and pictures the admin is
 * trying out. Every image is a ready URL (the brand's own, or a picked file's blob: URL). Nothing here is ever saved.
 */
export interface BrandDraft {
  displayName: string
  /** the first letter shows when the menu is collapsed */
  shortName: string
  logoUrl: string | null
  faviconUrl: string | null
  primaryColor: string
  secondaryColor: string
  /** null: buttons use the primary colour */
  accentColor: string | null
  loginHeroImageUrl: string | null
  loginHeadline: string
  loginTagline: string
  loginFeaturePoints: { title: string; text: string }[]
  supportEmail: string
  loginPage: BrandLoginPage
}

/** The sign-in page's own wording when the brand leaves it empty (as LoginPage shows it). */
export const DEFAULT_HEADLINE = 'Enterprise Capability System'
export const DEFAULT_TAGLINE =
  'Access a practitioner-built capability collective and an integrated learning workspace designed to scale expertise ' +
  'across your teams. Equip your people with practical frameworks, bridge critical capability gaps, and build ' +
  'organizational potential that stays with the enterprise.'

/** The images in the draft are URLs already. */
export const brandImageSrc = (url: string | null) => url

/** A brand that never saved a layout shows the classic page (as LoginPage does). */
const CLASSIC_PAGE: BrandLoginPage = {
  template: 'classic',
  eyebrow: '',
  cardTitle: '',
  cardSubtitle: '',
  helpText: '',
  footerText: '',
  ruler: false,
  pictureFill: 'panel',
  logoPosition: 'left',
  cardPosition: 'right',
}

/** The brand's feature points, as LoginPage reads them: a list, or an object keyed "1", "2", ...; strings or {title, text}. */
function pointsOf(raw: unknown): { title: string; text: string }[] {
  const list: unknown[] = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? Object.entries(raw)
          .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
          .map(([, v]) => v)
      : []
  return list
    .map((p) => {
      if (typeof p === 'string') return { title: '', text: brandText(p) ?? '' }
      const o = (p ?? {}) as Record<string, unknown>
      return { title: brandText(o.title ?? o.heading) ?? '', text: brandText(o.text ?? o.description ?? o.body) ?? '' }
    })
    .filter((p) => p.title || p.text)
}

/** The layout's settings that are set: a null from the API keeps the default ("" for a text), so every text is a string. */
const setOnly = (page: BrandLoginPage) =>
  Object.fromEntries(Object.entries(page).filter(([, v]) => v !== null && v !== undefined)) as Partial<BrandLoginPage>

/** The preview's starting point: the brand this domain has (null outside a branded domain: the Kanvas defaults). */
export function draftOf(brand: Brand | null): BrandDraft {
  const page = brand?.loginPage
  return {
    displayName: brandText(brand?.displayName) ?? brandText(brand?.tenantName) ?? '',
    shortName: brandText(brand?.shortName) ?? '',
    logoUrl: brandImageUrl(brand?.brandId, brand?.logoUrl),
    faviconUrl: brandImageUrl(brand?.brandId, brand?.faviconUrl),
    primaryColor: isHex(brand?.primaryColor) ? brand.primaryColor.toLowerCase() : DEFAULT_PRIMARY,
    secondaryColor: isHex(brand?.secondaryColor) ? brand.secondaryColor.toLowerCase() : DEFAULT_SECONDARY,
    accentColor: isHex(brand?.accentColor) ? brand.accentColor.toLowerCase() : isHex(brand?.primaryColor) ? null : DEFAULT_ACCENT,
    loginHeroImageUrl: brandImageUrl(brand?.brandId, brand?.loginHeroImageUrl),
    loginHeadline: brandText(brand?.loginHeadline) ?? '',
    loginTagline: brandText(brand?.loginTagline) ?? '',
    loginFeaturePoints: pointsOf(brand?.loginFeaturePoints),
    supportEmail: brandText(brand?.supportEmail) ?? '',
    loginPage: page ? { ...CLASSIC_PAGE, ...setOnly(page), ...(page.template === 'centered' ? { cardPosition: 'center' as const } : null) } : CLASSIC_PAGE,
  }
}

/** Ready-made palettes, as on Kanvas's Branding page: primary, secondary, accent (null: buttons use the primary). */
export const PRESETS: { name: string; primary: string; secondary: string; accent: string | null }[] = [
  // the logo's colours (the default look): its navy for the menu and top bar, the lotus's orange for buttons (white
  // text on it), and the lotus's palest peach behind the sign-in card
  { name: 'Sagarsoft', primary: DEFAULT_PRIMARY, secondary: DEFAULT_SECONDARY, accent: DEFAULT_ACCENT },
  { name: 'Sentrifego', primary: '#1b2039', secondary: '#6f5cff', accent: '#eae6ff' },
  { name: 'Corporate Blue', primary: '#2c3e50', secondary: '#3498db', accent: '#1abc9c' },
  { name: 'Modern Purple', primary: '#34495e', secondary: '#9b59b6', accent: '#f1c40f' },
  { name: 'Digital Ocean', primary: '#2980b9', secondary: '#16a085', accent: '#f39c12' },
  { name: 'Tech Green', primary: '#27ae60', secondary: '#2ecc71', accent: '#34495e' },
  { name: 'Bold Innovation', primary: '#8e44ad', secondary: '#e74c3c', accent: '#f39c12' },
  { name: 'Premium Enterprise', primary: '#2c3e50', secondary: '#7f8c8d', accent: '#d4ac0d' },
  { name: 'Fresh Technology', primary: '#16a085', secondary: '#3498db', accent: '#e67e22' },
]
