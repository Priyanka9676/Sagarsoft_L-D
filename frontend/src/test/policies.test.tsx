import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { ROUTES } from '../api/paths'
import { NAV } from '../layouts/navConfig'
import type { RoleCode } from '../api/types'
import { renderApp, settle } from './renderApp'
import { LEARNER_PRIVILEGES, me, server, url } from './server'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
// the policy pages are lazy chunks: compile them once up front, so the first screen test waits on the page, not the build
// (as guards.test.tsx does for Course Content)
beforeAll(async () => {
  await Promise.all([import('../features/hr-policies/PolicyAdminPage'), import('../features/hr-policies/MyPoliciesPage')])
}, 60000)
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

// a whole-app render under load can take longer than findBy's 1 s default
const T = { timeout: 5000 }
const ACK_P = 'policy.acknowledge'
const DASH_P = 'policy.dashboard.view'
const ADMIN_P = 'policy.admin'
const APPROVE_P = 'policy.approve'
/** What the API gives each role by default while the tenant has the feature on. */
const POLICY: Record<RoleCode, string[]> = {
  admin: [ACK_P, DASH_P, ADMIN_P, APPROVE_P],
  hr: [ACK_P, DASH_P, ADMIN_P],
  manager: [ACK_P, DASH_P, APPROVE_P],
  employee: [ACK_P],
}
/** Signs the test user in as `role` and returns the privileges to render the app with. */
const signedInAs = (role: RoleCode, enabled = true) => {
  const privileges = [...LEARNER_PRIVILEGES, ...(enabled ? POLICY[role] : [])]
  server.use(http.get(url(ROUTES.AUTH_ME), () => HttpResponse.json({ ...me(), role, privileges })))
  return privileges
}

const ACK = 'Policy Acknowledgement'
const ADMIN = 'Policy Creation'
const DASHBOARD = 'Policy Dashboard'
const menu = (name: string) => screen.queryByRole('link', { name })

describe('General Policy Documents menu', () => {
  it.each<[RoleCode, boolean, boolean]>([
    ['admin', true, true],
    ['hr', true, true],
    ['manager', true, true],
    ['employee', false, false],
  ])('%s sees the screens of the role', async (role, admin, dashboard) => {
    const { restore } = await renderApp('/', signedInAs(role))
    expect(await screen.findByRole('link', { name: ACK })).toBeInTheDocument()
    expect(Boolean(menu(ADMIN))).toBe(admin)
    expect(Boolean(menu(DASHBOARD))).toBe(dashboard)
    restore()
  })

  it('shows nothing and asks the API nothing without the privileges (the tenant has it off)', async () => {
    const { calls, restore } = await renderApp('/', signedInAs('admin', false))
    expect(await screen.findByText('Quick Access')).toBeInTheDocument()
    await settle()
    for (const name of [ACK, ADMIN, DASHBOARD]) expect(menu(name)).not.toBeInTheDocument()
    expect(calls.some((c) => c.path.includes('hr-policies'))).toBe(false)
    restore()
  })

  it('refuses an employee who types the admin address', async () => {
    const { calls, restore } = await renderApp('/hr-policy-admin', signedInAs('employee'))
    expect(await screen.findByText(/do not have permission|access denied/i)).toBeInTheDocument()
    expect(calls.some((c) => c.path.includes('hr-policies'))).toBe(false)
    restore()
  })
})

describe('General Policy Documents menu groups', () => {
  it('puts each screen in its group', () => {
    const groupOf = (path: string) => NAV.find((g) => g.items.some((i) => i.path === path))?.label
    expect(groupOf('/hr-policies')).toBe('Self-Service')
    expect(groupOf('/hr-policy-admin')).toBe('Policies')
    expect(groupOf('/reports/hr-policy')).toBe('Reports')
  })
})

describe('General Policy Documents screens', () => {
  it.each<[RoleCode, boolean]>([['hr', true], ['manager', false]])('the admin list offers %s a new policy: %s', async (role, offered) => {
    const { calls, restore } = await renderApp('/hr-policy-admin', signedInAs(role))
    expect(await screen.findByText(/No policies match these filters/)).toBeInTheDocument()
    expect(Boolean(screen.queryByRole('button', { name: /New Policy/ }))).toBe(offered)
    expect(calls.filter((c) => c.path === ROUTES.HRP_ADMIN)).toHaveLength(1)
    restore()
  })

  it('the acknowledgement list reads once', async () => {
    const { calls, restore } = await renderApp('/hr-policies', signedInAs('employee'))
    expect(await screen.findByText(/No published policies apply to you yet/, {}, T)).toBeInTheDocument()
    expect(calls.filter((c) => c.path === ROUTES.HRP_MY)).toHaveLength(1)
    restore()
  })

  it('the dashboard shows its tiles and report cards', async () => {
    const { restore } = await renderApp('/reports/hr-policy', signedInAs('manager'))
    expect(await screen.findByText('Total Acknowledgements', {}, T)).toBeInTheDocument()
    expect(screen.getByText('Department-wise Compliance')).toBeInTheDocument()
    restore()
  })

  it.each(['employee-status', 'viewed', 'pending', 'departments', 'version-history'])('the %s report opens', async (report) => {
    const { restore } = await renderApp(`/reports/hr-policy/${report}`, signedInAs('hr'))
    expect(await screen.findByRole('link', { name: /Back to Policy Dashboard/ }, T)).toBeInTheDocument()
    restore()
  })
})
