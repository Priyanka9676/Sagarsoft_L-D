/**
 * Every brand colour on screen, worked out from a domain's two brand colours:
 * - primary: the brand's main (usually dark) colour - menu, links, headings, active page, tooltips, borders, text tints;
 * - accent (optional, defaults to primary): primary buttons and the selected / hover tints behind items.
 * The default is the Sagarsoft look, taken from its logo: the navy behind the wordmark with lotus-orange buttons; with
 * primary #231f20 and accent #ffc222 it returns the NTE black-and-yellow look. Every surface is one solid colour (no gradients).
 *
 * brandTheme.ts sets these on <html> as CSS variables (PALETTE_VARS), the antd themes take them as colours, and
 * src/styles/base/brand-colors.css holds the default values (a test keeps them equal to DEFAULT_PALETTE).
 */

/** Sagarsoft navy, the logo's background: the sidebar and top bar. */
export const DEFAULT_PRIMARY = '#1b2039'
/** Soft peach (the lotus at its palest): the sign-in page's card side; brand-colors.css sets it as --shell-secondary. */
export const DEFAULT_SECONDARY = '#fdf0e7'
/**
 * Sagarsoft orange, the lotus's flame: primary buttons, white text on them. The logo's own #d04b1f is a shade too
 * light for white text (4.46:1); this one passes 4.5:1.
 */
export const DEFAULT_ACCENT = '#cc4a1c'

/** What TEXT and TINTS below were measured against. Not shown anywhere: other brands' greys and tints stay as they were. */
const REFERENCE_PRIMARY = '#5c2d91'

/** Light: the brand on white cards. Dark: the same brand on dark cards (the workspace's dark mode, src/brand/colorMode.tsx). */
export type ColorMode = 'light' | 'dark'

export interface Palette {
  /** the brand colour as ink and accents on a card (links, headings, icons); in dark mode a light shade of the brand */
  primary: string
  /** pressed / darker brand */
  primaryDark: string
  primaryHover: string
  /** lighter brand: focus borders, secondary brand icons */
  primaryLight: string
  /** soft brand: hover borders, scrollbar thumbs */
  primarySoft: string
  /** text and icons on a primary fill */
  onPrimary: string
  /** the sidebar's fill: the brand colour itself, in both modes */
  side: string
  /** the sidebar's logo block and footer: the brand colour with 20% black */
  sideDark: string
  /** the sidebar's highlight (its current page's marker): the accent where it reads on the sidebar, else its text colour */
  sideAccent: string
  /** text and icons on the sidebar: white or dark, never the accent */
  onSide: string
  /** quieter text and icons on the sidebar: onSide faded as far as it still reads */
  onSideMuted: string
  /** the fill behind the sidebar's current page */
  sideActive: string
  accent: string
  accentHover: string
  /** text and icons on an accent fill (primary buttons) */
  onAccent: string
  onAccentHover: string
  /** text, darkest to lightest: headings, body, secondary, labels, hints, placeholders */
  text900: string
  text700: string
  text600: string
  text500: string
  text400: string
  text300: string
  /** border lines, lightest to strongest */
  line100: string
  line150: string
  line200: string
  line300: string
  /** accent tints behind items, strongest to faintest: pressed, selected, hover, surface */
  tint300: string
  tint200: string
  tint100: string
  tint50: string
  /** page background */
  page: string
  /** cards, panels, the top bar and fields (white in light mode) */
  surface: string
  /** popups, menus and dropdowns: one step lighter than a card in dark mode (white in light mode) */
  raised: string
}

/** The CSS variable each palette colour is set as. */
export const PALETTE_VARS: Record<keyof Palette, string> = {
  primary: '--shell-primary',
  primaryDark: '--shell-primary-dark',
  primaryHover: '--shell-primary-hover',
  primaryLight: '--shell-primary-light',
  primarySoft: '--shell-primary-soft',
  onPrimary: '--shell-on-primary',
  side: '--shell-side',
  sideDark: '--shell-side-dark',
  sideAccent: '--shell-side-accent',
  onSide: '--shell-on-side',
  onSideMuted: '--shell-on-side-muted',
  sideActive: '--shell-side-active',
  accent: '--shell-accent',
  accentHover: '--shell-accent-hover',
  onAccent: '--shell-on-accent',
  onAccentHover: '--shell-on-accent-hover',
  text900: '--shell-text-900',
  text700: '--shell-text-700',
  text600: '--shell-text-600',
  text500: '--shell-text-500',
  text400: '--shell-text-400',
  text300: '--shell-text-300',
  line100: '--shell-line-100',
  line150: '--shell-line-150',
  line200: '--shell-line-200',
  line300: '--shell-line-300',
  tint300: '--shell-tint-300',
  tint200: '--shell-tint-200',
  tint100: '--shell-tint-100',
  tint50: '--shell-tint-50',
  page: '--shell-page',
  surface: '--shell-surface',
  raised: '--shell-raised',
}

type Rgb = [number, number, number]

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i
export const isHex = (s: unknown): s is string => typeof s === 'string' && HEX.test(s)

function rgb(hex: string): Rgb {
  const h = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, (c) => c + c) : hex
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb
}
const hex = (c: Rgb) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')

/** Same as CSS color-mix(in srgb, a (1-t), b t). */
const mix = (a: string, b: string, t: number) => {
  const [x, y] = [rgb(a), rgb(b)]
  return hex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t) as Rgb)
}

// sRGB <-> OKLab / OKLCH (https://bottosson.github.io/posts/oklab/)
const toLin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const toGamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)

function oklab(color: string): Rgb {
  const [r, g, b] = rgb(color).map((v) => toLin(v / 255))
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

function fromOklab([L, a, b]: Rgb): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(toGamma) as Rgb
}

export const lch = (color: string) => {
  const [L, a, b] = oklab(color)
  return { L, C: Math.hypot(a, b), h: Math.atan2(b, a) }
}

/** OKLCH to hex, lowering the chroma until the colour fits in sRGB. */
export function fromLch(L: number, C: number, h: number): string {
  for (let c = C; ; c *= 0.95) {
    const out = fromOklab([L, c * Math.cos(h), c * Math.sin(h)])
    if (c < 1e-4 || out.every((v) => v >= -1e-4 && v <= 1 + 1e-4)) return hex(out.map((v) => v * 255) as Rgb)
  }
}

export const deltaE = (a: string, b: string) => {
  const [x, y] = [oklab(a), oklab(b)]
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2])
}

const luminance = (color: string) => {
  const [r, g, b] = rgb(color).map((v) => toLin(v / 255))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}
const mostReadable = (bg: string, options: string[]) =>
  options.reduce((best, c) => (contrast(c, bg) > contrast(best, bg) ? c : best))

/** The text colours at the reference primary: each keeps its lightness and takes the brand's hue, at the same share of its chroma. */
const TEXT = { text900: '#1a1228', text700: '#3d3450', text600: '#5b4d75', text500: '#7b6b94', text400: '#9b87b5', text300: '#b5aac4' }
/** How much of the brand colour each line / tint holds (the rest is white). */
const LINES = { line100: 0.105, line150: 0.135, line200: 0.17, line300: 0.26 }
const TINTS = { tint300: 0.18, tint200: 0.09, tint100: 0.055, tint50: 0.025 }
/** The page canvas: a cool light grey with a hint of the accent, a step darker than the white cards so they stand out without heavy shadows. */
const PAGE = { base: '#f4f5f8', share: 0.03 }

function textTone(primary: string, ref: string) {
  const base = lch(REFERENCE_PRIMARY)
  const brand = lch(primary)
  const r = lch(ref)
  return fromLch(r.L, brand.C * (r.C / base.C), brand.h + (r.h - base.h))
}

/**
 * A light accent (yellow) at the default share would be next to invisible on white, so tints are scaled until the
 * selected tint sits as far from white as the reference one does.
 */
function tintBoost(accent: string) {
  const target = deltaE(mix(REFERENCE_PRIMARY, '#ffffff', 1 - TINTS.tint200), '#ffffff')
  let [lo, hi] = [0, 1]
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2
    if (deltaE(mix(accent, '#ffffff', 1 - mid), '#ffffff') < target) lo = mid
    else hi = mid
  }
  return Math.max(0.5, lo / TINTS.tint200)
}

const map = <T extends Record<string, number | string>, R>(o: T, f: (v: T[keyof T]) => R) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v as T[keyof T])])) as { [K in keyof T]: R }

/** `fg` faded into `bg`, by 38% at most, as far as it still reads at 4.5:1. */
function faded(fg: string, bg: string) {
  for (let t = 0.38; t > 0; t -= 0.02) {
    const c = mix(fg, bg, t)
    if (contrast(c, bg) >= 4.5) return c
  }
  return fg
}

const readable = (fg: string, bg: string) => contrast(fg, bg) >= 4.5

/**
 * The sidebar: the brand colour itself in both modes, with white or dark text, whichever reads on it, and the accent
 * as its highlight where that reads on it too (yellow on black for NTE).
 */
function sidePart(primary: string, accent: string, ownAccent: boolean, text900: string) {
  const onSide = mostReadable(primary, ['#ffffff', text900])
  const active = mix(primary, onSide, 0.12)
  return {
    side: primary,
    sideDark: mix(primary, '#000000', 0.2),
    sideAccent: ownAccent && readable(accent, primary) ? accent : onSide,
    onSide,
    onSideMuted: faded(onSide, primary),
    // a mid-tone brand (orange): its text would not read on a lighter fill, so the fill is darker instead
    sideActive: readable(onSide, active) ? active : mix(primary, '#000000', 0.2),
  }
}

/** The whole palette for a brand. A primary that is not hex gives the default look; an accent that is not hex, no accent. */
export function brandPalette(primaryColor: string, accentColor?: string | null, mode: ColorMode = 'light'): Palette {
  if (!isHex(primaryColor)) return mode === 'dark' ? brandPalette(DEFAULT_PRIMARY, DEFAULT_ACCENT, 'dark') : DEFAULT_PALETTE
  const primary = primaryColor.toLowerCase()
  const ownAccent = isHex(accentColor) && accentColor.toLowerCase() !== primary
  const accent = ownAccent ? accentColor.toLowerCase() : primary
  if (mode === 'dark') return darkPalette(primary, accent, ownAccent)
  const text = map(TEXT, (ref) => textTone(primary, ref))
  const boost = tintBoost(accent)

  const onPrimary = ownAccent && readable(accent, primary) ? accent : mostReadable(primary, ['#ffffff', text.text900])
  // white on a dark accent, the brand's own dark colour on a light one (black on yellow for NTE)
  const onAccent = readable('#ffffff', accent) ? '#ffffff' : readable(primary, accent) ? primary : mostReadable(accent, ['#ffffff', text.text900])
  return {
    primary,
    primaryDark: mix(primary, '#000000', 0.2),
    primaryHover: mix(primary, '#ffffff', 0.1),
    primaryLight: mix(primary, '#ffffff', 0.22),
    primarySoft: mix(primary, '#ffffff', 0.55),
    onPrimary,
    ...sidePart(primary, accent, ownAccent, text.text900),
    accent,
    // with its own accent, a primary button turns to the primary colour on hover (black with yellow text for NTE)
    accentHover: ownAccent ? primary : mix(accent, '#ffffff', 0.1),
    onAccent,
    onAccentHover: ownAccent ? onPrimary : onAccent,
    ...text,
    ...map(LINES, (share) => mix(primary, '#ffffff', 1 - share)),
    ...map(TINTS, (share) => mix(accent, '#ffffff', 1 - Math.min(1, share * boost))),
    page: mix(accent, PAGE.base, 1 - PAGE.share),
    surface: '#ffffff',
    raised: '#ffffff',
  }
}

/**
 * Dark mode. The greys are near-black with a hint of the brand's hue (OKLCH lightness below); the brand turns into a
 * light shade of itself wherever it is ink on a card; the sidebar keeps the brand colour itself; buttons keep the accent
 * when it stands out from a card (3:1), otherwise a lighter shade of it.
 */
const DARK = {
  page: 0.17, surface: 0.215, raised: 0.25,
  text: { text900: 0.94, text700: 0.86, text600: 0.78, text500: 0.7, text400: 0.63, text300: 0.52 },
  lines: { line100: 0.285, line150: 0.31, line200: 0.34, line300: 0.41 },
  /** how much of the accent each tint holds (the rest is the card colour) */
  tints: { tint300: 0.3, tint200: 0.2, tint100: 0.12, tint50: 0.06 },
  /** the brand as ink: at least this light */
  ink: 0.8,
}

function darkPalette(brand: string, brandAccent: string, ownAccent: boolean): Palette {
  const b = lch(brand)
  const grey = (L: number, share = 1) => fromLch(L, Math.min(b.C * 0.35, 0.022) * share, b.h)
  const surface = grey(DARK.surface)
  const text = map(DARK.text, (L) => grey(L, 0.6))
  const primary = b.L < DARK.ink ? fromLch(DARK.ink, Math.min(b.C * 1.1, 0.12), b.h) : brand
  // the accent as it is if it stands out from a card, otherwise lightened until it does
  let accent = brandAccent
  for (let { L, C, h } = lch(brandAccent); contrast(accent, surface) < 3 && L < 1; L += 0.02) accent = fromLch(L, C, h)
  const onDark = (bg: string) => (readable('#ffffff', bg) ? '#ffffff' : mostReadable(bg, ['#ffffff', grey(DARK.page)]))
  const onPrimary = onDark(primary)
  const onAccent = onDark(accent)
  // white text keeps reading on a slightly darker hover; dark text on a lighter one
  const accentHover = mix(accent, onAccent === '#ffffff' ? '#000000' : '#ffffff', 0.12)
  return {
    primary,
    // "darker" means stronger: further from the dark card, so lighter here
    primaryDark: mix(primary, '#ffffff', 0.2),
    primaryHover: mix(primary, '#ffffff', 0.1),
    primaryLight: mix(primary, surface, 0.22),
    primarySoft: mix(primary, surface, 0.55),
    onPrimary,
    ...sidePart(brand, brandAccent, ownAccent, textTone(brand, TEXT.text900)), // the same sidebar as in light mode
    accent: ownAccent ? accent : primary,
    accentHover: ownAccent ? accentHover : mix(primary, '#ffffff', 0.1),
    onAccent: ownAccent ? onAccent : onPrimary,
    onAccentHover: ownAccent ? (readable(onAccent, accentHover) ? onAccent : onDark(accentHover)) : onPrimary,
    ...text,
    ...map(DARK.lines, (L) => grey(L)),
    ...map(DARK.tints, (share) => mix(ownAccent ? accent : primary, surface, 1 - share)),
    page: grey(DARK.page),
    surface,
    raised: grey(DARK.raised),
  }
}

export const DEFAULT_PALETTE: Palette = brandPalette(DEFAULT_PRIMARY, DEFAULT_ACCENT)
/** The default look in dark mode: brand-colors.css holds it under :root[data-theme='dark']. */
export const DEFAULT_DARK_PALETTE: Palette = brandPalette(DEFAULT_PRIMARY, DEFAULT_ACCENT, 'dark')

/** `color` at `alpha` (0-1) over transparent, for shadows and overlays. */
export const alpha = (color: string, a: number) => {
  const [r, g, b] = rgb(color)
  return `rgba(${r}, ${g}, ${b}, ${a})`
}
