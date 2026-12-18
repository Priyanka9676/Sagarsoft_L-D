import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { renderApp } from './renderApp'
import { ALL_PRIVILEGES, server, url } from './server'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const T = { timeout: 5000 }
const batch = (n: number, status: string) => ({
  batchId: `00000000-0000-4000-8000-00000000000${n}`, name: `B${n}`, courseId: 1, courseName: 'POSH', startDate: '2099-01-10', endDate: '2099-01-17',
  dueDate: null, memberCount: 4, completedCount: 1, status, rejectionReason: null,
})
/** A row of the Approvals list: the batch plus who asked for it and who decided it. */
const approval = (n: number, status: string) => ({
  ...batch(n, status), requestedAt: '2099-01-02T09:30:00Z', requestedBy: 'Asha Rao',
  approvedAt: status === 'pending_approval' ? null : '2099-01-03T11:00:00Z', approvedBy: status === 'pending_approval' ? null : 'Vikram Shah',
})

// distinctive numbers, so a number on screen can only have come from its own field
const BATCH_SUMMARY = {
  totalBatches: 7, totalScheduled: 5, totalLearners: 23, completionRate: 41.5,
  totalApprovals: 6, totalPending: 2, totalApproved: 3, totalRejected: 1,
}
const ENROLLMENT_SUMMARY = { totalEnrollments: 31, totalEnrolled: 9, totalInProgress: 12, totalCompleted: 10 }

function serve(approvalRequired = true) {
  server.use(
    http.get(url('/lms/batches'), () => HttpResponse.json({ items: [batch(1, 'pending_approval'), batch(2, 'scheduled')], total: 2, page: 1, pageSize: 15 })),
    http.get(url('/lms/batch-approvals'), () => HttpResponse.json({ items: [approval(1, 'pending_approval'), approval(2, 'scheduled')], total: 2, page: 1, pageSize: 15 })),
    http.get(url('/lms/batches/summary'), () => HttpResponse.json(BATCH_SUMMARY)),
    http.get(url('/lms/enrollments'), () => HttpResponse.json({ items: [], total: 0, page: 1, pageSize: 15 })),
    http.get(url('/lms/enrollments/summary'), () => HttpResponse.json(ENROLLMENT_SUMMARY)),
    http.get(url('/lms/settings'), () => HttpResponse.json({ batchApprovalRequired: approvalRequired, certValidMonths: 12 })),
  )
}

describe('LMS Admin: the KPIs come from the two summaries and each tab calls only its own list', () => {
  it('fills the tab badges and the stat cards from the summaries', async () => {
    serve()
    const { restore, calls } = await renderApp('/lms-admin', ALL_PRIVILEGES)
    // the tabs carry no count badge: the name is just the name
    expect(await screen.findByRole('tab', { name: 'Batches' }, T)).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Enrollments' })).toBeInTheDocument()
    // the card label is a <p>; "Scheduled" is also the status pill of a table row
    const card = async (label: string) => (await screen.findByText(label, { selector: 'p' }, T)).parentElement as HTMLElement
    expect(within(await card('Total Batches')).getByText('7')).toBeInTheDocument()
    expect(within(await card('Scheduled')).getByText('5')).toBeInTheDocument()
    expect(within(await card('Learners Enrolled')).getByText('23')).toBeInTheDocument()
    expect(within(await card('Completion Rate')).getByText('41.5%')).toBeInTheDocument()
    await screen.findByText('B1', {}, T)
    // the Batches tab's own list and its own summary: nothing from Enrollments, nothing from Settings
    expect(calls.filter((c) => c.path.startsWith('/lms/enrollments') || c.path === '/lms/settings')).toEqual([])
    expect(calls.filter((c) => c.path === '/lms/batches')).toHaveLength(1)
    expect(calls.filter((c) => c.path === '/lms/batches/summary')).toHaveLength(1)
    restore()
  }, 30000)

  it('the Enrollments tab asks for the enrollment summary and the batch tabs do not', async () => {
    serve()
    const { restore, calls } = await renderApp('/lms-admin?tab=enrollments', ALL_PRIVILEGES)
    const total = (await screen.findByText('Enrollments', { selector: 'p' }, T)).parentElement as HTMLElement
    expect(await within(total).findByText('31', {}, T)).toBeInTheDocument() // its own stat card, from the enrollment summary
    expect(calls.filter((c) => c.path === '/lms/enrollments/summary')).toHaveLength(1)
    expect(calls.filter((c) => c.path.startsWith('/lms/batches'))).toEqual([]) // no batch list, no batch summary
    restore()
  }, 30000)

  it('the Approvals tab does not read the enrollment summary or the enrollments', async () => {
    serve()
    const { restore, calls } = await renderApp('/lms-admin?tab=approvals', ALL_PRIVILEGES)
    await screen.findByText('B1', {}, T)
    expect(calls.filter((c) => c.path.startsWith('/lms/enrollments'))).toEqual([])
    restore()
  }, 30000)

  it('does not read the enrollment summary without enrollment.manage', async () => {
    serve()
    const { restore, calls } = await renderApp('/lms-admin', ['batch.manage', 'learning.view'])
    await screen.findByText('B1', {}, T)
    expect(calls.filter((c) => c.path === '/lms/enrollments/summary')).toEqual([])
    restore()
  }, 30000)

  it('the stat cards carry no extra hints next to the numbers', async () => {
    serve()
    const { restore } = await renderApp('/lms-admin?tab=enrollments', ALL_PRIVILEGES)
    await screen.findByText('Enrollments', { selector: 'p' }, T)
    expect(screen.queryByText(/learners$/)).not.toBeInTheDocument()
    expect(screen.queryByText(/not started yet/)).not.toBeInTheDocument()
    expect(screen.queryByText(/\d+%$/)).not.toBeInTheDocument()
    restore()
  }, 30000)

  it('fills the Approvals filter pills from the approval counts', async () => {
    serve()
    const { restore } = await renderApp('/lms-admin?tab=approvals', ALL_PRIVILEGES)
    const pills = await screen.findByRole('radiogroup', { name: 'Filter by Approval Status' }, T)
    await waitFor(() => expect(pills).toHaveTextContent(/All\s*6/), T)
    expect(pills).toHaveTextContent(/Pending\s*2/)
    expect(pills).toHaveTextContent(/Approved\s*3/)
    expect(pills).toHaveTextContent(/Rejected\s*1/)
    await screen.findByText('B1', {}, T)
    restore()
  }, 30000)

  it('the Approvals tab has its own list and the Batches tab its own', async () => {
    serve()
    const approvals = await renderApp('/lms-admin?tab=approvals', ALL_PRIVILEGES)
    await screen.findByText('B1', {}, T)
    expect(approvals.calls.filter((c) => c.path === '/lms/batch-approvals')).toHaveLength(1)
    expect(approvals.calls.filter((c) => c.path === '/lms/batches')).toEqual([])
    approvals.restore()
    approvals.unmount()

    const batches = await renderApp('/lms-admin', ALL_PRIVILEGES)
    await screen.findByText('B1', {}, T)
    expect(batches.calls.filter((c) => c.path === '/lms/batches')).toHaveLength(1)
    expect(batches.calls.filter((c) => c.path === '/lms/batch-approvals')).toEqual([])
    batches.restore()
  }, 30000)

  it('the Approvals list shows who requested a batch and who decided it, and when', async () => {
    serve()
    const { restore } = await renderApp('/lms-admin?tab=approvals', ALL_PRIVILEGES)
    await screen.findByText('B1', {}, T)
    const pending = screen.getByText('B1').closest('tr') as HTMLElement
    const decided = screen.getByText('B2').closest('tr') as HTMLElement
    for (const h of ['Requested', 'Decision']) expect(screen.getByRole('columnheader', { name: h })).toBeInTheDocument()
    // requested: the date and the person; the decision is a dash while the batch is pending
    expect(within(pending).getByText('2 Jan 2099')).toBeInTheDocument()
    expect(within(pending).getByText('Asha Rao')).toBeInTheDocument()
    expect(within(pending).queryByText('Vikram Shah')).not.toBeInTheDocument()
    expect(within(pending).getByText('—')).toBeInTheDocument()
    expect(within(decided).getByText('3 Jan 2099')).toBeInTheDocument()
    expect(within(decided).getByText('Vikram Shah')).toBeInTheDocument()
    restore()
  }, 30000)
})

describe('LMS Admin: Enrollments status filter', () => {
  it('has All, Not started, In progress and Completed with their counts, and Not started asks for the not-started enrollments', async () => {
    serve()
    const { restore, calls } = await renderApp('/lms-admin?tab=enrollments', ALL_PRIVILEGES)
    const pills = await screen.findByRole('radiogroup', { name: 'Filter by Status' }, T)
    await waitFor(() => expect(pills).toHaveTextContent(/All\s*31/), T)
    expect(pills).toHaveTextContent(/Not Started\s*9/)
    expect(pills).toHaveTextContent(/In Progress\s*12/)
    expect(pills).toHaveTextContent(/Completed\s*10/)
    await userEvent.click(within(pills).getByText('Not Started'))
    await waitFor(() => expect(calls.some((c) => c.path === '/lms/enrollments' && c.query.includes('status=enrolled'))).toBe(true), T)
    restore()
  }, 30000)
})

describe('LMS Admin: the Approvals strip reads the settings', () => {
  it('says approval is on', async () => {
    serve(true)
    const { restore, calls } = await renderApp('/lms-admin?tab=approvals', ALL_PRIVILEGES)
    expect(await screen.findByText('Batch approval is on', {}, T)).toBeInTheDocument()
    await screen.findByText('B1', {}, T)
    expect(calls.filter((c) => c.path === '/lms/settings')).toHaveLength(1)
    restore()
  }, 30000)

  it('says approval is off, and Open Settings shows the Settings tab without reading the settings again', async () => {
    serve(false)
    const { restore, calls } = await renderApp('/lms-admin?tab=approvals', ALL_PRIVILEGES)
    expect(await screen.findByText('Batch approval is off', {}, T)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Open Settings/ }))
    expect(await screen.findByText('Approval Settings', {}, T)).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Automatic enrollment' })).toBeChecked()
    expect(calls.filter((c) => c.path === '/lms/settings')).toHaveLength(1) // the Settings tab used the cached read
    restore()
  }, 30000)

  it('without settings.manage the settings are not read: neutral wording, no button', async () => {
    serve()
    const { restore, calls } = await renderApp('/lms-admin?tab=approvals', ['batch.manage', 'batch.approve', 'learning.view'])
    expect(await screen.findByText('Batch approval is set in Settings', {}, T)).toBeInTheDocument()
    await screen.findByText('B1', {}, T)
    expect(calls.filter((c) => c.path === '/lms/settings')).toEqual([])
    expect(screen.queryByRole('button', { name: /Open Settings/ })).not.toBeInTheDocument()
    restore()
  }, 30000)
})

describe('LMS Admin: Settings', () => {
  it('saves only after a change and Cancel puts the saved value back', async () => {
    serve(false)
    const saves: unknown[] = []
    server.use(http.put(url('/lms/settings'), async ({ request }) => { const b = await request.json(); saves.push(b); return HttpResponse.json(b) }))
    const { restore } = await renderApp('/lms-admin?tab=settings', ALL_PRIVILEGES)
    const approval = await screen.findByRole('radio', { name: 'Admin approval' }, T)
    expect(screen.getByRole('button', { name: 'Save Settings' })).toBeDisabled()
    expect(screen.getByText('All changes saved')).toBeInTheDocument()

    expect(screen.getByText(/skipped while off/)).toBeInTheDocument() // approval is off: the flow skips the approval step
    await userEvent.click(approval)
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    expect(screen.queryByText(/skipped while off/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('radio', { name: 'Automatic enrollment' })).toBeChecked()

    await userEvent.click(approval)
    await userEvent.click(screen.getByRole('button', { name: 'Save Settings' }))
    await screen.findByText('Settings saved.', {}, T)
    expect(saves).toEqual([{ batchApprovalRequired: true, certValidMonths: 12 }])
    restore()
  }, 30000)
})
