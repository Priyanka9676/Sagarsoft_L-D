import { abortError } from './errors'
import { cleanQuery, resetRefresh, send, type Query, type TransportInit, type TransportResult } from './http'

/**
 * What the per-domain API modules (admin.ts, learning.ts, ...) call: get / post / put / patch / del / getBlob.
 * Built on the axios instance in http.ts (token, refresh, errors live in its interceptors). This file adds:
 *  - de-duplication of identical in-flight GETs (ref-counted, safe under React StrictMode),
 *  - a TTL cache for reference data (opt-in per call) with explicit invalidation,
 *  - AbortSignal support.
 * Pages call the domain modules, never this file or axios directly.
 */

export { ApiError, errorMessage } from './errors'
export {
  REFRESH_PATH, authEvents, buildUrl, cleanQuery, emit, getAccessToken, refreshAccessToken, sendKeepalive, setAccessToken,
} from './http'
export type { Query, TransportResult } from './http'

/** Replace {param} placeholders with URL-encoded values. */
export function buildPath(template: string, params: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (_m, name: string) => {
    if (!(name in params)) throw new Error(`Missing path parameter "${name}" for ${template}`)
    return encodeURIComponent(String(params[name]))
  })
}

// ---- GET de-duplication + cache ----
interface Inflight { promise: Promise<TransportResult>; controller: AbortController; refs: number }
const inflight = new Map<string, Inflight>()
const cache = new Map<string, { at: number; value: unknown }>()
export const REFERENCE_TTL_MS = 5 * 60 * 1000

export function invalidate(match?: string | ((key: string) => boolean)) {
  for (const key of [...cache.keys()]) {
    if (!match || (typeof match === 'string' ? key.includes(match) : match(key))) cache.delete(key)
  }
}
export function clearClientState() { cache.clear(); inflight.clear(); resetRefresh() }

function join(key: string, init: TransportInit, signal?: AbortSignal): Promise<TransportResult> {
  let entry = inflight.get(key)
  if (!entry) {
    const controller = new AbortController()
    const promise = send({ ...init, signal: controller.signal }).finally(() => {
      if (inflight.get(key) === entry) inflight.delete(key)
    })
    entry = { promise, controller, refs: 0 }
    inflight.set(key, entry)
    promise.catch(() => undefined)
  }
  const e = entry
  e.refs += 1
  return new Promise((resolve, reject) => {
    let done = false
    const release = () => {
      if (done) return
      done = true
      e.refs -= 1
      // Wait one tick: StrictMode's cleanup + remount happens synchronously and must re-join this request.
      if (e.refs <= 0) setTimeout(() => { if (e.refs <= 0) { e.controller.abort(); if (inflight.get(key) === e) inflight.delete(key) } }, 0)
    }
    signal?.addEventListener('abort', () => { release(); reject(abortError()) }, { once: true })
    if (signal?.aborted) { release(); reject(abortError()); return }
    e.promise.then((v) => { done = true; resolve(v) }, (err) => { done = true; reject(err) })
  })
}

export interface RequestOptions {
  query?: Query
  body?: unknown
  form?: FormData
  signal?: AbortSignal
  auth?: boolean
  /** cache the GET result for this many ms (reference data) */
  ttl?: number
}

export async function get<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const key = `GET ${path}?${cleanQuery(opts.query).map(([k, v]) => `${k}=${v}`).join('&')}`
  if (opts.ttl) {
    const hit = cache.get(key)
    if (hit && Date.now() - hit.at < opts.ttl) return hit.value as T
  }
  const r = await join(key, { method: 'GET', path, query: opts.query, auth: opts.auth ?? true }, opts.signal)
  if (opts.ttl) cache.set(key, { at: Date.now(), value: r.data })
  return r.data as T
}

async function mutate<T>(method: string, path: string, opts: RequestOptions): Promise<T> {
  const r = await send({ method, path, query: opts.query, body: opts.body, form: opts.form, signal: opts.signal, auth: opts.auth ?? true })
  return r.data as T
}
export const post = <T = void>(path: string, opts: RequestOptions = {}) => mutate<T>('POST', path, opts)
export const put = <T = void>(path: string, opts: RequestOptions = {}) => mutate<T>('PUT', path, opts)
export const patch = <T = void>(path: string, opts: RequestOptions = {}) => mutate<T>('PATCH', path, opts)
export const del = <T = void>(path: string, opts: RequestOptions = {}) => mutate<T>('DELETE', path, opts)

/** Authenticated binary GET (exports, PDFs). */
export async function getBlob(path: string, query?: Query, signal?: AbortSignal): Promise<{ blob: Blob; filename?: string }> {
  const r = await send({ method: 'GET', path, query, signal, blob: true, auth: true })
  return { blob: r.blob ?? new Blob(), filename: r.filename }
}

/** Download a file with the same filters as the screen. */
export async function downloadFile(path: string, query: Query | undefined, fallbackName: string) {
  const { blob, filename } = await getBlob(path, query)
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename ?? fallbackName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Items from either a bare array or a { items } page. */
export function asItems<T>(r: T[] | { items: T[] } | null | undefined): T[] {
  if (!r) return []
  return Array.isArray(r) ? r : r.items
}
