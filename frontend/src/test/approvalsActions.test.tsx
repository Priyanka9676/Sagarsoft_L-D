import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { renderApp } from './renderApp'
import { server, url } from './server'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

type B = {
  batchId: string; name: string; courseId: number; courseName: string; startDate: string; endDate: string
  dueDate: string | null; memberCount: number; completedCount: number; status: string; rejectionReason?: string | null
}
const batch = (n: number, name: string, status = 'pending_approval', rejectionReason: string | null = null): B => ({
  batchId: `00000000-0000-4000-8000-00000000000${n}`, name, courseId: 1, courseName: 'POSH', startDate: '2099-01-10', endDate: '2099-01-20',
  dueDate: null, memberCount: 3, completedCount: 0, status, rejectionReason,
})
const PRIVS = ['batch.manage', 'batch.approve', 'learning.view']
const T = { timeout: 5000 }
const rowOf = (name: string) => screen.getByText(name).closest('tr') as HTMLElement

/** The row's icon button ("Approve batch X", "Reject batch X", "View batch X"); the Action column can appear a moment after the rows (privileges load first). */
const rowButton = (batchName: string, verb: 'Approve' | 'Reject' | 'View') =>
  waitFor(() => within(rowOf(batchName)).getByRole('button', { name: `${verb} batch ${batchName}` }), T)
const rowHas = (batchName: string, verb: 'Approve' | 'Reject' | 'View') =>
  within(rowOf(batchName)).queryByRole('button', { name: `${verb} batch ${batchName}` }) != null
/** Tick and cross are on every row; only a pending batch can still be decided. */
const canDecide = (batchName: string) =>
  (['Approve', 'Reject'] as const).every((v) => {
    const b = within(rowOf(batchName)).queryByRole('button', { name: `${v} batch ${batchName}` })
    return b != null && !(b as HTMLButtonElement).disabled
  })

/** A tenant's batches: one of each decision state. Approve / reject change the stored status, like the server does. */
function setup(initial: B[] = [batch(1, 'POSH Pune'), batch(2, 'POSH Delhi'), batch(3, 'POSH Goa', 'scheduled'), batch(4, 'POSH Agra', 'rejected', 'No budget this quarter')]) {
  const seen = { approved: [] as string[], rejected: [] as { id: string; reason: string }[], all: initial, queries: [] as string[] }
  server.use(
    http.get(url('/lms/batch-approvals'), ({ request }) => {
      const q = new URL(request.url).searchParams
      seen.queries.push(q.toString())
      const items = seen.all.filter((b) => !q.get('status') || b.status === q.get('status'))
      return HttpResponse.json({ items, total: items.length, page: 1, pageSize: 15 })
    }),
    http.get(url('/lms/batches/:id'), ({ params }) => HttpResponse.json({ ...seen.all.find((b) => b.batchId === params.id), members: [] })),
    http.post(url('/lms/batches/:id/approve'), ({ params }) => {
      seen.approved.push(String(params.id))
      seen.all = seen.all.map((b) => (b.batchId === params.id ? { ...b, status: 'scheduled' } : b))
      return new HttpResponse(null, { status: 204 })
    }),
    http.post(url('/lms/batches/:id/reject'), async ({ params, request }) => {
      const reason = ((await request.json()) as { reason: string }).reason
      seen.rejected.push({ id: String(params.id), reason })
      seen.all = seen.all.map((b) => (b.batchId === params.id ? { ...b, status: 'rejected', rejectionReason: reason } : b))
      return new HttpResponse(null, { status: 204 })
    }),
  )
  return seen
}

describe('Approvals tab: every decision, actions only on pending', () => {
  it('lists pending, approved and rejected batches, with the rejection reason on the rejected one', async () => {
    setup()
    const { restore } = await renderApp('/lms-admin?tab=approvals', PRIVS)
    await screen.findByText('POSH Pune', {}, T)
    for (const name of ['POSH Delhi', 'POSH Goa', 'POSH Agra']) expect(screen.getByText(name)).toBeInTheDocument()

    expect(within(rowOf('POSH Pune')).getByText('Pending Approval')).toBeInTheDocument()
    expect(within(rowOf('POSH Goa')).getByText('Approved')).toBeInTheDocument()
    expect(within(rowOf('POSH Agra')).getByText('Rejected')).toBeInTheDocument()
    // a rejected batch shows its reason under the status; the other batches show none
    expect(within(rowOf('POSH Agra')).getByText('No budget this quarter')).toBeInTheDocument()
    for (const name of ['POSH Pune', 'POSH Delhi', 'POSH Goa']) expect(within(rowOf(name)).queryByText(/Reason:/)).not.toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Action' })).toBeInTheDocument()

    // only the pending batches can be decided; every row has the eye
    expect(await rowButton('POSH Pune', 'Approve')).toBeInTheDocument()
    expect(await rowButton('POSH Delhi', 'Reject')).toBeInTheDocument()
    for (const name of ['POSH Pune', 'POSH Delhi', 'POSH Goa', 'POSH Agra']) expect(rowHas(name, 'View')).toBe(true)
    for (const name of ['POSH Pune', 'POSH Delhi']) expect(canDecide(name)).toBe(true)
    for (const name of ['POSH Goa', 'POSH Agra']) {
      // approved or rejected: the tick and cross are still there, but disabled
      expect(rowHas(name, 'Approve')).toBe(true)
      expect(rowHas(name, 'Reject')).toBe(true)
      expect(canDecide(name)).toBe(false)
    }

    // the rejection reason is in the batch's side panel
    await userEvent.click(await rowButton('POSH Agra', 'View'))
    const panel = await screen.findByRole('dialog', {}, T)
    expect(await within(panel).findByText('No budget this quarter', {}, T)).toBeInTheDocument()
    restore()
  }, 30000)

  it('still lists the decided batches when nothing is pending any more', async () => {
    setup([batch(3, 'POSH Goa', 'scheduled'), batch(4, 'POSH Agra', 'rejected', 'Duplicate request')])
    const { restore } = await renderApp('/lms-admin?tab=approvals', PRIVS)
    await screen.findByText('POSH Goa', {}, T)
    expect(screen.getByText('POSH Agra')).toBeInTheDocument()
    for (const b of screen.getAllByRole('button', { name: /^(Approve|Reject) batch/ })) expect(b).toBeDisabled()
    restore()
  }, 30000)

  it('says so when there are no approvals at all', async () => {
    setup([])
    const { restore } = await renderApp('/lms-admin?tab=approvals', PRIVS)
    expect(await screen.findByText('No batch approvals yet.', {}, T)).toBeInTheDocument()
    restore()
  }, 30000)

  it('narrows by the status in the URL', async () => {
    const seen = setup()
    const { restore } = await renderApp('/lms-admin?tab=approvals&status=rejected', PRIVS)
    await screen.findByText('POSH Agra', {}, T)
    expect(screen.queryByText('POSH Pune')).not.toBeInTheDocument()
    expect(seen.queries.some((q) => q.includes('status=rejected'))).toBe(true)
    restore()
  }, 30000)

  it('sends no status filter by default', async () => {
    const seen = setup()
    const { restore } = await renderApp('/lms-admin?tab=approvals', PRIVS)
    await screen.findByText('POSH Pune', {}, T)
    expect(seen.queries.length).toBeGreaterThan(0)
    expect(seen.queries.every((q) => !/status=[^&]/.test(q))).toBe(true)
    restore()
  }, 30000)
})

describe('Approvals tab: Action column', () => {
  it('the eye, tick and cross show the admin tooltips on hover, also on a decided batch', async () => {
    setup()
    const { restore } = await renderApp('/lms-admin?tab=approvals', PRIVS)
    /** the text of the tooltip bubbles showing now (one that is closing can still be in the page for a moment) */
    const shown = () => [...document.querySelectorAll('.admin-tip:not(.ant-tooltip-hidden)')].map((e) => e.textContent).join('|')
    await userEvent.hover(await rowButton('POSH Pune', 'Approve'))
    await waitFor(() => expect(shown()).toContain('Approve'), T)
    await userEvent.hover(await rowButton('POSH Pune', 'Reject'))
    await waitFor(() => expect(shown()).toContain('Reject'), T)
    await userEvent.hover(await rowButton('POSH Goa', 'View')) // an approved batch: its eye still has its tooltip
    await waitFor(() => expect(shown()).toContain('View batch'), T)
    restore()
  }, 30000)

  it('clicking a row or its eye opens the side panel, as on the Batches tab', async () => {
    setup()
    const { restore } = await renderApp('/lms-admin?tab=approvals', PRIVS)
    await userEvent.click(await screen.findByText('POSH Pune', {}, T))
    await screen.findByRole('dialog', {}, T)
    restore()
  }, 30000)

  it('approves a pending batch from its tick without opening the drawer, and it stays listed as Approved', async () => {
    const seen = setup()
    const { restore } = await renderApp('/lms-admin?tab=approvals', PRIVS)
    await screen.findByText('POSH Pune', {}, T)

    await userEvent.click(await rowButton('POSH Pune', 'Approve'))
    expect(document.querySelector('.ant-drawer')).toBeNull() // the row click did not fire: no batch drawer
    const dialog = (await screen.findByText('Approve Batch', {}, T)).closest('[role="dialog"]') as HTMLElement
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }))

    await waitFor(() => expect(seen.approved).toEqual(['00000000-0000-4000-8000-000000000001']))
    // the list reloaded: the batch is still there, now approved and without actions
    await waitFor(() => expect(within(rowOf('POSH Pune')).getByText('Approved')).toBeInTheDocument(), T)
    expect(canDecide('POSH Pune')).toBe(false) // decided: the tick and cross are disabled now
    expect(canDecide('POSH Delhi')).toBe(true)
    restore()
  }, 30000)

  it('rejecting needs a reason, sends it, and the batch shows as Rejected', async () => {
    const seen = setup()
    const { restore } = await renderApp('/lms-admin?tab=approvals', PRIVS)
    await screen.findByText('POSH Delhi', {}, T)
    await userEvent.click(await rowButton('POSH Delhi', 'Reject'))
    const dialog = (await screen.findByText('Reject Batch', {}, T)).closest('[role="dialog"]') as HTMLElement

    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject' })) // no reason yet: nothing is sent
    expect(seen.rejected).toEqual([])

    // the modal re-renders after the refused click: look the dialog up again
    const again = () => screen.getByText('Reject Batch').closest('[role="dialog"]') as HTMLElement
    await userEvent.type(within(again()).getByLabelText('Rejection Reason'), 'Out of budget')
    await userEvent.click(await within(again()).findByRole('button', { name: /Reject/ }, T))
    await waitFor(() => expect(seen.rejected).toEqual([{ id: '00000000-0000-4000-8000-000000000002', reason: 'Out of budget' }]))
    await waitFor(() => expect(within(rowOf('POSH Delhi')).getByText('Rejected')).toBeInTheDocument(), T)
    expect(canDecide('POSH Delhi')).toBe(false)
    restore()
  }, 30000)

  it('with batch.manage only: the Approvals tab and the eye, but no tick or cross', async () => {
    setup()
    const { restore } = await renderApp('/lms-admin?tab=approvals', ['batch.manage', 'learning.view'])
    await screen.findByText('POSH Pune', {}, T)
    expect(screen.getByRole('tab', { name: /Approvals/ })).toBeInTheDocument()
    expect(await rowButton('POSH Pune', 'View')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Approve Batch/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Reject Batch/ })).not.toBeInTheDocument()
    restore()
  }, 30000)

  it('with batch.approve as well the tick and cross appear on the pending batches', async () => {
    setup()
    const { restore } = await renderApp('/lms-admin?tab=approvals', PRIVS)
    await screen.findByText('POSH Pune', {}, T)
    expect(await rowButton('POSH Pune', 'Approve')).toBeEnabled()
    expect(await rowButton('POSH Pune', 'Reject')).toBeEnabled()
    restore()
  }, 30000)
})
