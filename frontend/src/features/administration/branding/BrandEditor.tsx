import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Button, Input, Segmented, Switch, Tooltip } from 'antd'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowLeft,
  Building2,
  Check,
  Globe,
  IdCard,
  ImageIcon,
  ImagePlus,
  Info,
  LayoutTemplate,
  LifeBuoy,
  Palette,
  PanelLeft,
  PanelRight,
  Plus,
  RotateCcw,
  Save,
  Square,
  Trash2,
  Type,
  X,
} from 'lucide-react'
import { useNotify } from '../../../hooks/useNotify'
import { ColorCard, CountedField, Field, Section, SectionTabs, SetupProgress, type SectionState } from '../certificate/kanvasEditorParts'
import { useWorkingImage } from '../tryoutParts'
import { BrandPreview, BrandThumbnail, LoginFitProbe, type PreviewFlash, type PreviewView } from './BrandPreview'
import { LIMITS, SECTIONS, completeness, loginLayout, validateBrand, type BrandErrors, type SectionId } from './brandForm'
import { DEFAULT_HEADLINE, DEFAULT_TAGLINE, PRESETS, type BrandDraft } from './previewModel'
import { saveBrand, type ImageKey } from './saveBrand'

/*
 * Admin Panel > Branding: the editor of the login page and workspace branding. What is changed shows in the live preview;
 * Save keeps it, Reset goes back to the saved brand.
 */

type LoginPage = BrandDraft['loginPage']
type Position = NonNullable<LoginPage['logoPosition']>

const SECTION_ICONS: Record<SectionId, ReactNode> = {
  general: <IdCard size={16} />,
  assets: <ImageIcon size={16} />,
  colours: <Palette size={16} />,
  template: <LayoutTemplate size={16} />,
  login: <Type size={16} />,
  support: <LifeBuoy size={16} />,
}

const LOGO_POSITIONS: { value: Position; label: ReactNode }[] = [
  { value: 'left', label: <IconLabel icon={<AlignLeft size={14} />} label="Left" /> },
  { value: 'center', label: <IconLabel icon={<AlignCenter size={14} />} label="Center" /> },
  { value: 'right', label: <IconLabel icon={<AlignRight size={14} />} label="Right" /> },
]
const CARD_POSITIONS: { value: Position; label: ReactNode }[] = [
  { value: 'left', label: <IconLabel icon={<PanelLeft size={14} />} label="Left" /> },
  { value: 'center', label: <IconLabel icon={<Square size={13} />} label="Center" /> },
  { value: 'right', label: <IconLabel icon={<PanelRight size={14} />} label="Right" /> },
]

export const TEMPLATES: { id: LoginPage['template']; name: string; desc: string }[] = [
  { id: 'bold', name: 'Bold (default)', desc: 'A large condensed headline on the accent color, numbered points and a ruler edge' },
  { id: 'classic', name: 'Classic', desc: 'A primary-color panel beside the login card, with an optional picture' },
  { id: 'centered', name: 'Glass', desc: 'The headline and form on a see-through panel, centered over a full-page image' },
]

/** A setting -> the part of the preview that shows it (its data-hl) and its name in the "Updated" note and the changes list. */
const FLASH: Record<string, { field: string; label: string }> = {
  displayName: { field: 'displayName', label: 'Brand Name' },
  shortName: { field: '', label: 'Short Name' },
  logoUrl: { field: 'logo', label: 'Logo' },
  faviconUrl: { field: 'favicon', label: 'Favicon' },
  primaryColor: { field: 'primary', label: 'Primary Color' },
  secondaryColor: { field: 'secondary', label: 'Secondary Color' },
  accentColor: { field: 'accent', label: 'Accent Color' },
  palette: { field: 'palette', label: 'Colors' },
  loginHeroImageUrl: { field: 'hero', label: 'Login Hero Image' },
  loginHeadline: { field: 'headline', label: 'Login Page Headline' },
  loginTagline: { field: 'tagline', label: 'Login Description' },
  loginFeaturePoints: { field: 'points', label: 'Key Features' },
  supportEmail: { field: 'supportEmail', label: 'Support Email' },
  template: { field: 'template', label: 'Template' },
  eyebrow: { field: 'eyebrow', label: 'Pre-Headline' },
  cardTitle: { field: 'cardTitle', label: 'Login Card Title' },
  cardSubtitle: { field: 'cardSubtitle', label: 'Welcome Message' },
  helpText: { field: 'helpText', label: 'Login Help Text' },
  footerText: { field: 'footerText', label: 'Footer Line' },
  ruler: { field: 'ruler', label: 'Ruler Strip' },
  pictureFill: { field: 'pictureFill', label: 'Login Hero Image Placement' },
  logoPosition: { field: 'logoPosition', label: 'Logo Position' },
  cardPosition: { field: 'cardPosition', label: 'Login Card Position' },
}

/** The settings, in the order of the form, with their section. */
const TOP_CHANGES = [
  ['displayName', 'general'],
  ['shortName', 'general'],
  ['logoUrl', 'assets'],
  ['faviconUrl', 'assets'],
  ['loginHeroImageUrl', 'assets'],
  ['primaryColor', 'colours'],
  ['secondaryColor', 'colours'],
  ['accentColor', 'colours'],
  ['loginHeadline', 'login'],
  ['loginTagline', 'login'],
  ['loginFeaturePoints', 'login'],
  ['supportEmail', 'support'],
] as const satisfies readonly (readonly [keyof BrandDraft, SectionId])[]
const PAGE_CHANGES = [
  ['template', 'template'],
  ['pictureFill', 'template'],
  ['logoPosition', 'template'],
  ['cardPosition', 'template'],
  ['eyebrow', 'login'],
  ['footerText', 'login'],
  ['ruler', 'login'],
  ['cardTitle', 'login'],
  ['cardSubtitle', 'login'],
  ['helpText', 'login'],
] as const satisfies readonly (readonly [keyof LoginPage, SectionId])[]
type Change = { key: string; section: SectionId; label: string; field: string }

/** What was changed, setting by setting, against the saved brand. */
function changesBetween(base: BrandDraft, draft: BrandDraft): Change[] {
  const same = (x: unknown, y: unknown) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null)
  const norm = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : v)
  const out: Change[] = []
  const add = (key: string, section: SectionId) => out.push({ key, section, label: FLASH[key]?.label ?? key, field: FLASH[key]?.field ?? '' })
  for (const [key, section] of TOP_CHANGES) if (!same(norm(base[key]), norm(draft[key]))) add(key, section)
  for (const [key, section] of PAGE_CHANGES) if (!same(base.loginPage[key], draft.loginPage[key])) add(key, section)
  return out
}

/** The section a mistake is in (its tab is marked). */
const sectionOfError = (key: keyof BrandErrors): SectionId =>
  key === 'displayName' || key === 'shortName'
    ? 'general'
    : key === 'primaryColor' || key === 'secondaryColor' || key === 'accentColor'
      ? 'colours'
      : key === 'supportEmail'
        ? 'support'
        : 'login'

export function BrandEditor({
  initial,
  tenantName,
  domain,
  onBack,
  onSaved,
}: {
  /** the saved brand */
  initial: BrandDraft
  tenantName: string
  domain: string
  onBack: () => void
  /** after a save, once the saved brand should be shown */
  onSaved: () => Promise<void>
}) {
  const notify = useNotify()
  const [draft, setDraft] = useState<BrandDraft>(initial)
  const [view, setView] = useState<PreviewView>('signin')
  const [tab, setTab] = useState<'all' | SectionId>('all')
  /** the names of the pictures picked here (shown on their tiles); the pictures are only blob: URLs in this browser */
  const [picked, setPicked] = useState<Partial<Record<ImageKey, string>>>({})
  const files = useRef<Partial<Record<ImageKey, File>>>({})
  const [saving, setSaving] = useState(false)
  const blobs = useRef<string[]>([])
  useEffect(() => () => blobs.current.forEach((u) => URL.revokeObjectURL(u)), [])

  // a picture whose file is gone shows as an empty slot, not a broken-image icon
  const logo = useWorkingImage(draft.logoUrl)
  const favicon = useWorkingImage(draft.faviconUrl)
  const hero = useWorkingImage(draft.loginHeroImageUrl)
  const shown: BrandDraft = { ...draft, logoUrl: logo, faviconUrl: favicon, loginHeroImageUrl: hero }

  const allErrors = validateBrand(shown)
  // a name the brand leaves empty is only flagged once it is changed here (Kanvas flags a missing name on Save)
  const errors: BrandErrors = { ...allErrors }
  for (const key of ['displayName', 'shortName'] as const) if (!draft[key].trim() && draft[key] === initial[key]) delete errors[key]
  /** How far the login page's content runs past the screen (px): text too long for the layout would make it scroll. */
  const [overflow, setOverflow] = useState(0)
  const tooTall = overflow > 1
  const complete = { ...completeness(shown, allErrors), ...(tooTall ? { login: false } : null) }
  const done = Object.values(complete).filter(Boolean).length
  const missing = SECTIONS.filter((sec) => !complete[sec.id])
  const errorSections = new Set(Object.keys(errors).map((k) => sectionOfError(k as keyof BrandErrors)))
  if (tooTall) errorSections.add('login')
  const sectionStates = Object.fromEntries(
    SECTIONS.map((sec) => [sec.id, errorSections.has(sec.id) ? 'error' : complete[sec.id] ? 'done' : 'todo']),
  ) as Record<SectionId, SectionState>
  const changes = useMemo(() => changesBetween(initial, draft), [initial, draft])
  const changedFields = useMemo(() => [...new Set(changes.map((c) => c.field).filter(Boolean))], [changes])
  const changedSections = new Set(changes.map((c) => c.section))

  /** The setting just changed: the preview lights up where it shows, and names it for a moment. */
  const [flash, setFlash] = useState<(PreviewFlash & { label: string }) | null>(null)
  const light = (key: string) => {
    const f = FLASH[key]
    if (f?.field) setFlash((prev) => ({ ...f, n: (prev?.n ?? 0) + 1 }))
  }
  useEffect(() => {
    if (!flash) return
    const t = window.setTimeout(() => setFlash(null), 1800)
    return () => window.clearTimeout(t)
  }, [flash])

  const set = <K extends keyof BrandDraft>(key: K, value: BrandDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }))
    light(key)
  }
  /** The sign-in layout and its wording; like every sign-in edit it switches the preview to the sign-in page. */
  const setLogin = <K extends keyof LoginPage>(key: K, value: LoginPage[K]) => {
    setDraft((d) => ({ ...d, loginPage: { ...d.loginPage, [key]: value } }))
    setView('signin')
    light(key)
  }
  const setSignIn = <K extends keyof BrandDraft>(key: K, value: BrandDraft[K]) => {
    set(key, value)
    setView('signin')
  }
  const setImage = (key: ImageKey, file: File | null) => {
    files.current[key] = file ?? undefined
    if (file) {
      const url = URL.createObjectURL(file)
      blobs.current.push(url)
      setPicked((p) => ({ ...p, [key]: file.name }))
      ;(key === 'loginHeroImageUrl' ? setSignIn : set)(key, url)
    } else {
      setPicked((p) => ({ ...p, [key]: undefined }))
      set(key, null)
    }
  }
  const reset = () => {
    setDraft(initial)
    setPicked({})
    files.current = {}
    setFlash(null)
  }
  const invalid = Object.keys(allErrors).length > 0 || tooTall
  const save = async () => {
    setSaving(true)
    try {
      await saveBrand(draft, files.current)
      await onSaved()
      notify.success('Branding saved.')
      onBack()
    } catch (e) {
      notify.error(e, 'Branding Not Saved')
      setSaving(false)
    }
  }

  // Glass is a centered page only: its tile shows when the card is in the center.
  const glassOffered = draft.loginPage.cardPosition === 'center' || draft.loginPage.template === 'centered'
  const points = draft.loginFeaturePoints
  /** What the chosen layout shows: the Login Page Content section lists only those fields. */
  const layout = loginLayout(draft.loginPage)
  /** Key features entered for a side-card layout: a centered one does not show them. */
  const pointsHidden = !layout.points && points.some((p) => p.title.trim() || p.text.trim())
  /** The texts the chosen layout shows, named as on the form: the ones to shorten when the page is too tall. */
  const shortenable = [
    'Login Page Headline',
    'Login Description',
    ...(layout.points ? ['Key Features'] : []),
    ...(layout.boldExtras ? ['Footer Line'] : []),
    'Welcome Message',
    'Login Help Text',
  ]
  const setPoint = (i: number, key: 'title' | 'text', value: string) =>
    setSignIn(
      'loginFeaturePoints',
      points.map((p, j) => (j === i ? { ...p, [key]: value } : p)),
    )
  const accent = draft.accentColor ?? draft.primaryColor
  const accentOwn = !!draft.accentColor && draft.accentColor.toLowerCase() !== draft.primaryColor.toLowerCase()
  const brandName = initial.displayName || tenantName

  return (
    <div className="kce bt">
      <LoginFitProbe d={shown} onOverflow={setOverflow} />
      <div className="be-page">
        <div className="mb-2">
          <Button type="link" className="px-0" icon={<ArrowLeft size={14} />} onClick={onBack}>
            Branding
          </Button>
        </div>
        <div className="be-hero">
          <div className="be-hero-main">
            <span className="bt-hero-logo" aria-hidden="true">
              {logo ? <img src={logo} alt="" /> : <b style={{ background: draft.primaryColor }}>{brandName.charAt(0).toUpperCase()}</b>}
            </span>
            <div className="be-hero-text">
              <div className="be-title-row">
                <h2 className="be-title font-display text-truncate">{brandName}</h2>
                <span className="be-hero-status">
                  <i aria-hidden="true" />
                  Active
                </span>
              </div>
              <div className="be-meta">
                <span className="be-meta-item">
                  <Building2 size={14} />
                  <span className="text-truncate">{tenantName}</span>
                </span>
                <span className="be-meta-dot" aria-hidden="true" />
                <span className="be-meta-item">
                  <Globe size={14} />
                  <span className="text-truncate">{domain}</span>
                </span>
              </div>
              <p className="bt-hero-note">
                <Info size={14} aria-hidden="true" />
                <span>The preview shows your changes as you make them. Save to show them on your login page and workspace.</span>
              </p>
            </div>
            <SetupProgress done={done} total={SECTIONS.length} missing={missing} onOpen={setTab} />
          </div>
          <SectionTabs sections={SECTIONS} icons={SECTION_ICONS} tab={tab} onTab={setTab} changed={changedSections} states={sectionStates} />
        </div>

        <div className="be-grid">
          <div className="be-form">
            <Section n={1} id="general" tab={tab} title="General Information" desc="The names learners see across the platform">
              <div className="be-fields">
                <Field label="Brand Name" required error={errors.displayName}>
                  <Input
                    value={draft.displayName}
                    maxLength={LIMITS.displayName}
                    placeholder="e.g. Brand One Technologies"
                    status={errors.displayName ? 'error' : undefined}
                    onChange={(e) => set('displayName', e.target.value)}
                  />
                  {!errors.displayName && <p className="be-help">Name displayed across the platform.</p>}
                </Field>
                <Field label="Short Name" required error={errors.shortName}>
                  <Input
                    value={draft.shortName}
                    maxLength={LIMITS.shortName}
                    placeholder="e.g. Brand One"
                    status={errors.shortName ? 'error' : undefined}
                    onChange={(e) => set('shortName', e.target.value)}
                  />
                  {!errors.shortName && <p className="be-help">Its first letter is shown when the menu is collapsed.</p>}
                </Field>
              </div>
            </Section>

            <Section n={2} id="assets" tab={tab} title="Brand Assets" desc="Drag a file onto a tile, or click a tile to browse">
              <div className="be-assets">
                <AssetTile kind="logo" label="Logo" src={logo} name={picked.logoUrl} onFile={(f) => setImage('logoUrl', f)} onError={notify.error} />
                <AssetTile
                  kind="icon"
                  label="Favicon"
                  src={favicon}
                  name={picked.faviconUrl}
                  tabTitle={draft.displayName.trim()}
                  onFile={(f) => setImage('faviconUrl', f)}
                  onError={notify.error}
                />
                <AssetTile kind="picture" label="Login Hero Image" src={hero} name={picked.loginHeroImageUrl} onFile={(f) => setImage('loginHeroImageUrl', f)} onError={notify.error} />
              </div>
            </Section>

            <Section n={3} id="colours" tab={tab} title="Brand Colors" desc="Select a color or enter a HEX code.">
              <div className="be-colors">
                <ColorCard label="Primary" role="Panels, headings" value={draft.primaryColor} onChange={(v) => set('primaryColor', v.toLowerCase())} />
                <ColorCard label="Secondary" role="Supporting color" value={draft.secondaryColor} onChange={(v) => set('secondaryColor', v.toLowerCase())} />
                <ColorCard
                  label="Accent"
                  role={accentOwn ? 'Highlights and actions' : 'Linked to Primary'}
                  value={accent}
                  onChange={(v) => set('accentColor', v.toLowerCase())}
                  onReset={accentOwn ? () => set('accentColor', null) : undefined}
                />
              </div>
              <div className="be-palettes">
                <div className="be-palettes-head">
                  <span>Quick Palettes</span>
                  <span className="be-palettes-hint">Sets all three colors</span>
                </div>
                <div className="be-palette-grid">
                  {PRESETS.map((p) => {
                    const active =
                      p.primary === draft.primaryColor.toLowerCase() && p.secondary === draft.secondaryColor.toLowerCase() && (p.accent ?? p.primary) === accent.toLowerCase()
                    return (
                      <button
                        key={p.name}
                        type="button"
                        className={`be-palette${active ? ' is-active' : ''}`}
                        aria-pressed={active}
                        aria-label={`${p.name} palette`}
                        onClick={() => {
                          setDraft((d) => ({ ...d, primaryColor: p.primary, secondaryColor: p.secondary, accentColor: p.accent }))
                          light('palette')
                        }}
                      >
                        <span className="be-palette-strip" aria-hidden="true">
                          <i style={{ background: p.primary }} />
                          <i style={{ background: p.secondary }} />
                          <i style={{ background: p.accent ?? p.primary }} />
                        </span>
                        <span className="be-palette-name">
                          <span className="text-truncate">{p.name}</span>
                          {active && <Check size={13} strokeWidth={2.75} />}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </Section>

            <Section n={4} id="template" tab={tab} title="Login Page Template" desc="Choose how the tenant login page is displayed.">
              <div className={`be-templates${glassOffered ? '' : ' is-two'}`} role="radiogroup" aria-label="Login Page Template">
                {TEMPLATES.filter((t) => t.id !== 'centered' || glassOffered).map((t) => {
                  const active = draft.loginPage.template === t.id
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`be-template${active ? ' is-active' : ''}`}
                      onClick={() => {
                        // the glass panel starts in the center; the split layouts keep the card's side
                        if (t.id === 'centered' && draft.loginPage.template !== 'centered') setLogin('cardPosition', 'center')
                        setLogin('template', t.id)
                      }}
                    >
                      <span className="be-template-thumb">
                        <BrandThumbnail d={{ ...shown, loginPage: { ...draft.loginPage, template: t.id } }} tenantName={tenantName} />
                      </span>
                      <span className="be-template-body">
                        <strong>
                          {t.name}
                          {active && <Check size={14} strokeWidth={2.75} />}
                        </strong>
                        <span>{t.desc}</span>
                      </span>
                    </button>
                  )
                })}
              </div>
              <div className="be-layout">
                {draft.loginPage.template !== 'centered' && draft.loginPage.cardPosition !== 'center' && (
                  <LayoutRow label="Login Hero Image" hint={hero ? 'Behind the login panel only, or across the full page.' : 'Choose a login hero image in Brand Assets first.'}>
                    <Segmented<NonNullable<LoginPage['pictureFill']>>
                      value={draft.loginPage.pictureFill ?? 'panel'}
                      disabled={!hero}
                      onChange={(v) => setLogin('pictureFill', v)}
                      options={[
                        { value: 'panel', label: 'Login Panel' },
                        { value: 'page', label: 'Full Page' },
                      ]}
                    />
                  </LayoutRow>
                )}
                <LayoutRow
                  label="Logo"
                  hint={draft.loginPage.template !== 'centered' && draft.loginPage.cardPosition !== 'center' ? 'At the top of the login panel.' : 'At the top of the page.'}
                >
                  <Segmented<Position> value={draft.loginPage.logoPosition ?? 'left'} onChange={(v) => setLogin('logoPosition', v)} options={LOGO_POSITIONS} />
                </LayoutRow>
                <LayoutRow
                  label="Login Card Position"
                  hint={
                    draft.loginPage.template === 'centered'
                      ? 'The Glass template keeps the login card in the center. Choose Bold or Classic to place it left or right.'
                      : 'Choose the position of the login card.'
                  }
                >
                  <Segmented<Position>
                    value={draft.loginPage.cardPosition ?? 'right'}
                    onChange={(v) => setLogin('cardPosition', v)}
                    options={CARD_POSITIONS.map((o) => ({ ...o, disabled: draft.loginPage.template === 'centered' && o.value !== 'center' }))}
                  />
                </LayoutRow>
                {(draft.loginPage.template === 'centered' || draft.loginPage.cardPosition === 'center') && (
                  <p className="be-layout-note">
                    {draft.loginPage.template === 'centered'
                      ? 'In this template the login hero image fills the whole page.'
                      : 'With the card in the center, the login hero image fills the whole page.'}
                  </p>
                )}
                {tooTall && (
                  <p className="be-layout-note is-warn">
                    The login text is too long for this layout, so the page would scroll.{' '}
                    <button type="button" className="be-link-btn" onClick={() => setTab('login')}>
                      Shorten it in Login Page Content
                    </button>
                    , or choose a layout with more room.
                  </p>
                )}
              </div>
            </Section>

            <Section n={5} id="login" tab={tab} title="Login Page Content" desc="Content displayed to learners on the login page.">
              <div className="d-flex flex-column gap-3">
                <p className="be-layout-hint m-0">
                  Showing the fields used by the <strong>{layout.name}</strong> template
                  {layout.name === 'Glass' ? '' : layout.centered ? ' with the card in the center' : ' with the card on the side'}.{' '}
                  {layout.points
                    ? 'Key features show in the login panel beside the card.'
                    : 'The card sits in the middle of the page, so this layout has no key features. Place the card left or right to add them.'}
                </p>
                {pointsHidden && <p className="be-layout-hint is-warn m-0">The key features entered are not part of this layout, so the login page does not show them.</p>}
                {tooTall && (
                  <p className="be-layout-hint is-warn m-0" role="status">
                    <strong>Too much text for this layout.</strong> The login page runs {overflow}px past the screen, so learners would have to scroll. Shorten{' '}
                    {shortenable.slice(0, -1).join(', ')} or {shortenable[shortenable.length - 1]} until this note goes away.
                  </p>
                )}
                <div className="be-subhead">{layout.panelLabel}</div>
                <CountedField label="Pre-Headline" count={draft.loginPage.eyebrow.trim().length} max={LIMITS.eyebrow} error={errors.eyebrow}>
                  <Input
                    value={draft.loginPage.eyebrow}
                    maxLength={LIMITS.eyebrow}
                    placeholder="Small capitals above the headline, e.g. SAGARSOFT CAPABILITY SYSTEM"
                    onChange={(e) => setLogin('eyebrow', e.target.value)}
                  />
                </CountedField>
                <CountedField label="Login Page Headline" count={draft.loginHeadline.trim().length} max={LIMITS.headline} error={errors.loginHeadline}>
                  <Input value={draft.loginHeadline} maxLength={LIMITS.headline} placeholder={DEFAULT_HEADLINE} onChange={(e) => setSignIn('loginHeadline', e.target.value)} />
                </CountedField>
                <CountedField label="Login Description" count={draft.loginTagline.trim().length} max={LIMITS.tagline} error={errors.loginTagline}>
                  <Input.TextArea
                    value={draft.loginTagline}
                    maxLength={LIMITS.tagline}
                    autoSize={{ minRows: 3, maxRows: 6 }}
                    placeholder={DEFAULT_TAGLINE}
                    onChange={(e) => setSignIn('loginTagline', e.target.value)}
                  />
                </CountedField>
                {layout.points && (
                <CountedField label="Key Features" count={points.length} max={LIMITS.points} unit="features">
                  <div className="d-flex flex-column gap-2">
                    {points.map((p, i) => (
                      <div key={i}>
                        <div className="be-point">
                          <span className="be-point-tick" aria-hidden="true">
                            <Check size={12} strokeWidth={3} />
                          </span>
                          <div className="be-point-fields">
                            <Input
                              value={p.title}
                              maxLength={LIMITS.pointTitle}
                              placeholder="Feature title, e.g. Easy to use"
                              aria-label={`Feature ${i + 1} title`}
                              onChange={(e) => setPoint(i, 'title', e.target.value)}
                            />
                            <Input
                              value={p.text}
                              maxLength={LIMITS.pointText}
                              placeholder="Short description (optional)"
                              aria-label={`Feature ${i + 1} description`}
                              onChange={(e) => setPoint(i, 'text', e.target.value)}
                            />
                          </div>
                          <Button
                            type="text"
                            size="small"
                            icon={<X size={14} />}
                            aria-label={`Remove feature ${i + 1}`}
                            onClick={() =>
                              setSignIn(
                                'loginFeaturePoints',
                                points.filter((_, j) => j !== i),
                              )
                            }
                          />
                        </div>
                        {errors[`point${i}`] && (
                          <div data-field-error className="brand-error">
                            {errors[`point${i}`]}
                          </div>
                        )}
                      </div>
                    ))}
                    {points.length < LIMITS.points && (
                      <Button type="dashed" icon={<Plus size={14} />} onClick={() => setSignIn('loginFeaturePoints', [...points, { title: '', text: '' }])}>
                        Add Feature
                      </Button>
                    )}
                    {points.length > 0 && (
                      <p className="be-help m-0">{layout.boldExtras ? 'Shown as numbered points in the login panel.' : 'Shown as a list in the login panel.'}</p>
                    )}
                  </div>
                </CountedField>
                )}
                {layout.boldExtras && (
                  <>
                    <CountedField label="Footer Line" count={draft.loginPage.footerText.trim().length} max={LIMITS.footerText} error={errors.footerText}>
                      <Input
                        value={draft.loginPage.footerText}
                        maxLength={LIMITS.footerText}
                        placeholder="e.g. Practitioner-built courses powered by the Sagarsoft Enterprise Capability Collective"
                        onChange={(e) => setLogin('footerText', e.target.value)}
                      />
                    </CountedField>
                    <label className="be-status">
                      <Switch checked={draft.loginPage.ruler} onChange={(v) => setLogin('ruler', v)} />
                      <span>
                        <strong>Ruler Strip</strong>
                        <span>A tape-measure edge along the bottom of the {layout.centered ? 'page' : 'login panel'}.</span>
                      </span>
                    </label>
                  </>
                )}

                <div className="be-subhead mt-2">{layout.name === 'Glass' ? 'Login Form' : 'Login Card'}</div>
                <div className="be-fields">
                  <CountedField label="Login Card Title" count={draft.loginPage.cardTitle.trim().length} max={LIMITS.cardTitle} error={errors.cardTitle}>
                    <Input
                      value={draft.loginPage.cardTitle}
                      maxLength={LIMITS.cardTitle}
                      placeholder={layout.defaultCardTitle}
                      onChange={(e) => setLogin('cardTitle', e.target.value)}
                    />
                  </CountedField>
                  <CountedField label="Welcome Message" count={draft.loginPage.cardSubtitle.trim().length} max={LIMITS.cardSubtitle} error={errors.cardSubtitle}>
                    <Input
                      value={draft.loginPage.cardSubtitle}
                      maxLength={LIMITS.cardSubtitle}
                      placeholder="e.g. Welcome to the Sagarsoft Capability System."
                      onChange={(e) => setLogin('cardSubtitle', e.target.value)}
                    />
                  </CountedField>
                </div>
                <CountedField label="Login Help Text" count={draft.loginPage.helpText.trim().length} max={LIMITS.helpText} error={errors.helpText}>
                  <Input
                    value={draft.loginPage.helpText}
                    maxLength={LIMITS.helpText}
                    placeholder="Under the form, e.g. Need access? Contact your manager or Learning and Development."
                    onChange={(e) => setLogin('helpText', e.target.value)}
                  />
                </CountedField>
              </div>
            </Section>

            <Section n={6} id="support" tab={tab} title="Support" desc="Support information for learners signing in.">
              <Field label="Support Email" optional error={errors.supportEmail}>
                <Input
                  type="email"
                  value={draft.supportEmail}
                  placeholder="support@brand.com"
                  status={errors.supportEmail ? 'error' : undefined}
                  onChange={(e) => setSignIn('supportEmail', e.target.value)}
                />
                <p className="be-help">Shown under the login form: “Need help signing in? Contact …”</p>
              </Field>
            </Section>
          </div>

          <aside className="be-aside">
            <div className={`be-savecard${changes.length ? ' is-dirty' : ''}`}>
              <span className="be-savecard-state" role="status">
                {changes.length ? <i aria-hidden="true" /> : <Check size={14} strokeWidth={2.5} aria-hidden="true" />}
                <span>{changes.length ? `${changes.length} unsaved ${changes.length === 1 ? 'change' : 'changes'}` : 'All changes saved'}</span>
              </span>
              <Button icon={<RotateCcw size={14} />} disabled={!changes.length} onClick={reset}>
                Reset
              </Button>
              <Button type="primary" icon={<Save size={14} />} disabled={!changes.length || invalid} loading={saving} onClick={save}>
                Save
              </Button>
              {changes.length > 0 && invalid && <span className="bt-savecard-note">Fix the marked sections to save.</span>}
              {changes.length > 0 && (
                <div className="be-changes" aria-label="Unsaved changes">
                  {changes.map((c) => (
                    <Tooltip key={c.key} title={c.field ? 'Show in Preview' : 'Open Section'}>
                      <button
                        type="button"
                        className="be-change"
                        onClick={() => {
                          setTab(c.section)
                          if (c.field) {
                            if (c.section === 'login' || c.section === 'template' || c.key === 'loginHeroImageUrl' || c.key === 'supportEmail') setView('signin')
                            light(c.key)
                          }
                        }}
                      >
                        {c.label}
                      </button>
                    </Tooltip>
                  ))}
                </div>
              )}
            </div>
            <div className="be-preview">
              <div className="be-preview-head">
                <span className="be-live">
                  <i aria-hidden="true" />
                  Live preview
                  {flash && (
                    <span key={flash.n} className="be-updated" role="status">
                      Updated · {flash.label}
                    </span>
                  )}
                </span>
              </div>
              <div className="be-preview-stage">
                <BrandPreview d={shown} tenantName={tenantName} domain={domain} view={view} flash={flash} changed={changedFields} onViewChange={setView} />
              </div>
              <div className="be-preview-foot">
                <div className="d-flex align-items-center gap-2 flex-wrap">
                  {[draft.primaryColor, draft.secondaryColor, accent].map((c, i) => (
                    <span key={i} className="be-hex">
                      <i style={{ background: c }} />
                      {c.toUpperCase()}
                    </span>
                  ))}
                </div>
                <span className="be-state">Active</span>
              </div>
            </div>
            <p className="be-preview-note">The preview updates as you type, showing your login page and workspace.</p>
          </aside>
        </div>
      </div>
    </div>
  )
}

/** What each picture may be; the type and size are checked here, the pixel size by the server when it is saved. */
const RULES = {
  logo: { label: 'logo', extensions: ['.png', '.svg', '.webp'], maxBytes: 1024 * 1024, maxText: '1 MB', formats: 'a PNG, SVG or WebP image', spec: 'PNG, SVG, WebP • 600 × 160 px • Max 1 MB' },
  icon: { label: 'favicon', extensions: ['.ico', '.png'], maxBytes: 250 * 1024, maxText: '250 KB', formats: 'an ICO or PNG image', spec: 'ICO, PNG • 32 × 32 px • Max 250 KB' },
  picture: {
    label: 'login hero image',
    extensions: ['.jpg', '.jpeg', '.png', '.webp'],
    maxBytes: 2 * 1024 * 1024,
    maxText: '2 MB',
    formats: 'a JPG, PNG or WebP image',
    spec: 'JPG, PNG, WebP • 1920 × 1080 px • Max 2 MB',
  },
} as const
type TileKind = keyof typeof RULES

function problemWith(file: File, kind: TileKind): string | null {
  const rule = RULES[kind]
  const dot = file.name.lastIndexOf('.')
  const ext = dot < 0 ? '' : file.name.slice(dot).toLowerCase()
  if (!(rule.extensions as readonly string[]).includes(ext)) return `The ${rule.label} must be ${rule.formats}.`
  if (file.size > rule.maxBytes) return `The ${rule.label} is larger than ${rule.maxText}.`
  if (file.size === 0) return 'The file is empty.'
  return null
}

/** One brand picture as Kanvas's asset tile: drop a file on it, click it, or Choose / Replace. Uploaded when the brand is saved. */
function AssetTile({
  kind,
  label,
  src,
  name,
  tabTitle,
  onFile,
  onError,
}: {
  kind: TileKind
  label: string
  src: string | null
  /** the picked file's name (a picture tried here) */
  name?: string
  /** the browser tab text next to the icon */
  tabTitle?: string
  onFile: (file: File | null) => void
  onError: (err: unknown, title: string) => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  // the picture's pixel size, for the picture it was read from (a new picture shows none until it has loaded)
  const [size, setSize] = useState<{ src: string; w: number; h: number } | null>(null)
  const rule = RULES[kind]
  const take = (file: File | undefined) => {
    if (!file) return
    const problem = problemWith(file, kind)
    if (problem) onError(new Error(problem), 'Could Not Use This Image')
    else onFile(file)
  }
  const browse = () => ref.current?.click()
  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    take(e.dataTransfer.files[0])
  }
  const hint = over ? 'Drop to use it' : 'Drag and drop or click to choose'
  return (
    <div
      className={`be-asset is-${kind}${over ? ' is-over' : ''}${src ? '' : ' is-empty'}`}
      onDragOver={(e) => {
        e.preventDefault()
        setOver(true)
      }}
      // moving over the tile's own image or buttons fires dragleave too: only leaving the tile ends the highlight
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={onDrop}
    >
      <input
        ref={ref}
        type="file"
        accept={rule.extensions.join(',')}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = '' // the same file may be picked again
          take(file)
        }}
      />
      <div className="be-asset-view">
        <button type="button" className="be-asset-hit" onClick={browse} aria-label={`${src ? 'Replace' : 'Choose'} ${label.toLowerCase()}`}>
          {kind === 'icon' ? (
            <span className="be-asset-tab">
              <span className="be-asset-tabpill">
                <img src={src ?? '/favicon.png'} alt="" />
                <span className="text-truncate">{tabTitle || 'Browser tab'}</span>
              </span>
              <span className="be-asset-tabcap">{src ? 'Browser tab' : hint}</span>
            </span>
          ) : src ? (
            <img src={src} alt="" onLoad={(e) => setSize({ src, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
          ) : (
            <span className="be-asset-empty">
              <ImagePlus size={20} />
              <span>{hint}</span>
            </span>
          )}
        </button>
        {kind === 'picture' && src && size?.src === src && (
          <span className="be-asset-dims">
            {size.w} × {size.h}
          </span>
        )}
        {src && (
          <span className="be-asset-tools">
            <Tooltip title="Remove">
              <button type="button" className="is-danger" onClick={() => onFile(null)} aria-label={`Remove ${label.toLowerCase()}`}>
                <Trash2 size={13} />
              </button>
            </Tooltip>
          </span>
        )}
      </div>
      <div className="be-asset-foot">
        <div className="min-w-0">
          <div className="be-asset-label">{label}</div>
          {name ? <div className="be-asset-spec text-truncate">{name}</div> : <div className="be-asset-spec">{rule.spec}</div>}
        </div>
        <Button size="small" className="be-asset-btn" onClick={browse}>
          {src ? 'Replace' : 'Choose'}
        </Button>
      </div>
    </div>
  )
}

/** One "where it goes" setting under the template tiles: its name and a hint, then its choices. */
function LayoutRow({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <div className="be-layout-row">
      <span className="be-layout-text">
        <strong>{label}</strong>
        <span>{hint}</span>
      </span>
      {children}
    </div>
  )
}

function IconLabel({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <span className="be-icon-label">
      {icon}
      {label}
    </span>
  )
}
