import dayjs from 'dayjs'
import { certificateImageUrl, certificateSignatureUrl, isTemplatePicture } from '../../../api/self'
import type { CertificateLayout, CertificateTemplateInput, SignatureSlot, TenantCertificateTemplate } from '../../../api/types'
import type { SheetData } from '../../self-service/CertificateSheet'

/*
 * The certificate template editor's model, as Kanvas's (kavas_frontend components/certificates/certificateForm.ts):
 * the working copy of a template, what is saved, every check, the sections and what fills them. Keep them in step.
 */

export const DEFAULT_TITLE = 'CERTIFICATE OF COMPLETION'
export const DEFAULT_INTRO = 'This is to certify that'
/** A template's logo when it uses the Kanvas company default logo (the one Kanvas uploads for every template). */
export const DEFAULT_LOGO = 'Company Default'
/** The built-in Sagarsoft logo: the company default until a different one is uploaded. */
export const SAGARSOFT_LOGO = '/sagarsoft-logo.png'
/** The company default logo's file name (stored like a course cover). A template's own pictures come as URLs. */
export const IMAGE_NAME = /^[0-9a-f]{32}\.(png|jpe?g|gif|webp)$/i
/** Whether a logo value is a picture (else it is text to write in its place). */
export const isPicture = (value: string) => value === SAGARSOFT_LOGO || isTemplatePicture(value) || IMAGE_NAME.test(value)

/**
 * How long each text may be (the backend allows more). A signatory's name and designation are what fits under the
 * signature line in every design (the narrowest is Minimal's), so they never wrap onto the certificate's footer.
 */
export const LIMITS = { name: 80, titleText: 120, introText: 200, signName: 25, signTitle: 30 }

/** The six designs: the same here, on Kanvas's page, on the learner's certificate and in its PDF. */
export const LAYOUTS: { id: CertificateLayout; name: string; desc: string }[] = [
  { id: 'classic', name: 'Classic', desc: 'A double border, gold corner diamonds, and a gold seal.' },
  { id: 'modern', name: 'Modern', desc: 'Color bars at the top and bottom, and a round footer badge.' },
  { id: 'elegant', name: 'Elegant', desc: 'A triple gold frame, a medal with laurels, and a serif font.' },
  { id: 'corporate', name: 'Corporate', desc: 'A title header band, a left-aligned name, and bottom-left logos.' },
  { id: 'minimal', name: 'Minimal', desc: 'A clean left-aligned layout, top logos, and a colored title.' },
  { id: 'sidebar', name: 'Sidebar', desc: 'A colored side panel with the seal, title, and number.' },
]
export const layoutName = (layout: CertificateLayout | undefined) => LAYOUTS.find((l) => l.id === layout)?.name ?? 'Classic'

/** Ready-made colors: primary (border, title, course), accent (name underline, seal, frame) and the page around it. */
export const PRESETS: { name: string; colors: [string, string, string] }[] = [
  { name: 'Purple & Gold', colors: ['#5c2d91', '#f5b800', '#ffffff'] },
  { name: 'Navy & Gold', colors: ['#1f2a44', '#c9a227', '#f7f5ef'] },
  { name: 'Emerald', colors: ['#065f46', '#d4a93c', '#f1f8f4'] },
  { name: 'Burgundy', colors: ['#7f1d1d', '#d4a93c', '#fbf6f1'] },
  { name: 'Royal Blue', colors: ['#1e40af', '#f59e0b', '#f5f8ff'] },
  { name: 'Charcoal', colors: ['#1f2937', '#9ca3af', '#f9fafb'] },
  { name: 'Teal', colors: ['#0f766e', '#f97316', '#f0fdfa'] },
  { name: 'Plum', colors: ['#6b21a8', '#ec4899', '#fdf4ff'] },
]

/** The editor's working copy of a template (every text a plain string, always two signature slots). */
export interface CertificateDraft {
  name: string
  layout: CertificateLayout
  primary: string
  accent: string
  background: string
  /** the Kanvas company default logo (shared by every template that uses it) or the template's own */
  logoMode: 'default' | 'custom'
  customLogo: string | null
  backgroundImage: string | null
  /** the top-right logo; null: the tenant's own LMS logo */
  tenantLogo: string | null
  titleText: string
  introText: string
  showPassScore: boolean
  slots: SignatureSlot[]
  active: boolean
}

const DEFAULT_COLORS: [string, string, string] = ['#5c2d91', '#f5b800', '#ffffff']
const DEFAULT_SLOTS: SignatureSlot[] = [
  { enabled: true, title: 'HR Department', name: '', image: null },
  { enabled: true, title: 'L&D Department', name: '', image: null },
]

const HEX = /^#[0-9a-f]{6}$/i
export const isHex = (v: string) => HEX.test(v)

/**
 * The two slots (older templates only have a flat `signatures` list of titles). The primary signatory is always on:
 * every certificate is signed by at least one person; the secondary one can be turned off.
 */
function slotsOf(t: TenantCertificateTemplate): SignatureSlot[] {
  const slots: SignatureSlot[] = t.signatureDetails?.length
    ? [0, 1].map((i) => ({ image: null, ...(t.signatureDetails[i] ?? { enabled: false, title: '', name: '' }) }))
    : [0, 1].map((i) => ({ enabled: !!t.signatures[i], title: t.signatures[i] ?? '', name: '', image: null }))
  slots[0] = { ...slots[0], enabled: true }
  return slots
}

/** The editor's copy of a template; null starts a new one (Kanvas colors, classic, two signatures). */
export function draftOf(t: TenantCertificateTemplate | null): CertificateDraft {
  if (!t) {
    return {
      name: '',
      layout: 'classic',
      primary: DEFAULT_COLORS[0],
      accent: DEFAULT_COLORS[1],
      background: DEFAULT_COLORS[2],
      logoMode: 'default',
      customLogo: null,
      backgroundImage: null,
      tenantLogo: null,
      titleText: DEFAULT_TITLE,
      introText: DEFAULT_INTRO,
      showPassScore: true,
      slots: DEFAULT_SLOTS,
      active: true,
    }
  }
  const [primary, accent, background] = t.colors.length >= 3 ? t.colors : DEFAULT_COLORS
  const custom = !!t.logo && t.logo !== DEFAULT_LOGO
  return {
    name: t.name,
    layout: t.layout ?? 'classic',
    primary,
    accent,
    background,
    logoMode: custom ? 'custom' : 'default',
    customLogo: custom ? t.logo : null,
    backgroundImage: t.backgroundImage ?? null,
    tenantLogo: t.tenantLogo ?? null,
    titleText: t.titleText ?? DEFAULT_TITLE,
    introText: t.introText ?? DEFAULT_INTRO,
    showPassScore: t.showPassScore ?? true,
    slots: slotsOf(t),
    active: t.status === 'Active',
  }
}

/**
 * The enabled signature slots the certificate shows: each one as soon as any of it is filled in, so the preview follows
 * the typing (a saved template always has both the name and the designation).
 */
export const shownSlots = (d: CertificateDraft) => d.slots.filter((s) => s.enabled && (s.title.trim() || s.name.trim() || s.image))

/** The save payload. */
export function inputOf(d: CertificateDraft): CertificateTemplateInput {
  const slots = d.slots.map((s) => ({ enabled: s.enabled, title: s.title.trim(), name: s.name.trim(), image: s.image ?? null }))
  return {
    name: d.name.trim(),
    layout: d.layout,
    logo: d.logoMode === 'custom' && d.customLogo ? d.customLogo : DEFAULT_LOGO,
    backgroundImage: d.backgroundImage,
    tenantLogo: d.tenantLogo,
    colors: [d.primary, d.accent, d.background].map((c) => c.toLowerCase()),
    signatures: slots.filter((s) => s.enabled && s.title).map((s) => s.title),
    status: d.active ? 'Active' : 'Inactive',
    titleText: d.titleText.trim() || DEFAULT_TITLE,
    introText: d.introText.trim() || DEFAULT_INTRO,
    showPassScore: d.showPassScore,
    signatureDetails: slots,
  }
}

export const sameDraft = (a: CertificateDraft, b: CertificateDraft) => JSON.stringify(inputOf(a)) === JSON.stringify(inputOf(b))

export type CertificateErrors = Partial<
  Record<'name' | 'customLogo' | 'titleText' | 'introText' | 'primary' | 'accent' | 'background' | 'signatures' | `sig${0 | 1}${'Name' | 'Title' | 'Image'}`, string>
>

const SIGNER_NAME = /^[A-Za-z][A-Za-z .'-]*$/
/** The characters a new template's name may use (it starts with a letter or a number). */
const TEMPLATE_NAME = /^[A-Za-z0-9][A-Za-z0-9 &()\-.,'/]*$/
export const TEMPLATE_NAME_RULE = "Use letters, numbers, spaces and - & ( ) . , ' / only, starting with a letter or number"

/**
 * Every problem at once. `takenNames`: the other templates' names (a name is unique, and can't change once saved).
 * `newName`: the name is being chosen now, so its characters are checked too (a saved name is left as it is).
 */
export function validateCertificate(d: CertificateDraft, takenNames: string[], { newName = false } = {}): CertificateErrors {
  const e: CertificateErrors = {}
  const name = d.name.trim()
  if (!name) e.name = 'Enter a certificate template name'
  else if (name.length < 2) e.name = 'Use at least 2 characters'
  else if (name.length > LIMITS.name) e.name = `Use ${LIMITS.name} characters or fewer`
  else if (newName && !TEMPLATE_NAME.test(name)) e.name = TEMPLATE_NAME_RULE
  else if (takenNames.some((n) => n.trim().toLowerCase() === name.toLowerCase())) e.name = 'Another template already has this name'
  if (d.logoMode === 'custom' && !d.customLogo) e.customLogo = 'Upload a logo, or use the company default logo'
  if (!d.titleText.trim()) e.titleText = 'Enter the certificate title'
  if (!d.introText.trim()) e.introText = 'Enter the introductory text'
  if (!isHex(d.primary)) e.primary = 'Pick a primary color'
  if (!isHex(d.accent)) e.accent = 'Pick an accent color'
  if (!isHex(d.background)) e.background = 'Pick a page color'
  d.slots.forEach((s, i) => {
    if (!s.enabled) return
    const n = i as 0 | 1
    const off = n === 0 ? '' : ', or turn this signature off'
    if (!s.name.trim()) e[`sig${n}Name`] = `Enter the signatory name${off}`
    else if (s.name.trim().length > LIMITS.signName) e[`sig${n}Name`] = `Use ${LIMITS.signName} characters or fewer`
    else if (!SIGNER_NAME.test(s.name.trim())) e[`sig${n}Name`] = "Use letters, spaces and . - ' only"
    if (!s.title.trim()) e[`sig${n}Title`] = `Enter the designation${off}`
    else if (s.title.trim().length > LIMITS.signTitle) e[`sig${n}Title`] = `Use ${LIMITS.signTitle} characters or fewer`
  })
  if (!d.slots.some((s) => s.enabled)) e.signatures = 'Turn on at least one signature'
  return e
}

/** The editor's sections, in order; the editor's progress bar and the template list both count the filled-in ones. */
export const SECTIONS = [
  { id: 'general', label: 'General' },
  { id: 'design', label: 'Design' },
  { id: 'colors', label: 'Colors' },
  { id: 'images', label: 'Logos & Background' },
  { id: 'wording', label: 'Wording' },
  { id: 'signatures', label: 'Signatures' },
  { id: 'status', label: 'Status' },
] as const
export type SectionId = (typeof SECTIONS)[number]['id']

/** Which sections are filled in (for the progress bar). */
export function completeness(d: CertificateDraft, e: CertificateErrors): Record<SectionId, boolean> {
  // the signature image is optional: a signatory is complete with a name and a designation
  const signed = d.slots.some((s, i) => s.enabled && s.name.trim() && s.title.trim() && !e[`sig${i as 0 | 1}Name`] && !e[`sig${i as 0 | 1}Title`])
  return {
    general: !!d.name.trim() && !e.name,
    design: true,
    colors: !e.primary && !e.accent && !e.background,
    images: d.logoMode === 'default' || !!d.customLogo,
    wording: !e.titleText && !e.introText,
    signatures: signed && !e.signatures && !e.sig0Name && !e.sig0Title && !e.sig0Image && !e.sig1Name && !e.sig1Title && !e.sig1Image,
    status: true,
  }
}

/** A logo / background picture's full URL (the public route the Kanvas page uses too). */
export const pictureUrl = (value: string) => (value === SAGARSOFT_LOGO ? SAGARSOFT_LOGO : certificateImageUrl(value))

/**
 * What the certificate drawing takes for a draft: the template with placeholder learner, course, score and number
 * (a certificate to look at, not one anyone earned). `defaultLogo`: the Kanvas company default logo (null: the
 * built-in one). The top-right logo is the template's own tenant logo, or none.
 */
export function sheetOf(
  d: CertificateDraft,
  { defaultLogo, tenantCode }: { defaultLogo: string | null; tenantCode?: string },
): SheetData {
  const input = inputOf(d)
  const logo = input.logo === DEFAULT_LOGO ? (defaultLogo ?? SAGARSOFT_LOGO) : input.logo
  const logoSrc = isPicture(logo) ? pictureUrl(logo) : null
  return {
    design: d.layout,
    primary: input.colors[0],
    accent: input.colors[1],
    background: input.colors[2],
    title: input.titleText,
    intro: input.introText,
    learner: 'Learner Name',
    course: 'Sample Course Title',
    score: d.showPassScore ? '92%' : null,
    issued: dayjs().format('DD MMM YYYY'),
    validUntil: null,
    // as a real number starts: with the tenant's code, never cut (CERT where the session has none, as on the server)
    number: `${tenantCode?.trim().toUpperCase() || 'CERT'}-CERTIFICATE-NUMBER`,
    signers: shownSlots(d).map((s) => ({ title: s.title.trim(), name: s.name.trim(), src: s.image ? certificateSignatureUrl(s.image) : null })),
    logoSrc,
    logoText: logoSrc ? null : logo,
    tenantSrc: d.tenantLogo ? pictureUrl(d.tenantLogo) : null,
    // no tenant logo uploaded: nothing in its place (no "Tenant logo" box)
    tenantPlaceholder: false,
    backgroundSrc: d.backgroundImage ? pictureUrl(d.backgroundImage) : null,
  }
}
