import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { ApiError, authEvents, clearClientState, get, getAccessToken, setAccessToken } from '../api/client'
import { resetRestore } from '../api/auth'
import { listUsers } from '../api/admin'
import { createBatch } from '../api/learning'
import { ROUTES } from '../api/paths'
import { server, session, url } from './server'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())
beforeEach(() => {
  clearClientState()
  resetRestore()
  setAccessToken(null)
  session.refreshOk = true
  session.refreshCalls = 0
})

describe('api client', () => {
  it('calls the route configured in .env with the bearer token', async () => {
    setAccessToken('abc')
    let seen: { auth: string | null; path: string; query: string } | null = null
    server.use(http.get(url(ROUTES.USERS), ({ request }) => {
      const u = new URL(request.url)
      seen = { auth: request.headers.get('Authorization'), path: u.pathname, query: u.search }
      return HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 15 })
    }))
    await listUsers({ q: 'ann', page: 2, pageSize: 15, empty: '' })
    expect(seen).toEqual({ auth: 'Bearer abc', path: ROUTES.USERS, query: '?page=2&pageSize=15&q=ann' })
  })

  it('on 401 refreshes once (X-LMS-Client header, cookies included) and retries with the new token', async () => {
    setAccessToken('expired')
    const auths: (string | null)[] = []
    let refreshHeader: string | null = null
    server.use(
      http.post(url(ROUTES.AUTH_REFRESH), ({ request }) => {
        refreshHeader = request.headers.get('X-LMS-Client')
        session.refreshCalls += 1
        return HttpResponse.json({ accessToken: 'fresh', expiresIn: 900 })
      }),
      http.get(url(ROUTES.USERS), ({ request }) => {
        auths.push(request.headers.get('Authorization'))
        return request.headers.get('Authorization') === 'Bearer fresh' ? HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 15 }) : HttpResponse.json({ detail: 'expired' }, { status: 401 })
      }),
    )
    await expect(listUsers({})).resolves.toMatchObject({ total: 0 })
    expect(auths).toEqual(['Bearer expired', 'Bearer fresh'])
    expect(refreshHeader).toBe('web')
    expect(session.refreshCalls).toBe(1)
    expect(getAccessToken()).toBe('fresh')
  })

  it('shares one refresh between parallel requests that all got 401 (single flight)', async () => {
    setAccessToken('expired')
    server.use(
      http.post(url(ROUTES.AUTH_REFRESH), async () => { session.refreshCalls += 1; await new Promise((r) => setTimeout(r, 30)); return HttpResponse.json({ accessToken: 'fresh', expiresIn: 900 }) }),
      http.get(url(ROUTES.USERS), ({ request }) => (request.headers.get('Authorization') === 'Bearer fresh' ? HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 15 }) : HttpResponse.json({ detail: 'x' }, { status: 401 }))),
      http.get(url(ROUTES.ROLES), ({ request }) => (request.headers.get('Authorization') === 'Bearer fresh' ? HttpResponse.json([]) : HttpResponse.json({ detail: 'x' }, { status: 401 }))),
    )
    await Promise.all([get(ROUTES.USERS), get(ROUTES.ROLES)])
    expect(session.refreshCalls).toBe(1)
  })

  it('emits "unauthorized" when the refresh fails', async () => {
    setAccessToken('expired')
    session.refreshOk = false
    server.use(http.get(url(ROUTES.USERS), () => HttpResponse.json({ detail: 'expired' }, { status: 401 })))
    const handler = vi.fn()
    authEvents.addEventListener('unauthorized', handler)
    await expect(get(ROUTES.USERS)).rejects.toMatchObject({ status: 401 })
    authEvents.removeEventListener('unauthorized', handler)
    expect(handler).toHaveBeenCalledTimes(1)
    expect(getAccessToken()).toBeNull()
  })

  it('403 raises an access-denied error without refreshing or logging out', async () => {
    setAccessToken('good')
    server.use(http.get(url(ROUTES.USERS), () => HttpResponse.json({ detail: 'Missing privilege user.manage' }, { status: 403 })))
    const unauthorized = vi.fn()
    const forbidden = vi.fn()
    authEvents.addEventListener('unauthorized', unauthorized)
    authEvents.addEventListener('forbidden', forbidden)
    const err = (await get(ROUTES.USERS).catch((e) => e)) as ApiError
    authEvents.removeEventListener('unauthorized', unauthorized)
    authEvents.removeEventListener('forbidden', forbidden)
    expect(err).toBeInstanceOf(ApiError)
    expect(err.status).toBe(403)
    expect(err.message).toBe('Missing privilege user.manage')
    expect(session.refreshCalls).toBe(0)
    expect(unauthorized).not.toHaveBeenCalled()
    expect(forbidden).toHaveBeenCalledTimes(1)
    expect(getAccessToken()).toBe('good')
  })

  it('maps 422 detail lists to field errors and 409 to a conflict error', async () => {
    setAccessToken('good')
    server.use(
      http.get(url(ROUTES.USERS), () => HttpResponse.json({ detail: [{ loc: ['body', 'email'], msg: 'invalid email' }] }, { status: 422 })),
      http.get(url(ROUTES.ROLES), () => HttpResponse.json({ detail: 'User limit reached' }, { status: 409 })),
    )
    const e422 = (await get(ROUTES.USERS).catch((e) => e)) as ApiError
    expect(e422.fieldErrors).toEqual({ email: 'invalid email' })
    const e409 = (await get(ROUTES.ROLES).catch((e) => e)) as ApiError
    expect([e409.status, e409.message]).toEqual([409, 'User limit reached'])
  })

  it('reports network failures with a generic message', async () => {
    setAccessToken('good')
    server.use(http.get(url(ROUTES.USERS), () => HttpResponse.error()))
    await expect(get(ROUTES.USERS)).rejects.toMatchObject({ status: 0, message: 'Something went wrong. Please try again.' })
  })

  it('de-duplicates identical in-flight GETs into one request', async () => {
    setAccessToken('good')
    let calls = 0
    server.use(http.get(url(ROUTES.MY_LEARNING), async () => { calls += 1; await new Promise((r) => setTimeout(r, 20)); return HttpResponse.json({ ok: true }) }))
    const [a, b] = await Promise.all([get(ROUTES.MY_LEARNING), get(ROUTES.MY_LEARNING)])
    expect(a).toEqual(b)
    expect(calls).toBe(1)
  })

  it('caches reference data for its TTL and refetches after invalidation', async () => {
    setAccessToken('good')
    let calls = 0
    server.use(http.get(url(ROUTES.ROLES), () => { calls += 1; return HttpResponse.json([]) }))
    await get(ROUTES.ROLES, { ttl: 60_000 })
    await get(ROUTES.ROLES, { ttl: 60_000 })
    expect(calls).toBe(1)
    const { invalidate } = await import('../api/client')
    invalidate(ROUTES.ROLES)
    await get(ROUTES.ROLES, { ttl: 60_000 })
    expect(calls).toBe(2)
  })

  it('creating a batch sends userIds and never a batchId', async () => {
    setAccessToken('good')
    let body: Record<string, unknown> | null = null
    server.use(http.post(url(ROUTES.BATCHES), async ({ request }) => { body = (await request.json()) as Record<string, unknown>; return HttpResponse.json({ batchId: 'generated-by-server' }, { status: 201 }) }))
    const input = { courseId: 1, name: 'Q4', startDate: '2026-11-01', endDate: '2026-11-30', userIds: [3, 4, 5], batchId: 'client-made-up' } as Parameters<typeof createBatch>[0]
    const r = await createBatch(input)
    expect(r.batchId).toBe('generated-by-server')
    expect(body).toEqual({ courseId: 1, name: 'Q4', startDate: '2026-11-01', endDate: '2026-11-30', userIds: [3, 4, 5] })
    expect(body).not.toHaveProperty('batchId')
  })
})
