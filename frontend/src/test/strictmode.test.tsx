import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { waitFor } from '@testing-library/react'
import { brandPaths } from '../api/brand'
import { ROUTES } from '../api/paths'
import { renderApp, settle } from './renderApp'
import { ALL_PRIVILEGES, server } from './server'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

type Expect = Record<string, number>
const R = ROUTES

/** page route -> endpoints it must call, each exactly once, under React StrictMode (double-mounted effects). */
const PAGES: [string, Expect][] = [
  ['/', { [R.MY_LEARNING]: 2 }], // completed (feedback pending) + assigned (not started)
  ['/admin', { [R.USERS]: 1, [R.ROLES]: 1, [R.USER_FILTER_OPTIONS]: 1, [R.AUTH_SSO_CONFIG]: 1 }], // the last: whether to offer the Microsoft sync
  // every LMS Admin tab: the two KPI summaries (read once by the page, one request each) on top of the tab's own data
  ['/lms-admin?tab=settings', { [R.SETTINGS]: 1 }], // Settings reads only the settings
  ['/admin/roles-privileges', { [R.ROLES]: 1, [R.PRIVILEGES]: 1 }],
  ['/admin/notification-settings', { [R.NOTIFICATION_TYPES]: 1 }],
  ['/admin/notification-log', { [R.NOTIFICATION_LOGS]: 1, [R.NOTIFICATION_LOGS_SUMMARY]: 1 }],
  ['/course-announcements', { [R.ANNOUNCEMENTS]: 1, [R.COURSES]: 1 }],
  ['/notifications', { [R.MY_NOTIFICATIONS]: 1 }],
  ['/reports/completion', { [R.REPORT_COMPLETION]: 1, [R.REPORT_COMPLETION_FILTERS]: 1 }],
  ['/reports/group-training', { [R.REPORT_GROUP_TRAINING]: 1 }],
  ['/reports/category-participation', { [R.REPORT_CATEGORY]: 1 }],
  ['/reports/feedback', { [R.REPORT_FEEDBACK]: 1 }],
  ['/reports/training-participation?dim=location&view=completed', { [R.REPORT_PARTICIPATION]: 1 }],
  ['/lms-admin', { [R.BATCHES]: 1, [R.COURSES]: 1, [R.BATCHES_SUMMARY]: 1 }], // Batches: its list and its summary
  ['/lms-admin?tab=approvals', { [R.BATCH_APPROVALS]: 1, [R.COURSES]: 1, [R.SETTINGS]: 1, [R.BATCHES_SUMMARY]: 1 }], // Approvals: its list, the settings (for the on/off strip) and the batch summary; nothing from Enrollments
  ['/lms-admin?tab=enrollments', { [R.ENROLLMENTS]: 1, [R.COURSES]: 1, [R.ENROLLMENTS_SUMMARY]: 1 }], // Enrollments: its list and its summary
  ['/course-content', { [R.CONTENT_COURSES]: 1, [R.AUTHORING_OPTIONS]: 1, [R.CERTIFICATE_TEMPLATES]: 1 }], // the Active courses (created ones are picked from the same list); the course form's templates
  ['/my-learning', { [R.MY_LEARNING]: 1 }],
  ['/my-learning/11', { '/lms/enrollments/11': 1, '/lms/courses/1': 1, '/lms/enrollments/11/progress': 1, '/lms/enrollments/11/modules/1/progress': 1, '/lms/content/1/launch': 1 }], // one `start` for the active module, and a SCORM module launches itself once
]

describe('each page requests only its own data, once, under StrictMode', () => {
  it.each(PAGES)('%s', async (path, expected) => {
    const { calls, restore, unmount } = await renderApp(path, ALL_PRIVILEGES)
    const count = (p: string) => calls.filter((c) => c.path === p).length
    // Room for the first load of a page's code: /course-content (rich-text editor, document viewers) takes ~3 s on its own
    // and more when the whole suite runs in parallel. Only the wait is longer; the once-only checks below are unchanged.
    await waitFor(() => { for (const p of Object.keys(expected)) expect(count(p)).toBeGreaterThan(0) }, { timeout: 10000 })
    await settle() // give any accidental duplicate request time to appear

    for (const [p, n] of Object.entries(expected)) expect(count(p), `${p} calls`).toBe(n)
    // session start-up: one refresh and one /me, no matter how often React mounts
    expect(count(R.AUTH_REFRESH), 'refresh calls').toBe(1)
    expect(count(R.AUTH_ME), 'me calls').toBe(1)
    // and nothing else was fetched
    // the brand lookup is app start-up too: BrandProvider asks once per page load, StrictMode or not
    expect(count(brandPaths.BRAND_BY_HOST), 'brand lookups').toBe(1)
    // the bell asks for its unread count once when the shell opens (then every minute, which a test never reaches)
    expect(count(R.MY_NOTIFICATIONS_UNREAD_COUNT), 'unread count').toBe(1)
    const allowed = new Set([...Object.keys(expected), R.AUTH_REFRESH, R.AUTH_ME, brandPaths.BRAND_BY_HOST, R.MY_NOTIFICATIONS_UNREAD_COUNT])
    expect(calls.filter((c) => !allowed.has(c.path)).map((c) => c.path)).toEqual([])
    // menu logic never calls the roles/privileges endpoints
    if (!path.includes('roles') && !path.startsWith('/admin')) expect(count(R.PRIVILEGES)).toBe(0)
    restore()
    unmount()
  })
})
