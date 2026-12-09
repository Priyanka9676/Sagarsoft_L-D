import { isHex } from '../../../brand/palette'
import type { BrandDraft } from './previewModel'

/*
 * The Branding editor's rules, as Kanvas's (kavas_frontend components/branding/brandForm.ts): how long each text may
 * be, its sections and what makes each one complete. Here they only guide what is tried in the preview: nothing is saved.
 */

/** How long each text may be (what fits its place on the login page; the brand name sits in headers and the tab title). */
export const LIMITS = {
  displayName: 60,
  shortName: 40,
  headline: 30,
  tagline: 300,
  pointTitle: 24,
  pointText: 50,
  points: 4,
  eyebrow: 35,
  cardTitle: 24,
  cardSubtitle: 90,
  helpText: 150,
  footerText: 80,
}

/** The editor's sections, in order (the tabs, the progress bar and the list's "x of 6 sections configured"). */
export const SECTIONS = [
  { id: 'general', label: 'General' },
  { id: 'assets', label: 'Assets' },
  { id: 'colours', label: 'Colors' },
  { id: 'template', label: 'Template' },
  { id: 'login', label: 'Login Content' },
  { id: 'support', label: 'Support' },
] as const
export type SectionId = (typeof SECTIONS)[number]['id']

type LoginTextKey = 'eyebrow' | 'cardTitle' | 'cardSubtitle' | 'helpText' | 'footerText'
export type BrandErrors = Partial<Record<keyof BrandDraft | LoginTextKey | `point${number}`, string>>

/** A brand name: letters, numbers, spaces and . & ' ’ ( ) -, starting with a letter or number (as Kanvas checks it). */
const NAME = /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .&'’()-]*$/u
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/**
 * What the chosen login layout (template + card position) puts on the page, as LoginPage draws it (Kanvas's
 * brandForm loginLayout): the editor shows only the fields that layout uses and the checks skip the ones it hides.
 */
export function loginLayout(page: Pick<BrandDraft['loginPage'], 'template' | 'cardPosition'>) {
  const glass = page.template === 'centered'
  const bold = page.template === 'bold'
  /** the card sits in the middle of the page (always for Glass): there is no side panel */
  const centered = glass || page.cardPosition === 'center'
  return {
    name: glass ? 'Glass' : bold ? 'Bold' : 'Classic',
    centered,
    /** key features fit only beside a side card (in the login panel); a centered page has no room for them */
    points: !centered,
    /** the footer line and the ruler strip belong to the bold layout */
    boldExtras: bold,
    /** where the headline block sits, for the form's subheading */
    panelLabel: glass ? 'Glass Panel' : centered ? 'Above the Login Card' : 'Login Panel',
    /** what the card title shows when left empty */
    defaultCardTitle: bold ? 'Sign In' : 'Log in to your account',
  }
}

const tooLong = (v: string, max: number) => (v.trim().length > max ? `Maximum ${max} characters allowed.` : undefined)
function nameProblem(value: string, label: string, max: number) {
  const v = value.trim()
  if (!v) return `Enter a ${label.toLowerCase()}.`
  if (v.length > max) return `Maximum ${max} characters allowed.`
  if (!NAME.test(v)) return "Use letters, numbers, spaces and . & ' ( ) - only, starting with a letter or number."
  return undefined
}

export function validateBrand(d: BrandDraft): BrandErrors {
  const e: BrandErrors = {}
  e.displayName = nameProblem(d.displayName, 'Brand name', LIMITS.displayName)
  e.shortName = nameProblem(d.shortName, 'Short name', LIMITS.shortName)
  if (!isHex(d.primaryColor)) e.primaryColor = 'Select a primary color'
  if (!isHex(d.secondaryColor)) e.secondaryColor = 'Select a secondary color'
  e.loginHeadline = tooLong(d.loginHeadline, LIMITS.headline)
  e.loginTagline = tooLong(d.loginTagline, LIMITS.tagline)
  if (d.supportEmail.trim() && !EMAIL.test(d.supportEmail.trim())) e.supportEmail = 'Enter a valid email address.'
  // only the fields the chosen layout shows are checked: a hidden one can't carry an error nobody sees
  const layout = loginLayout(d.loginPage)
  for (const key of ['eyebrow', 'cardTitle', 'cardSubtitle', 'helpText'] as const) e[key] = tooLong(d.loginPage[key], LIMITS[key])
  if (layout.boldExtras) e.footerText = tooLong(d.loginPage.footerText, LIMITS.footerText)
  if (layout.points)
    d.loginFeaturePoints.forEach((p, i) => {
      const msg = tooLong(p.title, LIMITS.pointTitle) ?? tooLong(p.text, LIMITS.pointText)
      if (msg) e[`point${i}`] = msg
    })
  for (const k of Object.keys(e) as (keyof BrandErrors)[]) if (!e[k]) delete e[k]
  return e
}

/** Which sections are filled in (Kanvas's progress bar and green ticks). */
export function completeness(d: BrandDraft, e: BrandErrors): Record<SectionId, boolean> {
  const pointsOk = d.loginFeaturePoints.every((_, i) => !e[`point${i}`])
  return {
    general: !!d.displayName.trim() && !!d.shortName.trim() && !e.displayName && !e.shortName,
    assets: !!d.logoUrl,
    colours: !e.primaryColor && !e.secondaryColor,
    template: true,
    login:
      !!d.loginHeadline.trim() && !e.loginHeadline && !e.loginTagline && !e.eyebrow && !e.cardTitle && !e.cardSubtitle && !e.helpText && !e.footerText && pointsOk,
    support: !!d.supportEmail.trim() && !e.supportEmail,
  }
}

/** The login page templates, as Kanvas's Branding page names and groups them. */
export const TEMPLATE_NAMES: Record<BrandDraft['loginPage']['template'], string> = { bold: 'Bold', classic: 'Classic', centered: 'Glass' }
