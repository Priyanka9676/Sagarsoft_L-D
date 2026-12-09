import { PALETTE_VARS, brandPalette, isHex, type ColorMode, type Palette } from './palette'

/** The last brand colours seen on this domain, so a repeat visit paints in them before the lookup answers. */
export const BRAND_COLORS_KEY = 'kanvas.brandColors'

export interface BrandColors { primaryColor: string; secondaryColor?: string | null; accentColor?: string | null }

/** Only the primary colour is needed; a secondary or accent colour that is null or not hex is dropped, and its default stays. */
const isColors = (b: unknown): b is BrandColors => !!b && isHex((b as BrandColors).primaryColor)
const secondaryOf = (b: BrandColors) => (isHex(b.secondaryColor) ? b.secondaryColor : null)

/** An accent that is not a hex colour is dropped (the brand then uses its primary colour for buttons too). */
const accentOf = (b: BrandColors) => (isHex(b.accentColor) ? b.accentColor : null)

// Bootstrap's link colour (plain <a> elements) reads these; it needs the colour as "r, g, b" as well.
const BOOTSTRAP_VARS = ['--bs-primary', '--bs-primary-rgb', '--bs-link-color', '--bs-link-color-rgb', '--bs-link-hover-color', '--bs-link-hover-color-rgb']
const triplet = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')

const themeMeta = () => document.querySelector('meta[name="theme-color"]')
/** The tab colour index.html shipped with, captured before the first brand colour replaces it, so clearing can put it back. */
let shippedThemeColor: string | null | undefined
const setThemeColor = (color: string | null) => {
  const meta = themeMeta()
  if (!meta) return
  if (shippedThemeColor === undefined) shippedThemeColor = meta.getAttribute('content')
  if (color === null) { if (shippedThemeColor) meta.setAttribute('content', shippedThemeColor) } else meta.setAttribute('content', color)
}

/** The brand painted now (null: none, the CSS defaults show) and the mode it is painted for. */
let painted: BrandColors | null = null
let paintMode: ColorMode = 'light'

function paint(brand: BrandColors) {
  painted = brand
  const root = document.documentElement.style
  const p = brandPalette(brand.primaryColor, accentOf(brand), paintMode)
  for (const [key, name] of Object.entries(PALETTE_VARS)) root.setProperty(name, p[key as keyof Palette])
  const secondary = secondaryOf(brand)
  if (secondary) root.setProperty('--shell-secondary', secondary)
  else root.removeProperty('--shell-secondary')
  const bs: Record<string, string> = { primary: p.primary, 'link-color': p.primary, 'link-hover-color': p.primaryHover }
  for (const [name, color] of Object.entries(bs)) {
    root.setProperty(`--bs-${name}`, color)
    root.setProperty(`--bs-${name}-rgb`, triplet(color))
  }
  setThemeColor(p.side) // the brand colour itself, in either mode
  paintLightScope(paintMode === 'dark' ? brandPalette(brand.primaryColor, accentOf(brand)) : null)
}

/**
 * In dark mode a page, a certificate or authored content (class light-scope) keeps the brand's light colours: they are
 * set on it from a style element (brand-colors.css holds the default brand's). null takes them away.
 */
const LIGHT_SCOPE_ID = 'brand-light-scope'
function paintLightScope(light: Palette | null) {
  document.getElementById(LIGHT_SCOPE_ID)?.remove()
  if (!light) return
  const style = document.createElement('style')
  style.id = LIGHT_SCOPE_ID
  const vars = Object.entries(PALETTE_VARS).map(([key, name]) => `${name}:${light[key as keyof Palette]}`).join(';')
  style.textContent = `:root[data-theme='dark'] .light-scope{${vars}}`
  document.head.appendChild(style)
}

/**
 * Paints the brand in light or dark mode (src/brand/colorMode.tsx). With no brand painted the CSS defaults show, and
 * brand-colors.css holds them for both modes, so there is nothing to repaint.
 */
export function setBrandColorMode(mode: ColorMode) {
  if (mode === paintMode) return
  paintMode = mode
  if (painted) paint(painted)
}

/**
 * Sets the domain's brand colours on the page root - every --shell-* colour, worked out by brandPalette() from the
 * primary and accent colour - and remembers them.
 * A brand without a usable primary colour (null, missing, not hex) changes nothing: the app's default colours stay;
 * a null secondary or accent colour keeps its default too.
 */
export function applyBrandColors(brand: Partial<Record<keyof BrandColors, string | null>> | null | undefined) {
  if (!isColors(brand)) return
  paint(brand)
  try { localStorage.setItem(BRAND_COLORS_KEY, JSON.stringify([brand.primaryColor, secondaryOf(brand), accentOf(brand)])) } catch { /* blocked storage: this page load still has them */ }
}

/** Paints the remembered colours, if any; true when there were some (so the caller knows the first paint is already branded). */
export function restoreBrandColors(): boolean {
  try {
    const [primaryColor, secondaryColor, accentColor] = JSON.parse(localStorage.getItem(BRAND_COLORS_KEY) ?? 'null') ?? []
    const brand = { primaryColor, secondaryColor, accentColor }
    if (!isColors(brand)) return false
    paint(brand)
    return true
  } catch {
    return false
  }
}

/** This domain has no brand: forget the remembered colours and drop the inline variables, so the CSS default colours apply. */
export function clearBrandColors() {
  try { localStorage.removeItem(BRAND_COLORS_KEY) } catch { /* blocked storage */ }
  painted = null
  paintLightScope(null)
  const root = document.documentElement.style
  for (const name of [...Object.values(PALETTE_VARS), '--shell-secondary', ...BOOTSTRAP_VARS]) root.removeProperty(name)
  setThemeColor(null)
}

/**
 * The brand colours on the page root now (null: the defaults): the brand's own colours, not the dark-mode shades
 * painted from them. A primary colour put on the root by hand (index.html's first paint) counts too.
 */
export function paintedBrandColors(): BrandColors | null {
  if (painted) {
    const primaryColor = painted.primaryColor.toLowerCase()
    return { primaryColor, secondaryColor: secondaryOf(painted), accentColor: accentOf(painted)?.toLowerCase() ?? primaryColor }
  }
  const root = document.documentElement.style
  const primaryColor = root.getPropertyValue('--shell-primary')
  if (!isHex(primaryColor)) return null
  return { primaryColor, secondaryColor: root.getPropertyValue('--shell-secondary') || null, accentColor: root.getPropertyValue('--shell-accent') || null }
}
