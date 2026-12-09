import axios, { type AxiosAdapter, type AxiosResponse } from 'axios'
import { env } from '../config/env'
import { abortError, ApiError, errorFrom, NETWORK_ERROR_MESSAGE } from './errors'
import { mockTransport } from './mock'

/**
 * The axios instance every API call goes through, and its interceptors:
 *
 *  request  -> adds the bearer token (held in memory only) to authenticated calls
 *  response -> 401: one shared refresh (single flight), then one retry; still 401 -> "unauthorized" event
 *              403: "forbidden" event; any other 4xx/5xx -> ApiError (422 details become field errors)
 *  error    -> aborted -> AbortError; network failure -> ApiError with status 0
 *
 * It runs on axios's fetch adapter (cookies included for the refresh cookie), or on the mock adapter when VITE_USE_MOCK
 * is on, so the interceptors behave the same with the mock data. Pages never import this file: they use the functions
 * in client.ts and the per-domain modules (admin.ts, learning.ts, ...). Only sendKeepalive (below) skips axios.
 */

export type Query = Record<string, string | number | boolean | null | undefined>

/** One request as the client layer describes it. */
export interface TransportInit {
  method: string
  path: string
  query?: Query
  body?: unknown
  form?: FormData
  headers?: Record<string, string>
  signal?: AbortSignal
  blob?: boolean
  auth: boolean
}

export interface TransportResult { status: number; data: unknown; blob?: Blob; filename?: string }

declare module 'axios' {
  interface AxiosRequestConfig {
    /** the request as the client layer described it (the mock adapter answers from it) */
    lms?: TransportInit
    /** hand the response back untouched: no refresh, no events, no error (the refresh call, keep-alive saves) */
    lmsRaw?: boolean
    /** set on the one retry after a refresh */
    lmsRetried?: boolean
  }
}

/** Session refresh endpoint; lives here because the request layer itself calls it (auth.ts re-exports it in authPaths). */
export const REFRESH_PATH = '/lms/auth/refresh'

// ---- token + events ----
let accessToken: string | null = null
export function setAccessToken(token: string | null) { accessToken = token }
export function getAccessToken() { return accessToken }

export const authEvents = new EventTarget()
export const emit = (name: 'unauthorized' | 'forbidden') => authEvents.dispatchEvent(new Event(name))

// ---- urls ----
export function cleanQuery(query?: Query): [string, string][] {
  if (!query) return []
  return Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => [k, String(v)] as [string, string])
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
}

export function buildUrl(path: string, query?: Query): string {
  const qs = new URLSearchParams(cleanQuery(query)).toString()
  return `${env.apiBaseUrl}${path}${qs ? `?${qs}` : ''}`
}

// ---- the instance ----
/** VITE_USE_MOCK: answers from the in-browser mock data instead of the network. */
const mockAdapter: AxiosAdapter = async (config) => {
  const r = await mockTransport(config.lms!)
  const headers: Record<string, string> = r.filename
    ? { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(r.filename)}` }
    : {}
  return { data: r.blob ?? r.data, status: r.status, statusText: '', headers, config, request: null }
}

export const http = axios.create({
  adapter: env.useMock ? mockAdapter : 'fetch',
  withCredentials: true, // the HttpOnly refresh cookie
  validateStatus: () => true, // every status reaches the response interceptor, which decides what is an error
  transformResponse: [(data: unknown) => data], // parsed leniently below: a body that is not JSON reads as null
})

http.interceptors.request.use((config) => {
  if (config.lms?.auth && accessToken) config.headers.set('Authorization', `Bearer ${accessToken}`)
  return config
})

http.interceptors.response.use(
  async (res) => {
    res.data = await parseBody(res)
    const init = res.config.lms
    if (res.config.lmsRaw || !init) return res
    if (res.status === 401 && init.auth) {
      if (!res.config.lmsRetried && (await refreshAccessToken())) return http.request({ ...res.config, lmsRetried: true })
      accessToken = null
      emit('unauthorized')
      throw errorFrom(401, res.data)
    }
    if (res.status === 403) emit('forbidden')
    if (res.status >= 400) throw errorFrom(res.status, res.data)
    return res
  },
  (error: unknown) => {
    if (axios.isCancel(error) || (error as Error)?.name === 'AbortError') throw abortError()
    if (error instanceof ApiError) throw error
    throw new ApiError(NETWORK_ERROR_MESSAGE, 0)
  },
)

async function parseBody(res: AxiosResponse): Promise<unknown> {
  if (res.status === 204) return null
  let data: unknown = res.data
  if (data instanceof Blob) {
    if (res.status < 400) return data // a download
    data = await data.text() // an error answered to a download: read its JSON detail
  }
  if (typeof data !== 'string') return data ?? null
  if (!data) return null
  try { return JSON.parse(data) } catch { return null }
}

function filenameOf(contentDisposition: unknown): string | undefined {
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(String(contentDisposition ?? ''))
  return m ? decodeURIComponent(m[1]) : undefined
}

// ---- refresh (single flight) ----
let refreshing: Promise<boolean> | null = null

/** Exchange the HttpOnly refresh cookie for a new access token. Resolves false when there is no valid session. */
export function refreshAccessToken(): Promise<boolean> {
  if (!refreshing) {
    refreshing = (async () => {
      try {
        const headers = { 'X-LMS-Client': 'web', Accept: 'application/json' }
        const r = await http.request({
          method: 'POST', url: buildUrl(REFRESH_PATH), headers, responseType: 'text',
          lms: { method: 'POST', path: REFRESH_PATH, headers, auth: false }, lmsRaw: true,
        })
        const token = (r.data as { accessToken?: unknown } | null)?.accessToken
        if (r.status >= 200 && r.status < 300 && typeof token === 'string') {
          accessToken = token
          return true
        }
        return false
      } catch {
        return false
      } finally {
        setTimeout(() => { refreshing = null }, 0)
      }
    })()
  }
  return refreshing
}

export function resetRefresh() { refreshing = null }

// ---- sending ----
/** Sends one request through the instance (interceptors included). Throws ApiError, or AbortError when cancelled. */
export async function send(init: TransportInit): Promise<TransportResult> {
  const headers: Record<string, string> = { Accept: init.blob ? '*/*' : 'application/json', ...init.headers }
  let data: unknown
  if (init.form) data = init.form // axios sets the multipart boundary
  else if (init.body !== undefined) {
    headers['Content-Type'] = 'application/json'
    data = JSON.stringify(init.body)
  }
  const res = await http.request({
    method: init.method, url: buildUrl(init.path, init.query), headers, data, signal: init.signal,
    responseType: init.blob ? 'blob' : 'text', lms: init,
  })
  if (init.blob && res.data instanceof Blob) {
    return { status: res.status, data: null, blob: res.data, filename: filenameOf(res.headers['content-disposition']) }
  }
  return { status: res.status, data: res.data }
}

/**
 * Fire-and-forget request that survives the page closing (fetch keepalive; sendBeacon cannot set headers).
 * Same auth header as every other call; failures (offline, expired token) are ignored on purpose.
 *
 * The one call that bypasses axios on purpose: while the page closes, the request must start at once, in the same
 * moment as the close. Axios first runs its interceptors as promise steps, and a browser leaving the page does not wait
 * for those, so the save could be lost.
 */
export function sendKeepalive(method: 'PUT' | 'POST', path: string, body: unknown): void {
  if (env.useMock) return
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json', Accept: 'application/json' }
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`
    void fetch(buildUrl(path), { method, headers, body: JSON.stringify(body), keepalive: true, credentials: 'include' }).catch(() => undefined)
  } catch { /* ignore */ }
}
