import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from './renderApp'
import { ALL_PRIVILEGES, server } from './server'
import { COLOR_MODE_KEY } from '../brand/colorMode'
import { applyBrandColors, clearBrandColors, paintedBrandColors, setBrandColorMode } from '../brand/brandTheme'
import { DEFAULT_DARK_PALETTE } from '../brand/palette'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  localStorage.removeItem(COLOR_MODE_KEY)
  setBrandColorMode('light')
  clearBrandColors()
  delete document.documentElement.dataset.theme
  delete document.documentElement.dataset.bsTheme
})
afterAll(() => server.close())

const theme = () => document.documentElement.dataset.theme
const prop = (name: string) => document.documentElement.style.getPropertyValue(name)

/** The computer's light / dark setting, as matchMedia reports it. */
function systemDark(dark: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation((query: string) => ({
    matches: dark && query === '(prefers-color-scheme: dark)', media: query, onchange: null,
    addListener: () => undefined, removeListener: () => undefined,
    addEventListener: () => undefined, removeEventListener: () => undefined, dispatchEvent: () => false,
  }) as unknown as MediaQueryList)
}

describe('light and dark mode', () => {
  it('the top bar switches the workspace to dark and back, and remembers the choice', async () => {
    const user = userEvent.setup()
    const { restore } = await renderApp('/', ALL_PRIVILEGES)
    await user.click(await screen.findByRole('button', { name: 'Theme: Light' }))
    expect(theme()).toBe('light')
    await user.click(await screen.findByRole('menuitem', { name: 'Dark' }))
    expect(theme()).toBe('dark')
    expect(document.documentElement.dataset.bsTheme).toBe('dark') // Bootstrap's classes follow
    expect(localStorage.getItem(COLOR_MODE_KEY)).toBe('dark')
    await user.click(screen.getByRole('button', { name: 'Theme: Dark' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Light' }))
    expect(theme()).toBe('light')
    expect(localStorage.getItem(COLOR_MODE_KEY)).toBe('light')
    restore()
  })

  it('a saved dark choice opens the workspace dark; the sign-in page stays light', async () => {
    localStorage.setItem(COLOR_MODE_KEY, 'dark')
    const signedIn = await renderApp('/', ALL_PRIVILEGES)
    expect(await screen.findByRole('button', { name: 'Theme: Dark' })).toBeInTheDocument()
    expect(theme()).toBe('dark')
    signedIn.restore()
    signedIn.unmount()

    const signIn = await renderApp('/login', ALL_PRIVILEGES, { authenticated: false })
    expect(await screen.findByRole('button', { name: /sign in/i })).toBeInTheDocument()
    expect(theme()).toBe('light')
    signIn.restore()
  })

  it('System follows the computer: dark when it is set to dark', async () => {
    systemDark(true)
    localStorage.setItem(COLOR_MODE_KEY, 'system')
    const { restore } = await renderApp('/', ALL_PRIVILEGES)
    expect(await screen.findByRole('button', { name: 'Theme: System' })).toBeInTheDocument()
    expect(theme()).toBe('dark')
    restore()
  })

  it('starts light when nothing (or junk) was chosen', async () => {
    systemDark(true) // System is not the default: the look only changes when someone picks it
    localStorage.setItem(COLOR_MODE_KEY, 'purple')
    const { restore } = await renderApp('/', ALL_PRIVILEGES)
    expect(await screen.findByRole('button', { name: 'Theme: Light' })).toBeInTheDocument()
    expect(theme()).toBe('light')
    restore()
  })
})

describe('the brand painted in dark mode', () => {
  it('repaints the page root in the dark palette and keeps the sidebar in the brand colour', () => {
    applyBrandColors({ primaryColor: '#1b2039', secondaryColor: null, accentColor: '#cc4a1c' })
    expect(prop('--shell-surface')).toBe('#ffffff')
    setBrandColorMode('dark')
    expect(prop('--shell-surface')).toBe(DEFAULT_DARK_PALETTE.surface)
    expect(prop('--shell-text-900')).toBe(DEFAULT_DARK_PALETTE.text900)
    expect(prop('--shell-side')).toBe('#1b2039')
    // the brand's own colours, not the dark shades painted from them
    expect(paintedBrandColors()).toEqual({ primaryColor: '#1b2039', secondaryColor: null, accentColor: '#cc4a1c' })
  })

  it("gives pages and certificates (light-scope) the brand's light colours, and takes them away again", () => {
    applyBrandColors({ primaryColor: '#1b5e20', secondaryColor: null })
    setBrandColorMode('dark')
    const scope = document.getElementById('brand-light-scope')
    expect(scope?.textContent).toContain('.light-scope{')
    expect(scope?.textContent).toContain('--shell-primary:#1b5e20')
    expect(scope?.textContent).toContain('--shell-surface:#ffffff')
    setBrandColorMode('light')
    expect(document.getElementById('brand-light-scope')).toBeNull()
  })
})
