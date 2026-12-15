import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { fireEvent, screen, waitFor } from '@testing-library/react'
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
  super_admin: [ACK_P, DASH_P, ADMIN_P, APPROVE_P],
  l_and_d: [ACK_P],
  admin:[ACK_P, DASH_P, ADMIN_P, APPROVE_P],
  hr: [ACK_P, DASH_P, ADMIN_P],
  manager: [ACK_P, DASH_P, APPROVE_P],
  employee: [ACK_P],
}
/** Signs the test user in as `role` and returns the privileges to render the app with. */
const signedInAs = (role: RoleCode, enabled = true, extra: string[] = []) => {
  const privileges = [...LEARNER_PRIVILEGES, ...(enabled ? POLICY[role] : []), ...extra]
  server.use(http.get(url(ROUTES.AUTH_ME), () => HttpResponse.json({ ...me(), role, privileges })))
  return privileges
}

const ACK = 'General Documents'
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

  // the two reports that need no policy chosen first; the other three show it once the first published policy is picked
  it.each(['employee-status', 'version-history'])('the %s report exports Excel, for everyone it lists', async (report) => {
    const { calls, restore } = await renderApp(`/reports/hr-policy/${report}?page=2&pageSize=10`, signedInAs('hr', true, ['report.export']))
    fireEvent.click(await screen.findByRole('button', { name: /Export Excel/ }, T))
    await waitFor(() => expect(calls.some((c) => c.path === ROUTES.HRP_REPORT_EXPORT.replace('{report}', report))).toBe(true), T)
    const sent = new URLSearchParams(calls.find((c) => c.path === ROUTES.HRP_REPORT_EXPORT.replace('{report}', report))!.query)
    expect(sent.get('format')).toBe('xlsx')
    expect(sent.has('page')).toBe(false) // the whole report, not the page on screen
    expect(sent.has('pageSize')).toBe(false)
    restore()
  })

  it('has no Export Excel button without report.export', async () => {
    const { restore } = await renderApp('/reports/hr-policy/employee-status', signedInAs('manager'))
    expect(await screen.findByRole('link', { name: /Back to Policy Dashboard/ }, T)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Export Excel/ })).not.toBeInTheDocument()
    restore()
  })
})

describe('A policy with a document and a video', () => {
  const view = (fileName: string | null, videoName: string | null, videoUrl: string | null = null, videoPosition = 0, videoWatched = false) => server.use(
    http.post(url(ROUTES.HRP_VIEW.replace('{versionId}', '7')), () => HttpResponse.json({
      versionId: 7, versionNumber: '1.0', policyNumber: 'HR-1', policyName: 'Leave', isMandatory: false,
      fileName, videoName, videoUrl, videoPosition, videoWatched, viewedAt: '2026-12-14T10:00:00Z', acknowledgedAt: null,
    })),
    http.get(url(ROUTES.HRP_VIEW_FILE.replace('{versionId}', '7')), () => new HttpResponse('x', { headers: { 'Content-Type': 'application/octet-stream' } })),
  )
  const switchOption = (name: string) => screen.findByText(name, { selector: '.policy-media-option' }, T)
  /** The progress the reader saves, and a player whose clock the test moves. */
  const saved: { position: number; watched: boolean }[] = []
  const progress = () => server.use(http.post(url(ROUTES.HRP_VIDEO_PROGRESS.replace('{versionId}', '7')), async ({ request }) => {
    saved.push((await request.json()) as { position: number; watched: boolean })
    return new HttpResponse(null, { status: 204 })
  }))
  const clock = (player: HTMLVideoElement, duration = 35) => {
    const state = { at: 0 }
    Object.defineProperty(player, 'currentTime', { configurable: true, get: () => state.at, set: (v: number) => { state.at = v } })
    Object.defineProperty(player, 'duration', { configurable: true, get: () => duration })
    return state
  }

  it('plays the video first: the document and Acknowledge wait until it has ended', async () => {
    URL.createObjectURL = () => 'blob:video'
    URL.revokeObjectURL = () => undefined
    view('leave.doc', 'intro.mp4')
    const { restore } = await renderApp('/hr-policies/view/7', signedInAs('employee'))
    const player = await screen.findByLabelText('intro.mp4', {}, T)
    expect(player).toBeInstanceOf(HTMLVideoElement)
    expect(screen.queryByText(/cannot be previewed/)).toBeNull()
    expect(screen.getByRole('button', { name: /Acknowledge/ })).toBeDisabled()
    expect(screen.getByRole('checkbox')).toBeDisabled()
    expect(screen.getByText(/Watch the video to the end/)).toBeInTheDocument()
    fireEvent.ended(player) // watched to the end: the document opens and Acknowledge is on
    expect(await screen.findByText(/cannot be previewed/, {}, T)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Acknowledge/ })).toBeEnabled()
    expect(screen.getByRole('checkbox')).toBeEnabled()
    fireEvent.click(await switchOption('Video')) // and the reader may go back to it
    expect(await screen.findByLabelText('intro.mp4', {}, T)).toBeInstanceOf(HTMLVideoElement)
    restore()
  })

  it('does not let the video be skipped ahead or sped up while it still has to be watched', async () => {
    URL.createObjectURL = () => 'blob:video'
    URL.revokeObjectURL = () => undefined
    view(null, 'intro.mp4')
    const { restore } = await renderApp('/hr-policies/view/7', signedInAs('employee'))
    const player = (await screen.findByLabelText('intro.mp4', {}, T)) as HTMLVideoElement
    expect(screen.queryByRole('button', { name: /Download/ })).toBeNull() // the reader offers no download
    expect(player.getAttribute('controlslist')).toContain('nodownload')
    let at = 0
    let rate = 1
    Object.defineProperty(player, 'currentTime', { configurable: true, get: () => at, set: (v: number) => { at = v } })
    Object.defineProperty(player, 'playbackRate', { configurable: true, get: () => rate, set: (v: number) => { rate = v } })
    at = 6
    fireEvent.timeUpdate(player) // six seconds have played
    at = 30
    fireEvent.seeking(player) // dragged ahead
    expect(at).toBe(6)
    at = 2
    fireEvent.seeking(player) // going back is fine
    expect(at).toBe(2)
    rate = 2
    fireEvent.rateChange(player)
    expect(rate).toBe(1)
    fireEvent.ended(player) // watched: now it can be moved through freely
    at = 30
    fireEvent.seeking(player)
    expect(at).toBe(30)
    restore()
  })

  it('carries on where the reader stopped, and saves how far it gets', async () => {
    URL.createObjectURL = () => 'blob:video'
    URL.revokeObjectURL = () => undefined
    saved.length = 0
    view(null, 'intro.mp4', null, 12)
    progress()
    const { restore } = await renderApp('/hr-policies/view/7', signedInAs('employee'))
    const player = (await screen.findByLabelText('intro.mp4', {}, T)) as HTMLVideoElement
    const state = clock(player)
    fireEvent.loadedMetadata(player)
    expect(state.at).toBe(12) // not from the start
    state.at = 30
    fireEvent.seeking(player) // and still no jumping ahead of that
    expect(state.at).toBe(12)
    state.at = 14
    fireEvent.timeUpdate(player)
    fireEvent.pause(player)
    await waitFor(() => expect(saved.at(-1)).toEqual({ position: 14, watched: false }), T)
    state.at = 35
    fireEvent.ended(player)
    await waitFor(() => expect(saved.at(-1)).toEqual({ position: 0, watched: true }), T) // next time: from the start
    restore()
  })

  it('keeps the place when switching to the document and back, and on a second viewing', async () => {
    URL.createObjectURL = () => 'blob:video'
    URL.revokeObjectURL = () => undefined
    saved.length = 0
    view('leave.doc', 'intro.mp4', null, 0, true) // watched before, so both are open
    progress()
    const { restore } = await renderApp('/hr-policies/view/7', signedInAs('employee'))
    fireEvent.click(await screen.findByText('Video', { selector: '.policy-media-option' }, T))
    const first = (await screen.findByLabelText('intro.mp4', {}, T)) as HTMLVideoElement
    const state = clock(first)
    fireEvent.loadedMetadata(first)
    state.at = 3
    fireEvent.timeUpdate(first) // left after three seconds, without pausing
    fireEvent.click(screen.getByText('Document', { selector: '.policy-media-option' }))
    await waitFor(() => expect(saved.at(-1)).toEqual({ position: 3, watched: false }), T)
    fireEvent.click(screen.getByText('Video', { selector: '.policy-media-option' }))
    const again = (await screen.findByLabelText('intro.mp4', {}, T)) as HTMLVideoElement
    const second = clock(again)
    fireEvent.loadedMetadata(again)
    expect(second.at).toBe(3)
    restore()
  })

  it('does not ask for the video again once it has been watched', async () => {
    URL.createObjectURL = () => 'blob:video'
    URL.revokeObjectURL = () => undefined
    view(null, 'intro.mp4', null, 35, true)
    const { restore } = await renderApp('/hr-policies/view/7', signedInAs('employee'))
    await screen.findByLabelText('intro.mp4', {}, T)
    expect(screen.getByRole('button', { name: /Acknowledge/ })).toBeEnabled()
    restore()
  })

  it('offers no choice when there is only a video', async () => {
    URL.createObjectURL = () => 'blob:video'
    URL.revokeObjectURL = () => undefined
    view(null, 'intro.mp4')
    const { restore } = await renderApp('/hr-policies/view/7', signedInAs('employee'))
    expect(await screen.findByLabelText('intro.mp4', {}, T)).toBeInstanceOf(HTMLVideoElement)
    expect(document.querySelector('.policy-media-switch')).toBeNull()
    expect(screen.getByRole('button', { name: /Acknowledge/ })).toBeDisabled()
    fireEvent.ended(document.querySelector('video')!)
    expect(await screen.findByRole('button', { name: /Acknowledge/ })).toBeEnabled()
    restore()
  })

  it('a linked video holds Acknowledge back the same way (a YouTube link in its frame)', async () => {
    view(null, null, 'https://www.youtube.com/watch?v=abcdefghijk')
    const { restore } = await renderApp('/hr-policies/view/7', signedInAs('employee'))
    const frame = await screen.findByTitle('Leave', {}, T)
    expect(frame.tagName).toBe('IFRAME')
    expect(frame.getAttribute('src')).toContain('youtube-nocookie.com/embed/abcdefghijk')
    expect(screen.getByRole('button', { name: /Acknowledge/ })).toBeDisabled()
    // a player that cannot report its end (a blocker) still leaves the reader a way on
    fireEvent.click(screen.getByRole('button', { name: /I Have Finished Watching/ }))
    expect(await screen.findByRole('button', { name: /Acknowledge/ })).toBeEnabled()
    restore()
  })

  it('a linked .mp4 plays in the browser and unlocks Acknowledge when it ends', async () => {
    view(null, null, 'https://cdn.example.com/intro.mp4')
    const { restore } = await renderApp('/hr-policies/view/7', signedInAs('employee'))
    const player = await screen.findByLabelText('Leave', {}, T)
    expect(player).toBeInstanceOf(HTMLVideoElement)
    expect(screen.queryByRole('button', { name: /Download/ })).toBeNull() // a link has nothing to download
    fireEvent.ended(player)
    expect(await screen.findByRole('button', { name: /Acknowledge/ })).toBeEnabled()
    restore()
  })
})

describe('A policy of written (hybrid) content', () => {
  const view = (fileName: string | null, content: string) => server.use(
    http.post(url(ROUTES.HRP_VIEW.replace('{versionId}', '7')), () => HttpResponse.json({
      versionId: 7, versionNumber: '1.0', policyNumber: 'HR-1', policyName: 'Leave', isMandatory: false,
      fileName, videoName: null, videoUrl: null, content, viewedAt: '2026-12-14T10:00:00Z', acknowledgedAt: null,
    })),
  )

  it('shows the written content, cleaned, and needs no video first', async () => {
    view(null, '<p>Leave is <b>earned</b>.</p><script>window.hacked = 1</script>')
    const { restore } = await renderApp('/hr-policies/view/7', signedInAs('employee'))
    expect(await screen.findByText(/Leave is/, {}, T)).toBeInTheDocument()
    expect(document.querySelector('.policy-content script')).toBeNull()
    expect(screen.getByRole('button', { name: /Acknowledge/ })).toBeEnabled()
    restore()
  })

  it('opens on the content, with the document one click away on the left', async () => {
    view('leave.doc', '<p>Summary of the policy</p>')
    const { restore } = await renderApp('/hr-policies/view/7', signedInAs('employee'))
    expect(await screen.findByText('Summary of the policy', {}, T)).toBeInTheDocument()
    const options = [...document.querySelectorAll('.policy-media-option')].map((e) => e.textContent?.trim())
    expect(options).toEqual(['Document', 'Content'])
    fireEvent.click(screen.getByText('Document', { selector: '.policy-media-option' }))
    expect(await screen.findByText(/cannot be previewed/, {}, T)).toBeInTheDocument()
    restore()
  })
})

describe('The Create New Policy popup', () => {
  const chooseType = async (name: string) => {
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Content Type' }))
    const option = await waitFor(() => {
      const found = [...document.querySelectorAll('.ant-select-item-option')].find((e) => e.textContent === name)
      expect(found).toBeTruthy()
      return found as HTMLElement
    }, T)
    fireEvent.click(option)
  }
  const dropText = 'Click to upload or drag a file here'

  it('is a Content Type like Course Content: Document, Video or Hybrid, the last two with an optional document', async () => {
    const { restore } = await renderApp('/hr-policy-admin', signedInAs('hr'))
    fireEvent.click(await screen.findByRole('button', { name: /New Policy/ }, T))
    expect(await screen.findByText(dropText, {}, T)).toBeInTheDocument() // Document: the file, required
    expect(screen.queryByRole('checkbox', { name: /Also add a document/ })).toBeNull()

    await chooseType('Video')
    expect(await screen.findByText('Click to upload or drag a video here', {}, T)).toBeInTheDocument()
    expect(screen.queryByLabelText('External Video URL')).toBeNull() // a video is a file here
    expect(screen.getByText('Click to upload or drag a video here')).toBeInTheDocument()
    expect(screen.queryByText(dropText)).toBeNull() // the document waits for the checkbox
    fireEvent.click(await screen.findByRole('checkbox', { name: /Also add a document/ }))
    expect(await screen.findByText(dropText, {}, T)).toBeInTheDocument()

    await chooseType('Hybrid')
    expect(await screen.findByText('Policy Content (v1.0)', {}, T)).toBeInTheDocument() // the editor
    expect(screen.queryByLabelText('External Video URL')).toBeNull()
    expect(screen.getByRole('checkbox', { name: /Also add a document/ })).toBeChecked() // the choice carries over
    await chooseType('Document')
    await waitFor(() => expect(screen.queryByRole('checkbox', { name: /Also add a document/ })).toBeNull(), T) // a document needs no checkbox
    expect(await screen.findByText(dropText, {}, T)).toBeInTheDocument()
    restore()
  })

  it('shows the picked file inside the drop area, with a button to remove it', async () => {
    const { restore } = await renderApp('/hr-policy-admin', signedInAs('hr'))
    fireEvent.click(await screen.findByRole('button', { name: /New Policy/ }, T))
    await screen.findByText(dropText, {}, T)
    const input = document.querySelector('.policy-drop input[type=file]') as HTMLInputElement
    fireEvent.change(input, { target: { files: [new File(['%PDF'], 'leave.pdf', { type: 'application/pdf' })] } })
    const name = await screen.findByText('leave.pdf', {}, T)
    expect(name.closest('.policy-drop')).not.toBeNull() // inside the area
    expect(document.querySelector('.ant-upload-list-item')).toBeNull() // not in a list under it
    expect(screen.queryByText(dropText)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Remove File' }))
    expect(await screen.findByText(dropText, {}, T)).toBeInTheDocument()
    expect(screen.queryByText('leave.pdf')).toBeNull()
    restore()
  })
})
