import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { ConfigProvider } from 'antd'
import { getBrandByHost } from '../api/brand'
import { ApiError } from '../api/client'
import type { Brand } from '../api/types'
import { antdTheme } from '../styles/antdTheme'
import { BrandLoading } from './BrandLoading'
import { applyBrandIdentity, clearBrandIdentity, shownBrandIdentity, type BrandIdentity } from './brandIdentity'
import { applyBrandColors, clearBrandColors, paintedBrandColors, setBrandColorMode } from './brandTheme'
import { useColorMode } from './colorMode'
import { DEFAULT_DARK_PALETTE, DEFAULT_PALETTE, brandPalette, type Palette } from './palette'

/**
 * loading: the lookup is in flight. found: the domain is an active brand, or the lookup failed for any reason other than
 * a 404 (signing in would fail on its own, and a lookup hiccup must not lock everybody out; brand is then null).
 * missing: the API answered 404, so this domain is not a brand and the sign-in page does not exist.
 */
export type BrandStatus = 'loading' | 'found' | 'missing'
interface BrandValue { status: BrandStatus; brand: Brand | null }

const BrandContext = createContext<BrandValue | null>(null)
const ReloadContext = createContext<() => Promise<void>>(async () => {})
const PaletteContext = createContext<Palette>(DEFAULT_PALETTE)
const IdentityContext = createContext<BrandIdentity | null>(null)

/** How long a first-time visitor waits on the neutral loading screen before the app opens anyway. */
const GATE_TIMEOUT_MS = 8000

/**
 * The one place that asks the API which brand this domain is; everything else reads it with useBrand().
 *
 * On every page load it asks again (React state does not survive a refresh). What is on screen until it answers:
 * - hadSaved (a repeat visit, the saved colours are already painted): the app renders at once;
 * - otherwise (a first visit): a neutral loading screen, so the default colours are never shown for a branded domain.
 * A 404 returns the page to the default colours; any other failure leaves whatever colours are showing.
 * The antd components below it take the same colours (antdTheme with the brand's palette). The brand's name, logo and
 * tab icon (useBrandIdentity) follow the same rules, from the remembered ones until the lookup answers.
 */
export function BrandProvider({ children, hadSaved, gateTimeoutMs = GATE_TIMEOUT_MS }: { children: ReactNode; hadSaved: boolean; gateTimeoutMs?: number }) {
  const [value, setValue] = useState<BrandValue>({ status: 'loading', brand: null })
  const [open, setOpen] = useState(hadSaved)
  const [colors, setColors] = useState(paintedBrandColors) // the remembered colours main.tsx painted, if any
  const { mode } = useColorMode() // light, or dark in the workspace when the person picked it (colorMode.tsx)
  const palette = useMemo(
    () => (colors ? brandPalette(colors.primaryColor, colors.accentColor, mode) : mode === 'dark' ? DEFAULT_DARK_PALETTE : DEFAULT_PALETTE),
    [colors, mode],
  )
  const theme = useMemo(() => antdTheme(palette, mode), [palette, mode])
  // the page root's colours follow the mode before the browser paints (the stylesheets read them there)
  useLayoutEffect(() => setBrandColorMode(mode), [mode])
  const [identity, setIdentity] = useState(shownBrandIdentity) // the remembered one main.tsx showed, if any

  const show = useCallback((brand: Brand | null) => {
    applyBrandColors(brand) // sets every --shell-* colour on <html>; the CSS reads them from there
    setColors(paintedBrandColors())
    if (brand) {
      applyBrandIdentity(brand)
      setIdentity(shownBrandIdentity())
    }
    setValue({ status: 'found', brand })
  }, [])
  const reload = useCallback(async () => show(await getBrandByHost(window.location.host)), [show])

  useEffect(() => {
    const ctrl = new AbortController()
    // A lookup that hangs must not hold a first-time visitor on the loading screen: open the app without a verdict.
    const timer = setTimeout(() => {
      setValue((v) => (v.status === 'loading' ? { status: 'found', brand: null } : v))
      setOpen(true)
    }, gateTimeoutMs)
    getBrandByHost(window.location.host, ctrl.signal)
      .then((brand) => {
        show(brand)
        clearTimeout(timer)
        setOpen(true)
      })
      .catch((e) => {
        if ((e as Error).name === 'AbortError') return // an effect that was cleaned up (StrictMode): not an answer
        console.warn('[brand]', window.location.host, e instanceof ApiError ? `answered ${e.status}: ${e.message}` : e)
        const missing = e instanceof ApiError && e.status === 404
        if (missing) {
          clearBrandColors()
          setColors(null)
          clearBrandIdentity()
          setIdentity(null)
        }
        setValue({ status: missing ? 'missing' : 'found', brand: null })
        clearTimeout(timer)
        setOpen(true)
      })
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [gateTimeoutMs, show])

  if (!open) return <BrandLoading />
  return (
    <BrandContext.Provider value={value}>
      <PaletteContext.Provider value={palette}>
        <IdentityContext.Provider value={identity}>
          <ReloadContext.Provider value={reload}>
            <ConfigProvider theme={theme}>{children}</ConfigProvider>
          </ReloadContext.Provider>
        </IdentityContext.Provider>
      </PaletteContext.Provider>
    </BrandContext.Provider>
  )
}

/** The brand colours as values (for antd themes and anything that cannot use the --shell-* CSS variables). */
// eslint-disable-next-line react-refresh/only-export-components
export const useBrandPalette = () => useContext(PaletteContext)

/** The brand's name, logo and icon (null fields, or null outside BrandProvider: show the Sagarsoft default). */
// eslint-disable-next-line react-refresh/only-export-components
export const useBrandIdentity = () => useContext(IdentityContext)

/** The brand from the lookup, or null (still asking, no brand, or outside BrandProvider); unlike useBrand it never throws. */
// eslint-disable-next-line react-refresh/only-export-components
export const useBrandOrNull = () => useContext(BrandContext)?.brand ?? null

/** Reads the brand again, after it was saved (does nothing outside BrandProvider). */
// eslint-disable-next-line react-refresh/only-export-components
export const useBrandReload = () => useContext(ReloadContext)

// eslint-disable-next-line react-refresh/only-export-components
export function useBrand(): BrandValue {
  const ctx = useContext(BrandContext)
  if (!ctx) throw new Error('useBrand must be used inside <BrandProvider>')
  return ctx
}
