import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { renderApp } from './renderApp'
import { LEARNER_PRIVILEGES, server, url } from './server'

vi.setConfig({ testTimeout: 30000 })
configure({ asyncUtilTimeout: 8000 })
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
beforeAll(async () => {
  await import('../features/self-service/CourseCatalogPage')
  await import('../features/enrollment-requests')
}, 60000)
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const card = (name: string) => within(screen.getAllByTestId('catalog-card').find((c) => c.querySelector('h3')?.textContent === name)!)

const request = (over: Record<string, unknown>) => ({
  id: 1, userId: 11, employeeName: 'Ann Rao', employeeCode: 'E1', designation: 'Engineer', band: 'Doer', grade: 'G1',
  matchesCourse: null, courseId: 7, courseCode: 'C7', courseName: 'Fire Safety', status: 'waiting_manager', note: 'For my project',
  managerName: 'Mia', requestedAt: '2026-12-16T05:00:00Z', canApprove: true, canReject: true, ...over,
})
const requestsPage = (items: ReturnType<typeof request>[]) =>
  http.get(url('/lms/enrollment-requests'), () => HttpResponse.json({
    items, total: items.length, page: 1, pageSize: 15,
    counts: { waiting_manager: 1, waiting_batch: 0, scheduled: 0, rejected: 0, cancelled: 0 },
  }))

describe('Request to Enroll', () => {
  it('lets an employee ask for a course from the catalog, with a note', async () => {
    let body: unknown
    server.use(http.post(url('/lms/enrollment-requests'), async ({ request: r }) => {
      body = await r.json()
      return HttpResponse.json({ id: 1, status: 'waiting_manager' }, { status: 201 })
    }))
    const { restore } = await renderApp('/course-catalog', [...LEARNER_PRIVILEGES, 'enrollment.request'])
    await screen.findAllByTestId('catalog-card')
    // an enrolled course and a closed one have no button
    expect(card('Workplace Safety').queryByRole('button', { name: /Request to enroll/ })).not.toBeInTheDocument()
    expect(card('Information Security').queryByRole('button', { name: /Request to enroll/ })).not.toBeInTheDocument()

    await userEvent.click(card('POSH Awareness').getByRole('button', { name: 'Request to enroll in POSH Awareness' }))
    const dialog = within(await screen.findByRole('dialog'))
    await userEvent.type(dialog.getByRole('textbox', { name: 'Why do you want this course?' }), 'For my project')
    await userEvent.click(dialog.getByRole('button', { name: 'Send Request' }))
    await waitFor(() => expect(body).toMatchObject({ note: 'For my project' }))
    restore()
  })

  it('shows a manager the team requests and approves one', async () => {
    let approved = false
    server.use(
      requestsPage([request({})]),
      http.post(url('/lms/enrollment-requests/1/approve'), () => { approved = true; return new HttpResponse(null, { status: 204 }) }),
    )
    const { restore } = await renderApp('/course-requests', ['dashboard.view', 'enrollment.request.approve'])
    expect(await screen.findByText('Ann Rao')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Create Batch/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Approve Ann Rao for Fire Safety' }))
    await waitFor(() => expect(approved).toBe(true))
    restore()
  })

  it('lets a scheduler tick approved requests and start a batch for them', async () => {
    server.use(requestsPage([request({ status: 'waiting_batch', canApprove: false })]))
    const { restore } = await renderApp('/course-requests', ['dashboard.view', 'batch.manage'])
    await screen.findByText('Ann Rao')
    const create = screen.getByRole('button', { name: 'Create Batch' })
    expect(create).toBeDisabled()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Select Ann Rao for Fire Safety' }))
    await userEvent.click(screen.getByRole('button', { name: 'Create Batch (1)' }))
    expect(await screen.findByRole('textbox', { name: 'Batch Name' })).toBeInTheDocument()
    restore()
  })

  it('keeps a scheduler\'s batch numbers off the catalog cards and shows them in the course details', async () => {
    const course = (id: number, name: string, over: Record<string, unknown>) => ({
      id, code: `C${id}`, name, category: 'Technical', enrollmentOpen: true, learnerCount: 0, ratingCount: 0,
      batchCount: 0, completedCount: 0, waitingRequestCount: 0, ...over,
    })
    server.use(http.get(url('/lms/courses/search'), () => HttpResponse.json({
      items: [course(1, 'Fire Safety', { batchCount: 1, learnerCount: 4, completedCount: 2, waitingRequestCount: 3 }), course(2, 'First Aid', {})],
      total: 2, page: 1, pageSize: 20,
    })))
    const { restore } = await renderApp('/course-catalog', [...LEARNER_PRIVILEGES, 'batch.manage'])
    await screen.findAllByTestId('catalog-card')
    expect(screen.queryByRole('link', { name: '1 batch' })).not.toBeInTheDocument()
    expect(screen.queryByText(/completed|waiting|No batch yet/)).not.toBeInTheDocument()
    await userEvent.click(card('Fire Safety').getByRole('button', { name: 'Fire Safety' }))
    const panel = within(await screen.findByRole('dialog'))
    expect(panel.getByRole('link', { name: '1 batch' })).toHaveAttribute('href', '/course-admin?courseId=1')
    expect(panel.getByText('50% completed')).toBeInTheDocument()
    expect(panel.getByRole('link', { name: '3 waiting' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Create [Bb]atch/ })).not.toBeInTheDocument()
    restore()
  })
})
