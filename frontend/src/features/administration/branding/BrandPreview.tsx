/*
 * Copied from kavas_frontend src/components/branding/BrandPreview.tsx (Kanvas's Branding page preview), which draws this
 * app's LoginPage and workspace for a brand. Keep the two in step when either changes.
 */
import { ProductName } from '../../../components/ui/ProductName'
import { isCompanyName } from '../../../brand/brandIdentity'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { ArrowRight, Award, Bell, BookOpen, Building2, CalendarDays, ChartColumn, Check, Eye, FolderOpen, LayoutDashboard, Lock, CirclePlay, Settings } from 'lucide-react'
import { brandImageSrc, type BrandDraft } from './previewModel'
import { loginLayout } from './brandForm'
import { alpha, brandPalette, type Palette } from '../../../brand/palette'
import './BrandPreview.css'

export type PreviewView = 'signin' | 'workspace'

/** A usable support address (as LoginPage checks it). */
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/

/**
 * The setting just changed in the editor; the parts of the preview that show it light up for a moment. Each part
 * names the settings it shows in `data-hl` (space-separated); "palette" is all three colours. `n` counts the
 * changes, so typing on keeps the light on.
 */
export type PreviewFlash = { field: string; n: number }
const FLASH_MS = 1600

/** The two pages the preview shows, as tabs in its browser window (the tenant app's own paths). */
const PAGES: { view: PreviewView; label: string; path: string }[] = [
  { view: 'signin', label: 'Login Page', path: '/login' },
  { view: 'workspace', label: 'Workspace', path: '/' },
]

/** The desktop screen each preview is drawn at, then scaled down to fit: the tenant app's own layout at that width. */
const SCREEN = { width: 1280, height: 800 }

/** The tenant app's --shell-* colours for this brand, scoped to the preview element. */
function shellVars(p: Palette): CSSProperties {
  const vars: Record<string, string> = {}
  for (const [key, value] of Object.entries(p)) vars[`--shell-${key.replace(/[A-Z]|\d+/g, (m) => `-${m.toLowerCase()}`)}`] = value
  vars['--shell-soft'] = alpha(p.primary, 0.08)
  vars['--shell-dots'] = alpha(p.primary, 0.08)
  vars['--shell-glow'] = alpha(p.primary, 0.35)
  return vars as CSSProperties
}

export const usePalette = (d: Pick<BrandDraft, 'primaryColor' | 'accentColor'>) =>
  useMemo(() => brandPalette(d.primaryColor, d.accentColor), [d.primaryColor, d.accentColor])

/**
 * Draws `children` at a fixed screen width and scales it to the width it is given (never above 100%). The screen is
 * `height` tall; with `grow` that is its least height and it gets taller with its content, like a page that scrolls.
 */
function Scaled({ width, height, grow = false, children }: { width: number; height: number; grow?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const screenRef = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ scale: 0, height })
  useLayoutEffect(() => {
    const el = ref.current
    const screen = screenRef.current
    if (!el || !screen) return
    const fit = () => setBox({ scale: Math.min(1, el.clientWidth / width), height: screen.offsetHeight })
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    ro.observe(screen)
    return () => ro.disconnect()
  }, [width])
  return (
    <div ref={ref} className="bp-scaler" style={{ height: box.height * box.scale }}>
      <div
        ref={screenRef}
        className={`bp-screen${grow ? ' is-grow' : ''}`}
        style={{ width, ...(grow ? { minHeight: height } : { height }), transform: `scale(${box.scale})` }}
      >
        {children}
      </div>
    </div>
  )
}

/** The key features the page shows: none in a centered layout (as LoginPage draws it). */
const pointsOf = (d: BrandDraft) =>
  loginLayout(d.loginPage).points ? d.loginFeaturePoints.filter((p) => p.title.trim() || p.text.trim()) : []

/** The tenant's sign-in page (kanvas_tenant_lms_frontend LoginPage) in the brand's layout. */
function SignInScreen({ d, palette }: { d: BrandDraft; palette: Palette }) {
  const { template, cardPosition } = d.loginPage
  if (template === 'centered') return <CenteredSignIn d={d} />
  // a centered card: each layout's own centered page (the headline and the paragraph stay, above the card)
  if (cardPosition === 'center') return template === 'bold' ? <BoldCentered d={d} palette={palette} /> : <ClassicCentered d={d} />
  return template === 'bold' ? <BoldSignIn d={d} palette={palette} /> : <ClassicSignIn d={d} />
}

const supportOf = (d: BrandDraft) => {
  const email = d.supportEmail.trim()
  return email && EMAIL.test(email) ? email : null
}

/** Where the picture, the logo and the sign-in card go in the two split layouts (a centered card has its own pages). */
function layoutOf(d: BrandDraft) {
  const page = d.loginPage
  const hero = brandImageSrc(d.loginHeroImageUrl)
  const pagePicture = hero && page.pictureFill === 'page' ? hero : null
  return {
    hero,
    pagePicture,
    panelPicture: hero && !pagePicture ? hero : null,
    className: [`is-card-${page.cardPosition}`, `is-logo-${page.logoPosition}`, pagePicture ? 'is-picture-page' : ''].filter(Boolean).join(' '),
  }
}

/** The brand's logo as it is (transparent where its file is), or the Sagarsoft logo: the same in both layouts. */
function SignInLogo({ logo, fallback }: { logo: string | null; fallback: string }) {
  return logo ? <img className="bp-brand-logo" src={logo} alt="" /> : <span className="auth-lockup"><img className="bp-default-logo" src={fallback} alt="" /><ProductName /></span>
}

/** LoginPage's classic layout: a brand-color panel beside the sign-in card. */
function ClassicSignIn({ d }: { d: BrandDraft }) {
  const logo = brandImageSrc(d.logoUrl)
  const layout = layoutOf(d)
  const points = pointsOf(d)
  const email = supportOf(d)
  const page = d.loginPage
  return (
    <div className={`bp-auth ${layout.className}`} data-hl="template">
      {layout.pagePicture && <img className="bp-page-picture" src={layout.pagePicture} alt="" data-hl="hero pictureFill" />}
      <div className={`bp-auth-left${layout.hero ? ' has-picture' : ''}`} data-hl="primary">
        {layout.panelPicture && <img className="bp-auth-picture" src={layout.panelPicture} alt="" data-hl="hero pictureFill" />}
        <div className="bp-auth-logo" data-hl="logo logoPosition">
          <SignInLogo logo={logo} fallback="/sagarsoft-logo-white.png" />
        </div>
        <div className="bp-hero-wrap">
          <div className="bp-hero">
            {page.eyebrow.trim() && (
              <div className="bp-eyebrow" data-hl="eyebrow">
                {page.eyebrow}
              </div>
            )}
            {d.loginHeadline.trim() && (
              <h2 data-hl="headline">{d.loginHeadline}</h2>
            )}
            {d.loginTagline.trim() && (
              <p data-hl="tagline">{d.loginTagline}</p>
            )}
            {points.length > 0 && (
              <ul className="bp-points" data-hl="points">
                {points.map((p, i) => (
                  <li key={i}>
                    {p.title.trim() && <strong>{p.title}</strong>}
                    {p.text.trim() && <span>{p.text}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
      <div className="bp-auth-right" data-hl="secondary">
        <div className="bp-auth-inner">
          <h1 className="bp-auth-heading" data-hl="cardTitle">
            {page.cardTitle.trim() || 'Log in to your account'}
          </h1>
          {page.cardSubtitle.trim() && (
            <p className="bp-auth-subheading" data-hl="cardSubtitle">
              {page.cardSubtitle}
            </p>
          )}
          <div className="bp-auth-card" data-hl="cardPosition">
            <div className="bp-label">Employee ID or Email</div>
            <div className="bp-input is-focused">
              <span className="bp-placeholder">Employee ID or email</span>
            </div>
            <div className="bp-label">Password</div>
            <div className="bp-input">
              <span className="bp-dots-text">••••••••</span>
              <Eye size={16} className="bp-input-icon" />
            </div>
            <div className="bp-signin" data-hl="accent">
              Sign in
            </div>
          </div>
          {page.helpText.trim() && (
            <p className="bp-auth-help" data-hl="helpText">
              {page.helpText}
            </p>
          )}
          {email && (
            <p className="bp-auth-help" data-hl="supportEmail">
              Need help signing in? Contact <span className="bp-link">{email}</span>
            </p>
          )}
        </div>
        <div className="bp-auth-footer">&copy; 2026 Sagarsoft</div>
      </div>
    </div>
  )
}

/**
 * LoginPage's bold layout: big condensed headline on the accent colour, numbered points, a cut-corner sign-in card.
 * With a login picture the panel shows it as the classic layout does (under the brand colour, white text).
 */
function BoldSignIn({ d, palette }: { d: BrandDraft; palette: Palette }) {
  const logo = brandImageSrc(d.logoUrl)
  const layout = layoutOf(d)
  const points = pointsOf(d)
  const page = d.loginPage
  const defaultLogo = layout.hero || palette.onAccent.toLowerCase() === '#ffffff' ? '/sagarsoft-logo-outlined.png' : '/sagarsoft-logo.png'
  return (
    <div className={`bpb ${layout.className}`} data-hl="template">
      {layout.pagePicture && <img className="bp-page-picture" src={layout.pagePicture} alt="" data-hl="hero pictureFill" />}
      <div className={`bpb-panel${layout.hero ? ' has-picture' : ''}`} data-hl="accent">
        {layout.panelPicture && <img className="bpb-picture" src={layout.panelPicture} alt="" data-hl="hero pictureFill" />}
        <div className="bpb-logo" data-hl="logo logoPosition">
          <SignInLogo logo={logo} fallback={defaultLogo} />
        </div>
        <div className="bpb-body">
          {page.eyebrow.trim() && (
            <div className="bpb-eyebrow" data-hl="eyebrow">
              {page.eyebrow}
            </div>
          )}
          {d.loginHeadline.trim() && (
            <h2 className="bpb-headline" data-hl="headline">
              {d.loginHeadline}
            </h2>
          )}
          {d.loginTagline.trim() && (
            <p className="bpb-tagline" data-hl="tagline">
              {d.loginTagline}
            </p>
          )}
          {points.length > 0 && (
            <ol className="bpb-points" data-hl="points">
              {points.map((p, i) => (
                <li key={i}>
                  <span className="bpb-num">{String(i + 1).padStart(2, '0')}</span>
                  <span>
                    {p.title.trim() && <strong>{p.title}</strong>}
                    {p.text.trim() && <span>{p.text}</span>}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
        {page.ruler && <div className="bpb-ruler" data-hl="ruler" />}
        {page.footerText.trim() && (
          <div className="bpb-foot" data-hl="footerText">
            <span>{page.footerText}</span>
            <img src={defaultLogo} alt="" />
          </div>
        )}
      </div>
      <div className="bpb-side" data-hl="secondary">
        <BoldCard d={d} />
        <div className="bpb-legal">&copy; 2026 Sagarsoft</div>
      </div>
    </div>
  )
}

/** The bold layout's cut-corner sign-in card: its title, the form, then the help text and the support e-mail. */
function BoldCard({ d }: { d: BrandDraft }) {
  const page = d.loginPage
  const help = page.helpText.trim()
  const email = supportOf(d)
  return (
    <div className="bpb-card" data-hl="cardPosition">
      <div className="bpb-card-inner">
        <div className="bpb-title" data-hl="cardTitle">
          {page.cardTitle.trim() || 'Sign In'}
        </div>
        {page.cardSubtitle.trim() && (
          <p className="bpb-sub" data-hl="cardSubtitle">
            {page.cardSubtitle}
          </p>
        )}
        <div className="bpb-label">Employee ID or Email</div>
        <div className="bpb-input is-focused">
          <span className="bp-placeholder">Employee ID or work email</span>
        </div>
        <div className="bpb-label">Password</div>
        <div className="bpb-input">
          <span className="bp-dots-text">••••••••</span>
          <Eye size={18} className="bp-input-icon" />
        </div>
        <div className="bpb-signin" data-hl="accent">
          Sign in <ArrowRight size={18} strokeWidth={2.5} />
        </div>
        {(help || email) && (
          <p className="bpb-help" data-hl="helpText supportEmail">
            {help}
            {help && email && ' '}
            {email && (
              <>
                Contact <span className="bp-link">{email}</span>
              </>
            )}
          </p>
        )}
      </div>
    </div>
  )
}

/**
 * The bold layout with the card in the center: the logo on top, then the eyebrow, the big condensed headline and the
 * paragraph, the cut-corner card, and the numbered points in a row under it, on the accent color (or the picture).
 */
function BoldCentered({ d, palette }: { d: BrandDraft; palette: Palette }) {
  const logo = brandImageSrc(d.logoUrl)
  const hero = brandImageSrc(d.loginHeroImageUrl)
  const points = pointsOf(d)
  const page = d.loginPage
  const defaultLogo = hero || palette.onAccent.toLowerCase() === '#ffffff' ? '/sagarsoft-logo-outlined.png' : '/sagarsoft-logo.png'
  return (
    <div className={`bpbc is-logo-${page.logoPosition}${hero ? ' has-picture' : ''}`} data-hl="template accent cardPosition">
      {hero && <img className="bpbc-picture" src={hero} alt="" data-hl="hero" />}
      <div className="bpbc-top">
        <div className="bpbc-logo" data-hl="logo logoPosition">
          <SignInLogo logo={logo} fallback={defaultLogo} />
        </div>
      </div>
      <div className="bpbc-main">
        {page.eyebrow.trim() && (
          <div className="bpbc-eyebrow" data-hl="eyebrow">
            {page.eyebrow}
          </div>
        )}
        {d.loginHeadline.trim() && (
          <h2 className="bpbc-headline" data-hl="headline">
            {d.loginHeadline}
          </h2>
        )}
        {d.loginTagline.trim() && (
          <p className="bpbc-tagline" data-hl="tagline">
            {d.loginTagline}
          </p>
        )}
        <BoldCard d={d} />
        {points.length > 0 && (
          <ol className="bpbc-points" data-hl="points">
            {points.map((p, i) => (
              <li key={i}>
                <span className="bpb-num">{String(i + 1).padStart(2, '0')}</span>
                <span>
                  {p.title.trim() && <strong>{p.title}</strong>}
                  {p.text.trim() && <span>{p.text}</span>}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
      {page.ruler && <div className="bpb-ruler bpbc-ruler" data-hl="ruler" />}
      <div className="bpbc-foot">
        {page.footerText.trim() && <span data-hl="footerText">{page.footerText}</span>}
        <span className="bpbc-legal">&copy; 2026 Sagarsoft</span>
      </div>
    </div>
  )
}

/**
 * The classic layout with the card in the center: the logo on top, then the eyebrow, the headline and the paragraph above
 * a white login card, the feature points as chips under it, on the brand color (or the picture under it).
 */
function ClassicCentered({ d }: { d: BrandDraft }) {
  const logo = brandImageSrc(d.logoUrl)
  const hero = brandImageSrc(d.loginHeroImageUrl)
  const points = pointsOf(d)
  const email = supportOf(d)
  const page = d.loginPage
  return (
    <div className={`bpc is-logo-${page.logoPosition}${hero ? ' has-picture' : ''}`} data-hl="template primary cardPosition">
      {hero && <img className="bpc-picture" src={hero} alt="" data-hl="hero" />}
      <div className="bpc-top">
        <div className="bpc-logo" data-hl="logo logoPosition">
          <SignInLogo logo={logo} fallback="/sagarsoft-logo-white.png" />
        </div>
      </div>
      <div className="bpc-main">
        {page.eyebrow.trim() && (
          <div className="bpc-eyebrow" data-hl="eyebrow">
            {page.eyebrow}
          </div>
        )}
        {d.loginHeadline.trim() && (
          <h2 className="bpc-headline" data-hl="headline">
            {d.loginHeadline}
          </h2>
        )}
        {d.loginTagline.trim() && (
          <p className="bpc-tagline" data-hl="tagline">
            {d.loginTagline}
          </p>
        )}
        <div className="bpc-card">
          <div className="bpc-title" data-hl="cardTitle">
            {page.cardTitle.trim() || 'Log in to your account'}
          </div>
          {page.cardSubtitle.trim() && (
            <p className="bpc-sub" data-hl="cardSubtitle">
              {page.cardSubtitle}
            </p>
          )}
          <PreviewFields />
          {page.helpText.trim() && (
            <p className="bpc-help" data-hl="helpText">
              {page.helpText}
            </p>
          )}
        </div>
        {points.length > 0 && (
          <ul className="bpc-points" data-hl="points">
            {points.map((p, i) => (
              <li key={i}>
                <Check size={14} strokeWidth={2.75} />
                {p.title.trim() || p.text}
              </li>
            ))}
          </ul>
        )}
        {email && (
          <p className="bpc-support" data-hl="supportEmail">
            Need help signing in? Contact <span>{email}</span>
          </p>
        )}
      </div>
      <div className="bpc-footer">&copy; 2026 Sagarsoft</div>
    </div>
  )
}

/** The sign-in form's fields and button, as the preview draws them in every layout. */
function PreviewFields() {
  return (
    <>
      <div className="bp-label">Employee ID or Email</div>
      <div className="bp-input is-focused">
        <span className="bp-placeholder">Employee ID or email</span>
      </div>
      <div className="bp-label">Password</div>
      <div className="bp-input">
        <span className="bp-dots-text">••••••••</span>
        <Eye size={16} className="bp-input-icon" />
      </div>
      <div className="bp-signin" data-hl="accent">
        Sign in
      </div>
    </>
  )
}

/**
 * LoginPage's glass layout (template "centered"): the logo on top, then the headline, the paragraph and the form together
 * on a see-through dark panel over a full-page background (the login hero image under the brand color, or the brand
 * color itself), the feature points as chips under it. A centered page only: the panel is always in the middle.
 */
function CenteredSignIn({ d }: { d: BrandDraft }) {
  const logo = brandImageSrc(d.logoUrl)
  const hero = brandImageSrc(d.loginHeroImageUrl)
  const points = pointsOf(d)
  const email = supportOf(d)
  const page = d.loginPage
  return (
    <div className={`bpc is-logo-${page.logoPosition}${hero ? ' has-picture' : ''}`} data-hl="template primary">
      {hero && <img className="bpc-picture" src={hero} alt="" data-hl="hero" />}
      <div className="bpc-top">
        <div className="bpc-logo" data-hl="logo logoPosition">
          <SignInLogo logo={logo} fallback="/sagarsoft-logo-white.png" />
        </div>
      </div>
      <div className="bpc-main">
        <div className="bpc-stack">
          <div className="bpc-glass">
            {page.eyebrow.trim() && (
              <div className="bpc-eyebrow" data-hl="eyebrow">
                {page.eyebrow}
              </div>
            )}
            {d.loginHeadline.trim() && (
              <h2 className="bpc-headline" data-hl="headline">
                {d.loginHeadline}
              </h2>
            )}
            {d.loginTagline.trim() && (
              <p className="bpc-tagline" data-hl="tagline">
                {d.loginTagline}
              </p>
            )}
            <div className="bpc-glass-form">
              <div className="bpc-title" data-hl="cardTitle">
                {page.cardTitle.trim() || 'Log in to your account'}
              </div>
              {page.cardSubtitle.trim() && (
                <p className="bpc-sub" data-hl="cardSubtitle">
                  {page.cardSubtitle}
                </p>
              )}
              <PreviewFields />
            </div>
            {page.helpText.trim() && (
              <p className="bpc-help" data-hl="helpText">
                {page.helpText}
              </p>
            )}
          </div>
          {points.length > 0 && (
            <ul className="bpc-points" data-hl="points">
              {points.map((p, i) => (
                <li key={i}>
                  <Check size={14} strokeWidth={2.75} />
                  {p.title.trim() || p.text}
                </li>
              ))}
            </ul>
          )}
          {email && (
            <p className="bpc-support" data-hl="supportEmail">
              Need help signing in? Contact <span>{email}</span>
            </p>
          )}
        </div>
      </div>
      <div className="bpc-footer">&copy; 2026 Sagarsoft</div>
    </div>
  )
}

const NAV = [
  { label: 'Dashboard', icon: LayoutDashboard },
  { group: 'Self-Service' },
  { label: 'My Learning', icon: BookOpen },
  { group: 'Learning Management' },
  { label: 'Course Schedule', icon: CalendarDays },
  { label: 'Course Content', icon: FolderOpen },
  { group: 'Reports' },
  { label: 'Learning Progress', icon: ChartColumn },
  { group: 'Administration' },
  { label: 'Admin Panel', icon: Settings },
] as const

const STATS = [
  { label: 'Enrolled', value: 12, icon: BookOpen },
  { label: 'In Progress', value: 4, icon: CirclePlay },
  { label: 'Completed', value: 8, icon: ChartColumn },
  { label: 'Certificates', value: 6, icon: Award },
]

const COURSES = [
  { title: 'Leading High-Performing Teams', module: 'Module 3 of 6', pct: 45 },
  { title: 'Data Privacy Essentials', module: 'Module 5 of 8', pct: 70 },
  { title: 'Customer-First Selling', module: 'Module 1 of 5', pct: 15 },
]

/** The tenant's signed-in workspace: sidebar, top bar and a dashboard, in the brand colours. */
function WorkspaceScreen({ d, tenantName }: { d: BrandDraft; tenantName: string }) {
  const logo = brandImageSrc(d.logoUrl)
  return (
    <div className="bp-app">
      <aside className="bp-side">
        {/* as the tenant's sidebar: the brand's logo, or the company logo picture, or the mark beside another name */}
        <div className={`bp-side-brand${logo ? ' has-logo' : ''}`}>
          <img src={logo ?? (isCompanyName(d.displayName) ? '/sagarsoft-logo-white.png' : '/sagarsoft-mark.png')} alt="" data-hl="logo" />
          {!logo && !isCompanyName(d.displayName) && (
            <span className="bp-side-names">
              <strong data-hl="displayName">
                {d.displayName.trim()}
              </strong>
              <span className="bp-side-name" data-hl="headline">
                {d.loginHeadline.trim() || 'Learning & Development'}
              </span>
            </span>
          )}
        </div>
        <nav className="bp-side-nav">
          {NAV.map((n, i) =>
            'group' in n ? (
              <div key={i} className="bp-nav-label">
                {n.group}
              </div>
            ) : (
              <div key={i} className={`bp-nav-link${i === 0 ? ' is-active' : ''}`} data-hl={i === 0 ? 'primary' : undefined}>
                <span className="bp-nav-icon"><n.icon size={18} /></span>
                <span>{n.label}</span>
              </div>
            ),
          )}
        </nav>
      </aside>
      <div className="bp-main">
        <header className="bp-top">
          <div className="d-flex align-items-center gap-3 min-w-0">
            <div className="min-w-0">
              <div className="bp-top-title">Dashboard</div>
              <div className="bp-top-sub">Welcome back, Priya</div>
            </div>
          </div>
          <div className="d-flex align-items-center gap-3">
            <span className="bp-company">
              <Building2 size={15} />
              <span>{tenantName}</span>
            </span>
            <Bell size={18} className="bp-top-icon" />
            <span className="bp-avatar">PS</span>
          </div>
        </header>
        <div className="bp-page">
          <div className="bp-stats">
            {STATS.map((s) => (
              <div key={s.label} className="bp-stat">
                <span className="bp-stat-icon">
                  <s.icon size={18} />
                </span>
                <div>
                  <div className="bp-stat-value">{s.value}</div>
                  <div className="bp-stat-label">{s.label}</div>
                </div>
              </div>
            ))}
          </div>
          <div className="bp-section-head">
            <h3>Continue Learning</h3>
            <span className="bp-link">View All</span>
          </div>
          <div className="bp-courses">
            {COURSES.map((c) => (
              <div key={c.title} className="bp-course">
                <div className="bp-course-cover">
                  <BookOpen size={26} />
                </div>
                <div className="bp-course-body">
                  <div className="bp-course-title">{c.title}</div>
                  <div className="bp-course-meta">{c.module}</div>
                  <div className="bp-progress" data-hl="accent">
                    <span style={{ width: `${c.pct}%` }} />
                  </div>
                  <div className="d-flex align-items-center justify-content-between">
                    <span className="bp-course-meta">{c.pct}% complete</span>
                    <span className="bp-btn" data-hl="accent">
                      Resume
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function Screen({ d, tenantName, view }: { d: BrandDraft; tenantName: string; view: PreviewView }) {
  const palette = usePalette(d)
  return (
    <div className="bp-root light-scope" style={{ ...shellVars(palette), '--shell-secondary': d.secondaryColor } as CSSProperties}>
      {view === 'signin' ? <SignInScreen d={d} palette={palette} /> : <WorkspaceScreen d={d} tenantName={tenantName} />}
    </div>
  )
}

/** The editor's live preview: a browser window showing exactly what the tenant will see at its domain. */
export function BrandPreview({
  d,
  tenantName,
  domain,
  view,
  flash,
  changed,
  onViewChange,
}: {
  d: BrandDraft
  tenantName: string
  domain: string | null
  view: PreviewView
  /** the setting just changed: where it shows lights up */
  flash?: PreviewFlash | null
  /** the settings changed and not saved yet (data-hl names): where they show keeps a dashed outline */
  changed?: string[]
  /** given: the window's tabs switch between the login page and the workspace */
  onViewChange?: (view: PreviewView) => void
}) {
  const favicon = brandImageSrc(d.faviconUrl) ?? '/favicon.png'
  const host = domain ?? 'your-domain.com'
  const title = d.displayName.trim() || tenantName
  const ref = useRef<HTMLDivElement>(null)
  const scope = useId()
  // A style rule rather than a class, so redrawing a part never drops its mark.
  const marks = (changed ?? []).map((f) => `[data-preview="${scope}"] [data-hl~="${f}"]`).join(',')

  // Light up the parts that show the setting (after the change is drawn, so a part that just appeared lights up too).
  useEffect(() => {
    const root = ref.current
    if (!flash || !root) return
    const fields = flash.field === 'palette' ? ['primary', 'secondary', 'accent'] : [flash.field]
    const parts = [...root.querySelectorAll<HTMLElement>(fields.map((f) => `[data-hl~="${f}"]`).join(','))]
    for (const el of parts) {
      el.classList.remove('bp-flash')
      void el.offsetWidth // restart the animation while typing goes on
      el.classList.add('bp-flash')
    }
    const clear = () => parts.forEach((el) => el.classList.remove('bp-flash'))
    const off = window.setTimeout(clear, FLASH_MS)
    return () => {
      window.clearTimeout(off)
      clear()
    }
  }, [flash])

  return (
    <div ref={ref} className="bp-browser" data-preview={scope}>
      {marks && <style>{`${marks}{outline:4px dashed #d97706}`}</style>}
      <div className="bp-browser-bar">
        <span className="bp-traffic" aria-hidden>
          <i />
          <i />
          <i />
        </span>
        <div className="bp-tabs" role={onViewChange ? 'tablist' : undefined} aria-label={onViewChange ? 'Page' : undefined}>
          {PAGES.map((p) => {
            const open = p.view === view
            const inner = (
              <>
                <img src={favicon} alt="" data-hl="favicon" />
                <span className="bp-tab-text">
                  <span className="bp-tab-page">{p.label}</span>
                  <span className="bp-tab-sep" aria-hidden>
                    ·
                  </span>
                  <span className="text-truncate" data-hl="displayName">
                    {title}
                  </span>
                </span>
              </>
            )
            return onViewChange ? (
              <button key={p.view} type="button" role="tab" aria-selected={open} className={`bp-tab${open ? ' is-open' : ''}`} onClick={() => onViewChange(p.view)}>
                {inner}
              </button>
            ) : (
              <span key={p.view} className={`bp-tab${open ? ' is-open' : ''}`}>
                {inner}
              </span>
            )
          })}
        </div>
      </div>
      <div className="bp-browser-url">
        <Lock size={12} />
        <span className="text-truncate">
          https://{host}
          {PAGES.find((p) => p.view === view)?.path}
        </span>
      </div>
      <Scaled {...SCREEN} grow={view === 'signin'}>
        <Screen d={d} tenantName={tenantName} view={view} />
      </Scaled>
    </div>
  )
}

/**
 * Draws the brand's sign-in page out of sight at the real screen size (1280 × 800) and reports how far its content
 * runs past the bottom of the screen (0 when it fits): text that does not fit would make the login page scroll.
 */
export function LoginFitProbe({ d, onOverflow }: { d: BrandDraft; onOverflow: (px: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    let live = true
    const measure = () => {
      if (live) onOverflow(Math.max(0, Math.ceil(el.offsetHeight - SCREEN.height)))
    }
    measure()
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    ro?.observe(el)
    void document.fonts?.ready.then(measure) // the display fonts change the text's height once they arrive
    return () => {
      live = false
      ro?.disconnect()
    }
  }, [onOverflow])
  return (
    <div className="bp-probe" aria-hidden>
      <div ref={ref} className="bp-screen is-grow" style={{ width: SCREEN.width, minHeight: SCREEN.height }}>
        <Screen d={d} tenantName="" view="signin" />
      </div>
    </div>
  )
}

/** A small, non-interactive picture of a tenant's sign-in page, for the Branding list cards. */
export function BrandThumbnail({ d, tenantName }: { d: BrandDraft; tenantName: string }) {
  return (
    <div className="bp-thumb" aria-hidden>
      <Scaled {...SCREEN}>
        <Screen d={d} tenantName={tenantName} view="signin" />
      </Scaled>
    </div>
  )
}
