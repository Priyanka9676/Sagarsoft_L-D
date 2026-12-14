import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import dayjs from 'dayjs'
import { certificateImageUrl, certificateSignatureUrl, isTemplatePicture } from '../../api/self'
import type { CertificateDetail } from '../../api/types'
import { absoluteUrl } from '../../config/env'
import { Laurel, Seal } from './certificateOrnaments'

type CertificateLayout = 'classic' | 'modern' | 'elegant' | 'corporate' | 'minimal' | 'sidebar'
const LAYOUTS: CertificateLayout[] = ['classic', 'modern', 'elegant', 'corporate', 'minimal', 'sidebar']
const DEFAULT_COLORS = ['#5C2D91', '#7B3FA0', '#F5F4F8']
const SAGARSOFT_LOGO = '/sagarsoft-logo.png'
/** The company default logo's file name (a course cover); the template's own pictures come as URLs. */
const IMAGE_NAME = /^[0-9a-f]{32}\.(png|jpe?g|gif|webp)$/i
const isPicture = (value: string) => isTemplatePicture(value) || IMAGE_NAME.test(value)
const day = (iso: string) => dayjs(iso).format('DD MMM YYYY')

/**
 * The certificate as the Kanvas platform draws it and as its PDF looks, from the certificate's own template design.
 * Everything below `CertificatePage` is the platform's renderer (kavas_frontend CertificateSheet.tsx), copied as-is so
 * the two stay the same: change it there and copy it here. `CertificatePaper` scales the page to the space it is given.
 */
export function CertificateSheet({ cert }: { cert: CertificateDetail }) {
  const [primary, accent, background] = cert.colors.length >= 3 ? cert.colors : DEFAULT_COLORS
  const logo = cert.logo ?? SAGARSOFT_LOGO
  const logoSrc = logo === SAGARSOFT_LOGO ? SAGARSOFT_LOGO : isPicture(logo) ? certificateImageUrl(logo) : null
  const data: SheetData = {
    design: LAYOUTS.includes(cert.layout as CertificateLayout) ? (cert.layout as CertificateLayout) : 'classic',
    primary,
    accent,
    background,
    title: cert.titleText || 'Certificate of Completion',
    intro: cert.introText || 'This is to certify that',
    learner: cert.learnerName,
    course: cert.courseName,
    score: cert.showPassScore && cert.score != null ? `${Number.isInteger(cert.score) ? cert.score : cert.score.toFixed(1)}%` : null,
    issued: day(cert.issuedAt),
    validUntil: cert.validUntil ? day(cert.validUntil) : null,
    number: cert.number,
    signers: cert.signers.slice(0, 2).map((s) => ({
      title: s.title,
      name: s.name,
      src: s.image && isPicture(s.image) ? certificateSignatureUrl(s.image) : null,
    })),
    logoSrc,
    logoText: logoSrc ? null : logo,
    tenantSrc: absoluteUrl(cert.tenantLogoUrl),
    backgroundSrc: cert.backgroundImage ? certificateImageUrl(cert.backgroundImage) : null,
  }
  return <CertificatePage data={data} />
}

// ===== the platform's shared renderer (kavas_frontend src/components/courses/CertificateSheet.tsx), copied as-is =====

/**
 * The certificate page, laid out exactly as the PDF draws it (kanvas_backend lms/services/certificates.py): an A4
 * landscape page in CSS px. Everything is placed on these numbers, so the preview, the LMS copy and the PDF match.
 */
export const SHEET = { width: 780, height: 551 }
const FRAME = 12 // the page colour around the certificate
const W = SHEET.width - 2 * FRAME
const H = SHEET.height - 2 * FRAME
const SANS = "'Inter', 'Helvetica Neue', Arial, sans-serif"
const SERIF = "Georgia, 'Times New Roman', Times, serif"
const INK = '#1a1228'
const MUTED = '#7b6b94'
const RULE = '#b9aecb'
const CREAM = '#fffdf7'
const WHITE = '#ffffff'

/** "Certificate of Completion" -> "Certificate" set large, "of Completion" as a spaced line under it (as the PDF does). */
export const TITLE_SPLIT = /^\s*(certificate)\s+((?:of|in|for)\s+.+)$/i

/** Everything the page shows, already resolved (image URLs, formatted dates): each app fills it from its own data. */
export type SheetData = {
  design: CertificateLayout
  primary: string
  accent: string
  background: string
  title: string
  intro: string
  learner: string
  course: string
  /** "92%", or null when the score is not shown */
  score: string | null
  issued: string
  validUntil: string | null
  number: string
  signers: { title: string; name: string; src: string | null }[]
  /** the Sagarsoft logo (top-left, or bottom-left in the corporate design), or an older template's text logo */
  logoSrc: string | null
  logoText: string | null
  /** the tenant's logo; `tenantPlaceholder`: mark where it goes (the template editor) */
  tenantSrc: string | null
  tenantPlaceholder?: boolean
  backgroundSrc: string | null
}

/** An image on the certificate. One that can't be loaded (its file missing on the server) is hidden, not shown as its alt text. */
const img = (src: string, alt: string, maxW: number, maxH: number): ReactNode => (
  <img
    src={src}
    alt={alt}
    onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
    onLoad={(e) => (e.currentTarget.style.visibility = '')}
    style={{ display: 'block', maxHeight: maxH, maxWidth: maxW, objectFit: 'contain' }}
  />
)

/**
 * How big the two logos are. Logos come in every shape (a wide wordmark like Kanvas's, a square badge), so one box for
 * both would leave a square logo looking far smaller than a wide one. Each is sized to about the same area instead -
 * the same visual weight, whatever its shape - within the most it may take up. `small`: the corporate design's
 * bottom row, where the logos share the line with the signatures.
 */
const LOGO = { area: 3800, maxW: 150, maxH: 44 }
const LOGO_SMALL = { area: 2600, maxW: 100, maxH: 32 }
type LogoBox = typeof LOGO

function logoSize(ratio: number, box: LogoBox): { width: number; height: number } {
  let height = Math.sqrt(box.area / ratio)
  let width = height * ratio
  if (width > box.maxW) {
    width = box.maxW
    height = width / ratio
  }
  if (height > box.maxH) {
    height = box.maxH
    width = height * ratio
  }
  return { width: Math.round(width), height: Math.round(height) }
}

/** A logo image at its even size (see LOGO); until the picture has loaded and its shape is known, just kept within the box. */
function LogoImage({ src, alt, box }: { src: string; alt: string; box: LogoBox }) {
  const ref = useRef<HTMLImageElement>(null)
  const [ratio, setRatio] = useState<number | null>(null)
  const measure = () => {
    const el = ref.current
    if (el?.naturalWidth && el.naturalHeight) setRatio(el.naturalWidth / el.naturalHeight)
  }
  useLayoutEffect(measure, [src]) // a picture already in the cache is complete before onLoad could fire
  return (
    <img
      ref={ref}
      src={src}
      alt={alt}
      onLoad={(e) => {
        e.currentTarget.style.visibility = ''
        measure()
      }}
      // a logo that can't be loaded (its file missing on the server) is hidden, not shown as its alt text
      onError={(e) => (e.currentTarget.style.visibility = 'hidden')}
      style={{ display: 'block', objectFit: 'contain', ...(ratio ? logoSize(ratio, box) : { maxWidth: box.maxW, maxHeight: box.maxH }) }}
    />
  )
}

/** Where a logo goes at the top of the page: a row as tall as the biggest logo, centred where the 40 px row used to be. */
const logoRow = (top: number, side: { left: number } | { right: number }): CSSProperties => ({
  position: 'absolute',
  top: top + 20 - LOGO.maxH / 2,
  ...side,
  height: LOGO.maxH,
  display: 'flex',
  alignItems: 'center',
})

/** The Sagarsoft logo (an image, or an older template's text). */
function LeftLogo({ d, small }: { d: SheetData; small?: boolean }) {
  return d.logoSrc ? (
    <LogoImage src={d.logoSrc} alt="Logo" box={small ? LOGO_SMALL : LOGO} />
  ) : (
    <span style={{ fontFamily: SANS, fontSize: 11, letterSpacing: 3, textTransform: 'uppercase', color: d.accent, fontWeight: 700 }}>{d.logoText}</span>
  )
}

/** The tenant's logo, or (in the editor) a dashed box where it goes, about the size of the Kanvas logo beside it. */
function TenantLogo({ d, small }: { d: SheetData; small?: boolean }) {
  if (d.tenantSrc) return <LogoImage src={d.tenantSrc} alt="Partner logo" box={small ? LOGO_SMALL : LOGO} />
  if (!d.tenantPlaceholder) return null
  return (
    <span
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: small ? 100 : 150,
        height: small ? 24 : 30,
        padding: '0 10px',
        border: '1px dashed #c9bddb',
        borderRadius: 6,
        fontFamily: SANS,
        fontSize: small ? 9.5 : 11,
        fontWeight: 600,
        color: '#9b87b5',
        background: 'rgba(255,255,255,0.75)',
      }}
    >
      Partner logo
    </span>
  )
}

/** The title's second line between two short gold rules, e.g. "— OF COMPLETION —". */
function SubTitle({ text, color, rule }: { text: string; color: string; rule: string }) {
  const line: CSSProperties = { width: 40, height: 1.5, background: rule }
  return (
    <div aria-hidden="true" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, marginTop: 6 }}>
      <span style={line} />
      <span style={{ fontSize: 12, fontWeight: 600, lineHeight: '16px', letterSpacing: '0.26em', textTransform: 'uppercase', color }}>{text}</span>
      <span style={line} />
    </div>
  )
}

/** A short rule, a diamond and a short rule: under a title that is not split. */
function Divider({ color }: { color: string }) {
  const line: CSSProperties = { width: 56, height: 1.5, background: color }
  return (
    <div aria-hidden="true" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, height: 10, marginTop: 10 }}>
      <span style={line} />
      <span style={{ width: 7, height: 7, background: color, transform: 'rotate(45deg)' }} />
      <span style={line} />
    </div>
  )
}

/** A diamond centred on a point (the frames' corners). */
const diamond = (x: number, y: number, size: number, color: string): CSSProperties => ({
  position: 'absolute',
  left: x - size / 2,
  top: y - size / 2,
  width: size,
  height: size,
  background: color,
  transform: 'rotate(45deg)',
})

/** The shield badge of the corporate and minimal designs: the primary shield, a white "CERTIFIED" band, a star. */
function Shield({ primary, accent, style }: { primary: string; accent: string; style: CSSProperties }) {
  const star = Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 === 0 ? 11 : 4.6
    const a = -Math.PI / 2 + (i * Math.PI) / 5
    return `${(50 + r * Math.cos(a)).toFixed(2)},${(90 + r * Math.sin(a)).toFixed(2)}`
  }).join(' ')
  return (
    <svg viewBox="0 0 100 120" aria-hidden="true" style={{ position: 'absolute', height: 'auto', ...style }}>
      <path d="M50 3L95 17V58C95 88 75 106 50 117C25 106 5 88 5 58V17Z" fill={primary} stroke={accent} strokeWidth="4" strokeLinejoin="round" />
      <rect x="1" y="48" width="98" height="22" rx="3" fill={WHITE} stroke={primary} strokeWidth="2" />
      <text x="50" y="63" textAnchor="middle" fontFamily="Helvetica, Arial, sans-serif" fontWeight="700" fontSize="10.5" letterSpacing="1.2" fill={primary}>
        CERTIFIED
      </text>
      <polygon points={star} fill={WHITE} />
    </svg>
  )
}

/** One signing block: the signature above the line, the name and designation under it (or the issue date, on its own). */
function SignBlock({
  x,
  top,
  align,
  children,
  above,
  hl,
  serif,
  line = true,
  fit = false,
}: {
  x: number
  top: number
  align: 'center' | 'left'
  children: ReactNode
  above: ReactNode
  hl?: string
  serif: boolean
  line?: boolean
  /** `above` is one line of text, not a signature: the block is only that tall (it starts lower, the text stays put) */
  fit?: boolean
}) {
  const left = align === 'center' ? x - 100 : x
  const aboveHeight = fit ? 20 : 46
  return (
    <div data-hl={hl} style={{ position: 'absolute', left, top: top + 46 - aboveHeight, width: 200, textAlign: align, fontFamily: serif ? SERIF : SANS }}>
      <div style={{ height: aboveHeight, display: 'flex', alignItems: 'flex-end', justifyContent: align === 'center' ? 'center' : 'flex-start' }}>{above}</div>
      {!fit && (
        <div
          style={{
            width: 180,
            height: 0,
            margin: align === 'center' ? '4px auto 0' : '4px 0 0',
            borderTop: line ? `1px solid ${RULE}` : '1px solid transparent',
          }}
        />
      )}
      {children}
    </div>
  )
}

const signImage = (s: SheetData['signers'][number], maxW = 150, maxH = 46) => (s.src ? img(s.src, `${s.title} signature`, maxW, maxH) : null)

/**
 * A signer in a SignBlock. With a signature image: the image above the line, the name and designation under it.
 * Without one: the name where the signature would stand and the designation under it, level with the issue date's
 * date and label beside it.
 */
/**
 * A signer's name or designation on one line: smaller as it gets longer (wide letters too), never past its block and
 * never cut short with "…" - the smallest sizes (6 px) fit the longest name and designation the editor allows.
 */
const ONE_LINE: CSSProperties = { width: '100%', overflow: 'hidden' }

const signerAbove = (s: SheetData['signers'][number]) =>
  s.src ? (
    signImage(s)
  ) : (
    <FitText as="div" size={13.5} min={6} lineHeight={20 / 13.5} style={{ ...ONE_LINE, fontWeight: 700, color: INK }}>
      {s.name}
    </FitText>
  )

function SignerBelow({ s }: { s: SheetData['signers'][number] }) {
  if (s.src) return <SignerText s={s} />
  return (
    <FitText as="div" size={11} min={6} lineHeight={14 / 11} style={{ ...ONE_LINE, marginTop: 1, color: MUTED }}>
      {s.title}
    </FitText>
  )
}

function SignerText({ s, size = 13.5 }: { s: SheetData['signers'][number]; size?: number }) {
  return (
    <>
      <FitText as="div" size={size} min={6} lineHeight={17 / size} style={{ ...ONE_LINE, marginTop: 7, minHeight: 17, fontWeight: 700, color: INK }}>
        {s.name}
      </FitText>
      <FitText as="div" size={11} min={6} lineHeight={14 / 11} style={{ ...ONE_LINE, marginTop: 1, color: MUTED }}>
        {s.title}
      </FitText>
    </>
  )
}

/** How faint the watermark is: seen on the paper, never competing with the words over it. */
const WATERMARK_OPACITY = 0.07

/**
 * The page around every design: the page colour, the paper (and its picture) and the faint Sagarsoft watermark.
 * `clear`: how far a design's bands or side panel reach in, so the watermark is centred on the paper left beside them.
 */
function Paper({ d, cream, children, border, clear }: { d: SheetData; cream?: boolean; children: ReactNode; border?: boolean; clear?: CSSProperties }) {
  const base = cream ? CREAM : WHITE
  return (
    <div
      data-hl="background"
      data-design={d.design}
      style={{ width: SHEET.width, height: SHEET.height, boxSizing: 'border-box', padding: FRAME, background: d.background, fontFamily: SANS, color: INK }}
    >
      <div
        data-hl="layout primary accent bgimage"
        style={{
          position: 'relative',
          width: W,
          height: H,
          overflow: 'hidden',
          background: d.backgroundSrc ? `${base} url(${d.backgroundSrc}) center / cover no-repeat` : base,
          boxShadow: border ? 'inset 0 0 0 1px #ece8f2' : undefined,
        }}
      >
        {/* first, so everything else on the certificate is drawn over it */}
        <div
          aria-hidden="true"
          style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, ...clear, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <img data-watermark src={SAGARSOFT_LOGO} alt="" style={{ width: 330, opacity: WATERMARK_OPACITY }} />
        </div>
        {children}
      </div>
    </div>
  )
}

/** Classic, modern and elegant: everything centred, framed, signatures left and right of a centrepiece. */
function CenteredPage({ d }: { d: SheetData }) {
  const { design, primary, accent } = d
  const elegant = design === 'elegant'
  const modern = design === 'modern'
  const seal = useId().replace(/[^a-zA-Z0-9]/g, '')
  const at = elegant ? { top: 30, side: 36 } : { top: 26, side: 30 }
  const textFont = elegant ? SERIF : SANS
  const split = d.title.match(TITLE_SPLIT)
  const signLine = H - 92
  const signX = [W * 0.24, W * 0.76]
  const footInset = modern ? 28 : elegant ? 40 : 34
  const corners = (inset: number) => [
    [inset, inset],
    [W - inset, inset],
    [inset, H - inset],
    [W - inset, H - inset],
  ]

  return (
    <Paper d={d} cream={elegant} border={modern}>
      {/* each design's frame */}
      {modern ? (
        <>
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 8, background: primary }} />
          <div style={{ position: 'absolute', top: 8, left: 0, right: 0, height: 3, background: accent }} />
          <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 34, background: primary }} />
        </>
      ) : elegant ? (
        <>
          <div style={{ position: 'absolute', inset: 5, border: `2px solid ${accent}` }} />
          <div style={{ position: 'absolute', inset: 11, border: `1px solid ${accent}` }} />
          <div style={{ position: 'absolute', inset: 15, border: `1px solid ${primary}` }} />
          {corners(15).map(([x, y], i) => (
            <span key={i} style={diamond(x, y, 10, accent)} />
          ))}
        </>
      ) : (
        <>
          <div style={{ position: 'absolute', inset: 0, border: `3px solid ${primary}` }} />
          <div style={{ position: 'absolute', inset: 9, border: `1px solid ${accent}` }} />
          {corners(9).map(([x, y], i) => (
            <span key={i} style={diamond(x, y, 9, accent)} />
          ))}
        </>
      )}

      {/* the logos: Sagarsoft top-left, the tenant's top-right */}
      <div data-hl="logo" style={logoRow(at.top, { left: at.side })}>
        <LeftLogo d={d} />
      </div>
      <div data-hl="tenantlogo" style={logoRow(at.top, { right: at.side })}>
        <TenantLogo d={d} />
      </div>

      {/* the wording, centred between the logos and the signatures */}
      <div
        style={{
          position: 'absolute',
          top: 78,
          bottom: 150,
          left: 80,
          right: 80,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          fontFamily: textFont,
        }}
      >
        {split ? (
          <div data-hl="title">
            <FitText
              as="h2"
              aria-label={d.title}
              size={elegant ? 36 : 34}
              min={20}
              lineHeight={1.1}
              style={{
                margin: 0,
                fontFamily: textFont,
                fontWeight: elegant ? 700 : 800,
                letterSpacing: elegant ? '0.08em' : '0.12em',
                textTransform: 'uppercase',
                color: primary,
              }}
            >
              {split[1]}
            </FitText>
            <SubTitle text={split[2]} color={primary} rule={accent} />
          </div>
        ) : (
          <>
            <FitText
              as="h2"
              data-hl="title"
              size={elegant ? 28 : 26}
              min={16}
              lines={2}
              lineHeight={1.2}
              style={{
                margin: 0,
                fontFamily: textFont,
                fontWeight: elegant ? 700 : 800,
                letterSpacing: elegant ? '0.06em' : '0.12em',
                textTransform: 'uppercase',
                color: primary,
              }}
            >
              {d.title}
            </FitText>
            <Divider color={accent} />
          </>
        )}
        <p data-hl="intro" style={{ margin: '18px 0 0', fontSize: 11, lineHeight: 1.3, letterSpacing: '0.18em', textTransform: 'uppercase', color: MUTED }}>
          {d.intro}
        </p>
        <FitText
          size={32}
          min={18}
          lineHeight={1.2}
          style={{
            margin: '10px 0 0',
            minWidth: 300,
            padding: '0 30px 4px',
            borderBottom: `1.5px solid ${accent}`,
            fontFamily: modern ? SANS : SERIF,
            fontStyle: modern ? 'normal' : 'italic',
            fontWeight: 700,
            color: INK,
          }}
        >
          {d.learner}
        </FitText>
        <p style={{ margin: '12px 0 0', fontSize: 12, lineHeight: 1.3, color: MUTED }}>has successfully completed the course</p>
        <FitText size={19} min={12} lines={2} lineHeight={1.25} style={{ margin: '6px 0 0', fontWeight: 700, color: primary }}>
          {d.course}
        </FitText>
        {d.score && (
          <p data-hl="score" style={{ margin: '6px 0 0', fontSize: 12, lineHeight: 1.3, color: INK }}>
            with a score of <strong>{d.score}</strong>
          </p>
        )}
      </div>

      {/* the centrepiece: a gold seal (classic), a round badge on the footer band (modern), the medal in laurels (elegant) */}
      {modern ? (
        <svg viewBox="0 0 76 76" aria-hidden="true" style={{ position: 'absolute', left: W / 2 - 38, top: H - 34 - 38, width: 76, height: 76 }}>
          <circle cx="38" cy="38" r="38" fill={WHITE} />
          <circle cx="38" cy="38" r="34" fill={primary} />
          <circle cx="38" cy="38" r="27" fill="none" stroke={accent} strokeWidth="2" />
          <path d="M26 38.5l8 8 16-17" fill="none" stroke={WHITE} strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : (
        <>
          {elegant && (
            <>
              <Laurel color={accent} style={{ left: W / 2 - 38 - 50, top: H - 52 - 96, width: 48, opacity: 0.55 }} />
              <Laurel color={accent} flip style={{ left: W / 2 + 38 + 2, top: H - 52 - 96, width: 48, opacity: 0.55 }} />
            </>
          )}
          <Seal id={`seal${seal}`} ribbon={primary} style={{ left: W / 2 - 38, top: H - 46 - 98.8, width: 76 }} />
        </>
      )}

      {/* signatures left and right; one signer: the issue date on the left */}
      {d.signers.length < 2 && (
        <SignBlock
          x={signX[0]}
          top={signLine - 50}
          align="center"
          serif={elegant}
          above={<span style={{ fontFamily: SERIF, fontStyle: 'italic', fontSize: 16, lineHeight: '20px', color: INK }}>{d.issued}</span>}
        >
          <div
            style={{ marginTop: 8, fontFamily: SANS, fontSize: 10.5, lineHeight: '13px', letterSpacing: '0.14em', textTransform: 'uppercase', color: MUTED }}
          >
            Issue Date
          </div>
        </SignBlock>
      )}
      {d.signers.map((s, i) => (
        <SignBlock
          key={`${i}-${s.title}`}
          hl={`sig${i}`}
          x={signX[d.signers.length < 2 ? 1 : i]}
          top={signLine - 50}
          align="center"
          serif={elegant}
          above={signerAbove(s)}
          line={!!s.src}
          fit={!s.src}
        >
          <SignerBelow s={s} />
        </SignBlock>
      ))}

      {/* the issue date (with two signers), the validity and the number along the bottom */}
      <div
        style={{
          position: 'absolute',
          left: footInset,
          right: footInset,
          bottom: modern ? 0 : elegant ? 22 : 16,
          height: modern ? 34 : 14,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontFamily: SANS,
          fontSize: 10.5,
          color: modern ? 'rgba(255,255,255,0.88)' : MUTED,
        }}
      >
        <span style={{ flexShrink: 0, whiteSpace: 'nowrap' }}>
          {[d.signers.length >= 2 ? `Issue Date: ${d.issued}` : '', d.validUntil ? `Valid Until: ${d.validUntil}` : ''].filter(Boolean).join(' · ')}
        </span>
        {/* modern: the badge is 76 px wide at the middle of the footer; keep 12 px clear of it, on its right */}
        <NumberLine number={d.number} size={10.5} color={modern ? WHITE : INK} maxWidth={modern ? W / 2 - 38 - 12 - footInset : undefined} />
      </div>
    </Paper>
  )
}

/** Corporate and minimal: everything left-aligned. Corporate: the title in a header band, the number in a footer band,
 * the logos bottom-left; minimal: no bands, the logos at the top. Both end with signatures and a shield badge. */
function LeftAlignedPage({ d }: { d: SheetData }) {
  const { primary, accent } = d
  const corporate = d.design === 'corporate'
  const left = 48
  const rowBottom = H - 66 // the signatures, logos and badge stand on this line
  // corporate: the logos (each at most 120 px) take the left of the bottom row, the signatures sit right of them
  const signX = corporate ? (d.signers.length < 2 ? [482] : [340, 482]) : d.signers.length < 2 ? [left] : [left, left + 190]
  const badge = corporate ? 80 : 88
  const textTop = corporate ? 226 : 236
  return (
    <Paper d={d} clear={corporate ? { top: 199, bottom: 44 } : undefined}>
      {corporate ? (
        <>
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 196, background: primary }} />
          <div style={{ position: 'absolute', top: 196, left: 0, right: 0, height: 3, background: accent }} />
          <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: 44, background: primary }} />
        </>
      ) : (
        <>
          <div style={{ position: 'absolute', top: 0, left: 0, bottom: 0, width: 6, background: primary }} />
          <div style={{ position: 'absolute', left: left, right: left, bottom: 44, height: 0, borderTop: `1px solid ${RULE}` }} />
        </>
      )}

      {/* the title and the course: in the header band (corporate), under the logos (minimal) */}
      <div
        data-hl="title"
        style={{
          position: 'absolute',
          left,
          right: left,
          ...(corporate ? { bottom: H - 168 } : { top: 104 }),
          color: corporate ? WHITE : primary,
        }}
      >
        {/* corporate: one line each, the band has a fixed height; minimal: up to 2 lines each */}
        <FitText
          as="h2"
          size={corporate ? 42 : 38}
          min={18}
          lines={corporate ? 1 : 2}
          lineHeight={1.15}
          style={{ margin: 0, fontFamily: SANS, fontWeight: corporate ? 400 : 700 }}
        >
          {d.title}
        </FitText>
        <FitText
          size={corporate ? 24 : 22}
          min={13}
          lines={corporate ? 1 : 2}
          lineHeight={1.25}
          style={{ margin: '6px 0 0', color: corporate ? 'rgba(255,255,255,0.85)' : '#3d3450' }}
        >
          {d.course}
        </FitText>
        {!corporate && <div style={{ width: 64, height: 4, marginTop: 16, background: accent }} />}
      </div>

      {/* minimal: the logos at the top, Sagarsoft left, the tenant's right */}
      {!corporate && (
        <>
          <div data-hl="logo" style={logoRow(36, { left })}>
            <LeftLogo d={d} />
          </div>
          <div data-hl="tenantlogo" style={logoRow(36, { right: left })}>
            <TenantLogo d={d} />
          </div>
        </>
      )}

      {/* who, what and when */}
      <div style={{ position: 'absolute', top: textTop, left, right: 200 }}>
        <p data-hl="intro" style={{ margin: 0, fontSize: 11.5, lineHeight: '15px', letterSpacing: '0.16em', textTransform: 'uppercase', color: MUTED }}>
          {d.intro}
        </p>
        <FitText size={28} min={16} lineHeight={34 / 28} style={{ margin: '6px 0 0', letterSpacing: '0.03em', textTransform: 'uppercase', color: INK }}>
          {d.learner}
        </FitText>
        <p data-hl="score" style={{ margin: '10px 0 0', fontSize: 13, lineHeight: '19px', color: INK }}>
          Has successfully completed the course {d.course}
          {d.score ? ` with a score of ${d.score}` : ''}.
        </p>
        <p style={{ margin: '14px 0 0', fontSize: 12.5, lineHeight: '17px', color: INK }}>
          Issue Date: {d.issued}
          {d.validUntil ? `   ·   Valid Until: ${d.validUntil}` : ''}
        </p>
      </div>

      {/* corporate: the logos bottom-left, Sagarsoft then the tenant's after a hairline */}
      {corporate && (
        <div style={{ position: 'absolute', left, top: rowBottom - 40, height: 40, display: 'flex', alignItems: 'flex-end', gap: 16 }}>
          <span data-hl="logo">
            <LeftLogo d={d} small />
          </span>
          {(d.tenantSrc || d.tenantPlaceholder) && (
            <>
              <span aria-hidden="true" style={{ alignSelf: 'center', width: 1, height: 32, background: '#d9d4e2' }} />
              <span data-hl="tenantlogo">
                <TenantLogo d={d} small />
              </span>
            </>
          )}
        </div>
      )}

      {/* the signatures */}
      {d.signers.map((s, i) => (
        <div key={`${i}-${s.title}`} data-hl={`sig${i}`} style={{ position: 'absolute', left: signX[i], top: rowBottom - 78 + (s.src ? 0 : 26), width: 136 }}>
          {/* a signature image stands on a line, the name and designation under it; without one, the name takes the
              signature's place and the designation sits under it (no line) */}
          <div style={{ height: s.src ? 42 : 16, display: 'flex', alignItems: 'flex-end' }}>
            {s.src ? (
              signImage(s, 136, 42)
            ) : (
              <FitText as="div" size={13} min={6} lineHeight={16 / 13} style={{ ...ONE_LINE, fontWeight: 700, color: INK }}>
                {s.name}
              </FitText>
            )}
          </div>
          {s.src && <div style={{ width: 136, height: 0, marginTop: 4, borderTop: `1px solid ${RULE}` }} />}
          {s.src && (
            <FitText as="div" size={13} min={6} lineHeight={16 / 13} style={{ ...ONE_LINE, marginTop: 4, fontWeight: 700, color: INK }}>
              {s.name}
            </FitText>
          )}
          <FitText as="div" size={11} min={6} lineHeight={14 / 11} style={{ ...ONE_LINE, marginTop: 1, color: MUTED }}>
            {s.title}
          </FitText>
        </div>
      ))}

      <Shield primary={primary} accent={accent} style={{ left: W - left - badge, top: rowBottom + 4 - badge * 1.2, width: badge }} />

      {/* the number: in the footer band (corporate), under the hairline (minimal) */}
      <div
        style={{
          position: 'absolute',
          left,
          right: left,
          bottom: corporate ? 0 : 16,
          height: corporate ? 44 : 20,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          fontSize: 11,
          color: corporate ? 'rgba(255,255,255,0.88)' : MUTED,
        }}
      >
        <NumberLine number={d.number} size={11} color={corporate ? WHITE : INK} />
      </div>
    </Paper>
  )
}


/**
 * Text that shrinks until it fits its box, from `size` down to `min` px: on one line (`lines` 1), or on up to `lines`
 * lines without ever breaking a word. Long titles, learner names and course names (and narrow designs like the sidebar)
 * then never wrap mid-word or spill out of the certificate. It measures the sheet's own 780 px layout, so the scaled
 * previews, thumbnails and the PDF all get the same size. Measured again once the web fonts have loaded.
 */
function FitText({
  as: Tag = 'p',
  size,
  min = 10,
  lines = 1,
  lineHeight,
  style,
  children,
  ...rest
}: {
  as?: 'p' | 'h2' | 'div'
  size: number
  min?: number
  lines?: number
  /** a ratio of the font size */
  lineHeight: number
  style?: CSSProperties
  children: ReactNode
  'aria-label'?: string
  'aria-hidden'?: boolean | 'true' | 'false'
  'data-hl'?: string
}) {
  const ref = useRef<HTMLElement>(null)
  const [fit, setFit] = useState(size)
  const text = typeof children === 'string' || typeof children === 'number' ? String(children) : ''
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || text === null) return // re-measured whenever the words change (text), not only the sizes
    const run = () => {
      let s = size
      el.style.fontSize = `${s}px`
      const over = () => el.scrollWidth > el.clientWidth + 0.5 || (lines > 1 && el.scrollHeight > s * lineHeight * lines + 1)
      while (s > min && over()) {
        s -= 0.5
        el.style.fontSize = `${s}px`
      }
      setFit(s)
    }
    run()
    let live = true
    void document.fonts?.ready.then(() => live && run())
    // Drawn while hidden (no width yet), it is measured again once its box gets a width; only a width change counts,
    // so the box resizing to the fitted text never loops.
    const box = el.parentElement
    let width = box?.clientWidth ?? 0
    const ro =
      box && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (box.clientWidth !== width && box.clientWidth > 0) {
              width = box.clientWidth
              run()
            }
          })
        : null
    if (box) ro?.observe(box)
    return () => {
      live = false
      ro?.disconnect()
    }
  }, [text, size, min, lines, lineHeight])
  return (
    <Tag
      ref={ref as never}
      {...rest}
      style={{
        ...style,
        fontSize: fit,
        lineHeight,
        maxWidth: '100%',
        boxSizing: 'border-box',
        whiteSpace: lines === 1 ? 'nowrap' : 'normal',
        overflowWrap: 'normal',
        wordBreak: 'normal',
      }}
    >
      {children}
    </Tag>
  )
}

/**
 * "Certificate Number: KAN-ACME-0004-202611-000123" on ONE line, never broken. The label keeps its size and the number
 * shrinks (down to `min` px) to fit what is left of the row, so even a long tenant code stays on the line. `maxWidth`:
 * the room it may take (the modern design's round badge sits in the middle of the footer, and the number stays clear of it).
 */
function NumberLine({ number, size, color, min = 6.5, maxWidth }: { number: string; size: number; color: string; min?: number; maxWidth?: number }) {
  return (
    <span style={{ display: 'flex', alignItems: 'baseline', gap: '0.3em', minWidth: 0, maxWidth, flex: '0 1 auto', whiteSpace: 'nowrap' }}>
      <span style={{ flexShrink: 0 }}>Certificate Number:</span>
      <FitText as="div" size={size} min={min} lineHeight={1.3} style={{ minWidth: 0, fontWeight: 700, color }}>
        {number}
      </FitText>
    </span>
  )
}

/** Sidebar: a primary panel on the left (the seal, the title, the number and dates), the rest left-aligned beside it. */
function SidebarPage({ d }: { d: SheetData }) {
  const { primary, accent } = d
  const seal = useId().replace(/[^a-zA-Z0-9]/g, '')
  const panel = 230
  const x0 = panel + 4 + 48
  const split = d.title.match(TITLE_SPLIT)
  const signLine = H - 84
  const label: CSSProperties = { fontSize: 9.5, lineHeight: '12px', letterSpacing: '0.18em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.6)' }
  return (
    <Paper d={d} clear={{ left: panel + 4 }}>
      <div style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: panel, background: primary }} />
      <div style={{ position: 'absolute', top: 0, bottom: 0, left: panel, width: 4, background: accent }} />

      {/* the panel: the seal, the title, then the number and dates at its foot */}
      <Seal id={`seal${seal}`} ribbon={WHITE} style={{ left: panel / 2 - 42, top: 40, width: 84 }} />
      <div data-hl="title" style={{ position: 'absolute', top: 176, left: 20, width: panel - 40, textAlign: 'center', color: WHITE }}>
        {split ? (
          <>
            <FitText
              as="h2"
              aria-label={d.title}
              size={23}
              min={12}
              lineHeight={28 / 23}
              style={{ margin: '0 auto', fontWeight: 800, letterSpacing: '0.16em', textTransform: 'uppercase' }}
            >
              {split[1]}
            </FitText>
            <FitText
              as="div"
              aria-hidden="true"
              size={11}
              min={8}
              lines={2}
              lineHeight={14 / 11}
              style={{ margin: '4px auto 0', fontWeight: 700, letterSpacing: '0.26em', textTransform: 'uppercase', color: accent }}
            >
              {split[2]}
            </FitText>
          </>
        ) : (
          <FitText
            as="h2"
            size={17}
            min={10}
            lines={4}
            lineHeight={22 / 17}
            style={{ margin: '0 auto', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase' }}
          >
            {d.title}
          </FitText>
        )}
      </div>
      <div style={{ position: 'absolute', left: 20, width: panel - 40, top: H - 118, textAlign: 'center', color: WHITE }}>
        <div style={label}>Certificate Number</div>
        <FitText as="div" size={11} min={6} lineHeight={14 / 11} style={{ marginTop: 2, fontWeight: 700 }}>
          {d.number}
        </FitText>
        <div style={{ ...label, marginTop: 12 }}>Issue Date</div>
        <div style={{ marginTop: 2, fontSize: 11, lineHeight: '14px' }}>{d.issued}</div>
        {d.validUntil && <div style={{ marginTop: 2, fontSize: 10, lineHeight: '13px', color: 'rgba(255,255,255,0.7)' }}>Valid Until: {d.validUntil}</div>}
      </div>

      {/* the logos: Sagarsoft left, the tenant's right */}
      <div data-hl="logo" style={logoRow(34, { left: x0 })}>
        <LeftLogo d={d} />
      </div>
      <div data-hl="tenantlogo" style={logoRow(34, { right: 44 })}>
        <TenantLogo d={d} />
      </div>

      {/* the wording, left-aligned and centred between the logos and the signatures */}
      <div
        style={{
          position: 'absolute',
          top: 96,
          bottom: 150,
          left: x0,
          right: 44,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-start',
          justifyContent: 'center',
        }}
      >
        <p data-hl="intro" style={{ margin: 0, fontSize: 12, lineHeight: 1.3, letterSpacing: '0.18em', textTransform: 'uppercase', color: MUTED }}>
          {d.intro}
        </p>
        <FitText
          size={32}
          min={18}
          lineHeight={1.2}
          style={{
            margin: '10px 0 0',
            minWidth: 220,
            paddingBottom: 4,
            borderBottom: `1.5px solid ${accent}`,
            fontFamily: SERIF,
            fontStyle: 'italic',
            fontWeight: 700,
            color: INK,
          }}
        >
          {d.learner}
        </FitText>
        <p style={{ margin: '14px 0 0', fontSize: 13, lineHeight: 1.3, color: MUTED }}>has successfully completed the course</p>
        <FitText size={22} min={13} lines={2} lineHeight={1.25} style={{ margin: '6px 0 0', fontWeight: 700, color: primary }}>
          {d.course}
        </FitText>
        {d.score && (
          <p data-hl="score" style={{ margin: '6px 0 0', fontSize: 12, lineHeight: 1.3, color: INK }}>
            with a score of <strong>{d.score}</strong>
          </p>
        )}
      </div>

      {d.signers.map((s, i) => (
        <SignBlock key={`${i}-${s.title}`} hl={`sig${i}`} x={x0 + i * 220} top={signLine - 50} align="left" serif={false} above={signerAbove(s)} line={!!s.src} fit={!s.src}>
          <SignerBelow s={s} />
        </SignBlock>
      ))}
    </Paper>
  )
}

/** The page in its design. */
export function CertificatePage({ data }: { data: SheetData }) {
  if (data.design === 'corporate' || data.design === 'minimal') return <LeftAlignedPage d={data} />
  if (data.design === 'sidebar') return <SidebarPage d={data} />
  return <CenteredPage d={data} />
}
