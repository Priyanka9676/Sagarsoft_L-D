import { REFERENCE_TTL_MS, REFRESH_PATH, buildUrl, clearClientState, get, invalidate, post, put, refreshAccessToken, setAccessToken } from './client'
import type { LoginBody, LoginResponse, Me } from './types'

/** API paths used by this module (relative to VITE_API_BASE_URL). {param} placeholders are filled by buildPath. */
export const authPaths = {
  AUTH_LOGIN: '/lms/auth/login',
  AUTH_REFRESH: REFRESH_PATH,
  AUTH_LOGOUT: '/lms/auth/logout',
  AUTH_SSO_CONFIG: '/lms/auth/sso/config',
  AUTH_SSO_LOGIN: '/lms/auth/sso/login',
  AUTH_ME: '/lms/auth/me',
  AUTH_CHANGE_PASSWORD: '/lms/auth/change-password',
  AUTH_TIME_ZONE: '/lms/auth/me/time-zone',
  HEALTH: '/lms/health',
} as const

export async function login(body: LoginBody): Promise<Me> {
  const r = await post<LoginResponse>(authPaths.AUTH_LOGIN, { body, auth: false })
  setAccessToken(r.accessToken)
  invalidate('/auth/me')
  return r.user
}

/** Whether the server has Microsoft sign-in set up. */
export const getSsoConfig = (signal?: AbortSignal) => get<{ enabled: boolean }>(authPaths.AUTH_SSO_CONFIG, { auth: false, signal })

/** Where "Sign in with Microsoft" sends the browser (a page load, not an API call); the server brings it back here. */
export const ssoLoginUrl = (path = '') => buildUrl(authPaths.AUTH_SSO_LOGIN, { returnTo: window.location.origin + path })

export async function logout(): Promise<void> {
  try {
    await post(authPaths.AUTH_LOGOUT)
  } finally {
    setAccessToken(null)
    clearClientState()
  }
}

/** /lms/auth/me is the only source of menu/route privileges. */
export const fetchMe = (signal?: AbortSignal, fresh = false) => {
  if (fresh) invalidate(authPaths.AUTH_ME)
  return get<Me>(authPaths.AUTH_ME, { ttl: REFERENCE_TTL_MS, signal })
}

/** The time zone the user sees times in (calendar, notifications); null = the organisation's. Returns the new /me. */
export async function setTimeZone(timeZone: string | null): Promise<Me> {
  const me = await put<Me>(authPaths.AUTH_TIME_ZONE, { body: { timeZone } })
  invalidate(authPaths.AUTH_ME)
  return me
}

export const changePassword = (body: { currentPassword: string; newPassword: string }) => post(authPaths.AUTH_CHANGE_PASSWORD, { body })

/** Restore a session on page load via the HttpOnly refresh cookie; memoised so StrictMode does not refresh twice. */
let restore: Promise<Me | null> | null = null
export function restoreSession(): Promise<Me | null> {
  if (!restore) {
    restore = (async () => {
      if (!(await refreshAccessToken())) return null
      try { return await fetchMe(undefined, true) } catch { return null }
    })()
  }
  return restore
}
export function resetRestore() { restore = null }
