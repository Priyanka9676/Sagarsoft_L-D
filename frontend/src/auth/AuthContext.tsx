import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import * as authApi from '../api/auth'
import { authEvents } from '../api/client'
import type { LoginBody, Me } from '../api/types'
import { SplashScreen } from '../components/ui/SplashScreen'

type Status = 'loading' | 'authenticated' | 'anonymous'
interface AuthValue {
  status: Status
  /** the launch splash has shown for its time since the page was opened */
  launched: boolean
  user: Me | null
  login: (body: LoginBody) => Promise<void>
  logout: () => Promise<void>
  /** re-read /lms/auth/me (e.g. after privileges changed) */
  reloadMe: () => Promise<void>
  has: (privilege: string) => boolean
}

const AuthContext = createContext<AuthValue | null>(null)

/** `splashMs`: how long a signed-in user sees the launch splash, counted from the page being opened (0: only while the session is restored). */
export function AuthProvider({ children, splashMs = 0 }: { children: ReactNode; splashMs?: number }) {
  const [user, setUser] = useState<Me | null>(null)
  const [status, setStatus] = useState<Status>('loading')
  const [launched, setLaunched] = useState(() => performance.now() >= splashMs)

  useEffect(() => {
    const timer = setTimeout(() => setLaunched(true), Math.max(0, splashMs - performance.now()))
    return () => clearTimeout(timer)
  }, [splashMs])

  // Session restore on page load: refresh cookie -> /lms/auth/me (memoised, so StrictMode does it once).
  useEffect(() => {
    let live = true
    authApi.restoreSession().then((me) => {
      if (!live) return
      setUser(me)
      setStatus(me ? 'authenticated' : 'anonymous')
    })
    return () => { live = false }
  }, [])

  // Central 401 handling: after a failed refresh the client emits this and we go back to /login.
  useEffect(() => {
    const onUnauthorized = () => { setUser(null); setStatus('anonymous'); authApi.resetRestore() }
    authEvents.addEventListener('unauthorized', onUnauthorized)
    return () => authEvents.removeEventListener('unauthorized', onUnauthorized)
  }, [])

  const login = useCallback(async (body: LoginBody) => {
    const me = await authApi.login(body)
    setUser(me)
    setStatus('authenticated')
  }, [])

  const logout = useCallback(async () => {
    try { await authApi.logout() } finally {
      authApi.resetRestore()
      setUser(null)
      setStatus('anonymous')
    }
  }, [])

  const reloadMe = useCallback(async () => {
    const me = await authApi.fetchMe(undefined, true)
    setUser(me)
  }, [])

  const value = useMemo<AuthValue>(
    () => ({ status, launched, user, login, logout, reloadMe, has: (p) => !!user?.privileges.includes(p) }),
    [status, launched, user, login, logout, reloadMe],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>')
  return ctx
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { status, launched } = useAuth()
  const location = useLocation()
  // a visitor who must sign in is not held: the login page opens at once
  if (status === 'loading' || (status === 'authenticated' && !launched)) return <SplashScreen />
  if (status === 'anonymous') return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  return <>{children}</>
}

/** Cosmetic guard; the backend enforces every route again. */
export function RequirePrivilege({ privilege, anyOf, children }: { privilege?: string; anyOf?: string[]; children: ReactNode }) {
  const { has } = useAuth()
  const location = useLocation()
  const ok = anyOf ? anyOf.some(has) : privilege ? has(privilege) : true
  if (!ok) return <Navigate to="/403" replace state={{ from: location.pathname }} />
  return <>{children}</>
}
