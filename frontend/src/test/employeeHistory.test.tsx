import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { buildPath } from '../api/client'
import { ROUTES } from '../api/paths'
import { renderApp } from './renderApp'
import { ALL_PRIVILEGES, server } from './server'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const params = (q: string) => Object.fromEntries(new URLSearchParams(q))
const VIEW = 'report.employee_history.view'

describe('Employee Training History list', () => {
  it('sends the filters from the URL and links each employee to their record with the same period', async () => {
    const { calls, restore } = await renderApp('/reports/employee-history?state=active&q=asha&dateFrom=2026-01-01', ALL_PRIVILEGES)
    await waitFor(() => expect(calls.some((c) => c.path === ROUTES.REPORT_EMPLOYEE_HISTORY)).toBe(true), { timeout: 4000 })
    expect(params(calls.find((c) => c.path === ROUTES.REPORT_EMPLOYEE_HISTORY)!.query)).toMatchObject({ state: 'active', q: 'asha', dateFrom: '2026-01-01' })

    expect(await screen.findByText('With Training')).toBeInTheDocument()
    const link = (await screen.findAllByRole('link', { name: /View the training history of Asha Rao/ }))[0]
    expect(link.getAttribute('href')).toBe('/reports/employee-history/1?dateFrom=2026-01-01')
    restore()
  })

  it('applies a typed search on Filter, with the page reset', async () => {
    const { calls, restore } = await renderApp('/reports/employee-history?page=2', ALL_PRIVILEGES)
    const box = await screen.findByLabelText('Employee Name, Code or Email')
    await waitFor(() => expect(calls.filter((c) => c.path === ROUTES.REPORT_EMPLOYEE_HISTORY)).toHaveLength(1), { timeout: 4000 })
    await userEvent.type(box, 'E1003')
    await userEvent.click(screen.getByRole('button', { name: /Filter/ }))
    await waitFor(() => {
      const last = calls.filter((c) => c.path === ROUTES.REPORT_EMPLOYEE_HISTORY).at(-1)!
      expect(params(last.query)).toMatchObject({ q: 'E1003', page: '1' })
    }, { timeout: 4000 })
    restore()
  })

  it('exports the list with the applied filters', async () => {
    const { calls, restore } = await renderApp('/reports/employee-history?state=inactive&page=2', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: /Export Excel/ }))
    await waitFor(() => expect(calls.some((c) => c.path === ROUTES.REPORT_EMPLOYEE_HISTORY_EXPORT)).toBe(true), { timeout: 4000 })
    const q = params(calls.find((c) => c.path === ROUTES.REPORT_EMPLOYEE_HISTORY_EXPORT)!.query)
    expect(q).toMatchObject({ format: 'xlsx', state: 'inactive' })
    expect(q).not.toHaveProperty('page')
    restore()
  })

  it('is in the Reports menu for holders of its privilege, without the export unless they may export', async () => {
    const { restore } = await renderApp('/reports/employee-history', [VIEW])
    expect(await screen.findByRole('link', { name: /Employee Training History/ })).toBeInTheDocument()
    await screen.findByText('With Training')
    expect(screen.queryByRole('button', { name: /Export/ })).not.toBeInTheDocument()
    restore()
  })

  it('is not in the menu without its privilege', async () => {
    const { restore } = await renderApp('/reports/completion', ['report.completion.view'])
    await screen.findByText('Total Enrollments')
    expect(screen.queryByRole('link', { name: /Employee Training History/ })).not.toBeInTheDocument()
    restore()
  })
})

describe('one employee\'s record', () => {
  it('shows the profile, every training with its outcome, and exports the record for the period', async () => {
    const { calls, restore } = await renderApp('/reports/employee-history/1?dateFrom=2026-01-01', ALL_PRIVILEGES)
    expect(await screen.findByRole('heading', { name: /Asha Rao/ })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /Trainings \(2\)/, selected: true })).toBeInTheDocument()
    expect(screen.getByText('Pass (1 attempt)')).toBeInTheDocument()
    expect(screen.getByText('In Progress')).toBeInTheDocument()
    expect(screen.getByText('Overdue', { selector: '.erd-due-flag' })).toBeInTheDocument() // past its due date, not completed
    expect(params(calls.find((c) => c.path === buildPath(ROUTES.REPORT_EMPLOYEE_RECORD, { id: 1 }))!.query)).toMatchObject({ dateFrom: '2026-01-01' })

    await userEvent.click(screen.getByRole('button', { name: /Export Record/ }))
    const exportPath = buildPath(ROUTES.REPORT_EMPLOYEE_RECORD_EXPORT, { id: 1 })
    await waitFor(() => expect(calls.some((c) => c.path === exportPath)).toBe(true), { timeout: 4000 })
    expect(params(calls.find((c) => c.path === exportPath)!.query)).toMatchObject({ format: 'xlsx', dateFrom: '2026-01-01' })
    restore()
  })

  it('narrows the trainings with the quick filter, and lists the certificates in their own tab', async () => {
    const { calls, restore } = await renderApp('/reports/employee-history/1', [VIEW])
    await screen.findByText('Pass (1 attempt)')
    await userEvent.click(screen.getByText('Overdue (1)'))
    await waitFor(() => expect(screen.queryByText('Pass (1 attempt)')).not.toBeInTheDocument())
    expect(screen.getByText('In Progress')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('tab', { name: /Certificates \(1\)/ }))
    expect(await screen.findByRole('columnheader', { name: 'Validity' })).toBeInTheDocument()
    expect(screen.getByText('CERT-1')).toBeInTheDocument()
    // the tab and the filter work on the loaded record: the record is fetched once
    expect(calls.filter((c) => c.path === buildPath(ROUTES.REPORT_EMPLOYEE_RECORD, { id: 1 }))).toHaveLength(1)
    restore()
  })

  it('opens the score report of a training', async () => {
    const { restore } = await renderApp('/reports/employee-history/1', [VIEW])
    await userEvent.click(await screen.findByRole('button', { name: /View the score report of/ }))
    expect(await screen.findByText('Pass Score: 70%', {}, { timeout: 4000 })).toBeInTheDocument()
    restore()
  })

  it('says so when the employee does not exist', async () => {
    const { restore } = await renderApp('/reports/employee-history/9999', [VIEW])
    expect(await screen.findByText(/Employee not found/, {}, { timeout: 4000 })).toBeInTheDocument()
    // the way back to the list, beside the menu's own link
    expect(screen.getAllByRole('link', { name: /Employee Training History/ }).map((l) => l.getAttribute('href'))).toContain('/reports/employee-history')
    restore()
  })
})

describe("My Training History (an employee's own)", () => {
  const EMPLOYEE = ['dashboard.view', 'learning.view', 'learning.launch', 'certificate.view_own', 'training_history.view']

  it("is in Self-Service for an employee and loads only their own record, never the organisation's list", async () => {
    const { calls, restore } = await renderApp('/my-training-history', EMPLOYEE)
    expect(await screen.findByRole('link', { name: /My Training History/ })).toBeInTheDocument()
    expect(await screen.findByText('Pass (1 attempt)')).toBeInTheDocument()
    expect(calls.some((c) => c.path === ROUTES.MY_TRAINING_HISTORY)).toBe(true)
    expect(calls.some((c) => c.path.startsWith(ROUTES.REPORT_EMPLOYEE_HISTORY))).toBe(false)
    // nothing leads to the organisation's report
    expect(screen.queryByRole('link', { name: /Employee Training History/ })).not.toBeInTheDocument()
    restore()
  })

  it('exports their own history without the report privileges, and offers the certificate but not the answer review', async () => {
    const { calls, restore } = await renderApp('/my-training-history', EMPLOYEE)
    await screen.findByText('Pass (1 attempt)')
    expect(screen.getByRole('button', { name: /Preview the certificate of/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /View the score report of/ })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Export My History/ }))
    await waitFor(() => expect(calls.some((c) => c.path === ROUTES.MY_TRAINING_HISTORY_EXPORT)).toBe(true), { timeout: 4000 })
    restore()
  })

  it('continues an In Progress course from its row', async () => {
    const { restore } = await renderApp('/my-training-history', EMPLOYEE)
    const links = await screen.findAllByRole('link', { name: /^Continue / })
    expect(links).toHaveLength(1) // only the training that is under way
    expect(links[0].getAttribute('href')).toMatch(/^\/my-learning\/\d+\/learn\?from=in_progress$/)
    restore()
  })

  it("cannot open the organisation's report", async () => {
    const { restore } = await renderApp('/reports/employee-history', EMPLOYEE)
    await waitFor(() => expect(screen.queryByText('With Training')).not.toBeInTheDocument())
    expect(screen.queryByRole('link', { name: /Employee Training History/ })).not.toBeInTheDocument()
    restore()
  })
})
