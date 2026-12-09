import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'

const STORAGE_KEY = 'lms-sidebar-collapsed'

/** Below this width (px) the sidebar becomes a slide-in drawer opened from the top bar, instead of a fixed column. */
const MOBILE_BREAKPOINT = 992
const MOBILE_QUERY = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`

interface SidebarCollapseValue {
  collapsed: boolean
  /** The user's choice: remembered across pages and reloads. */
  toggle: () => void
  /** For the app itself (the course player): applies now, without changing the remembered choice. */
  setCollapsed: (collapsed: boolean) => void
  /** True on phones / small tablets: the sidebar is an off-canvas drawer. */
  mobile: boolean
  drawerOpen: boolean
  setDrawerOpen: (open: boolean) => void
}

const SidebarCollapseContext = createContext<SidebarCollapseValue | undefined>(undefined)

/** Holds the sidebar's state, shared by the sidebar and the top bar's menu button. */
export function SidebarCollapseProvider({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(STORAGE_KEY) === '1'
    } catch {
      return false
    }
  })
  const toggle = useCallback(() => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(STORAGE_KEY, c ? '0' : '1')
      } catch {
        // storage unavailable - the toggle still works for this session
      }
      return !c
    })
  }, [])
  const [mobile, setMobile] = useState(() => window.matchMedia(MOBILE_QUERY).matches)
  const [drawerOpen, setDrawerOpen] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY)
    const onChange = () => {
      setMobile(mq.matches)
      if (!mq.matches) setDrawerOpen(false)
    }
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  return (
    <SidebarCollapseContext.Provider value={{ collapsed, toggle, setCollapsed, mobile, drawerOpen, setDrawerOpen }}>
      {children}
    </SidebarCollapseContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useSidebarCollapse(): SidebarCollapseValue {
  const ctx = useContext(SidebarCollapseContext)
  if (!ctx) throw new Error('useSidebarCollapse must be used inside <SidebarCollapseProvider>')
  return ctx
}
