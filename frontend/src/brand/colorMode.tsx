import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import type { ColorMode } from './palette'

/**
 * Light or dark: each person picks Light, Dark or System (follow the computer's setting) from the top bar; the choice
 * is kept in this browser. Dark mode is for the workspace only: the sign-in page always shows the brand as designed,
 * so the mode in force is light until AppLayout says the workspace is on screen (useWorkspaceColorMode).
 *
 * The mode in force is set on <html> as data-theme="light|dark": the stylesheets read it (src/styles/base/tones.css,
 * brand-colors.css) and BrandProvider paints the brand colours for it (palette.ts).
 */
export type ColorModeChoice = ColorMode | 'system'

export const COLOR_MODE_KEY = 'kanvas.colorMode'
const CHOICES: ColorModeChoice[] = ['light', 'dark', 'system']
const DARK_QUERY = '(prefers-color-scheme: dark)'

function savedChoice(): ColorModeChoice {
  try {
    const saved = localStorage.getItem(COLOR_MODE_KEY) as ColorModeChoice | null
    return saved && CHOICES.includes(saved) ? saved : 'light'
  } catch {
    return 'light'
  }
}

const systemIsDark = () => typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches

interface ColorModeValue {
  /** what the person picked */
  choice: ColorModeChoice
  setChoice: (choice: ColorModeChoice) => void
  /** the mode in force now: light outside the workspace, whatever the choice */
  mode: ColorMode
  /** AppLayout: the workspace is (not) on screen */
  setWorkspace: (on: boolean) => void
}

const ColorModeContext = createContext<ColorModeValue>({ choice: 'light', setChoice: () => {}, mode: 'light', setWorkspace: () => {} })

export function ColorModeProvider({ children }: { children: ReactNode }) {
  const [choice, setChoiceState] = useState(savedChoice)
  const [systemDark, setSystemDark] = useState(systemIsDark)
  const [workspace, setWorkspace] = useState(false)

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const query = window.matchMedia(DARK_QUERY)
    const onChange = () => setSystemDark(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  const setChoice = useCallback((next: ColorModeChoice) => {
    setChoiceState(next)
    try { localStorage.setItem(COLOR_MODE_KEY, next) } catch { /* blocked storage: this page load still has it */ }
  }, [])

  const chosen: ColorMode = choice === 'system' ? (systemDark ? 'dark' : 'light') : choice
  const mode: ColorMode = workspace ? chosen : 'light'

  // before the browser paints, so switching (or opening the workspace) never shows a frame in the old mode
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.theme = mode
    root.dataset.bsTheme = mode // Bootstrap's own colour classes (text-success, bg-success-subtle...) follow too
  }, [mode])

  const value = useMemo(() => ({ choice, setChoice, mode, setWorkspace }), [choice, setChoice, mode])
  return <ColorModeContext.Provider value={value}>{children}</ColorModeContext.Provider>
}

/** The person's choice and the mode in force. */
// eslint-disable-next-line react-refresh/only-export-components
export const useColorMode = () => useContext(ColorModeContext)

/** AppLayout: while it is mounted, the workspace follows the person's choice. */
// eslint-disable-next-line react-refresh/only-export-components
export function useWorkspaceColorMode() {
  const { setWorkspace } = useContext(ColorModeContext)
  useLayoutEffect(() => {
    setWorkspace(true)
    return () => setWorkspace(false)
  }, [setWorkspace])
}
