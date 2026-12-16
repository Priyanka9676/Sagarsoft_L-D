import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ROUTES } from '../api/paths'
import { renderApp } from './renderApp'
import { ALL_PRIVILEGES, server } from './server'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const params = (q: string) => Object.fromEntries(new URLSearchParams(q))

describe('report filters live in the URL', () => {
  it('sends the filters from the URL to the report endpoint', async () => {
    const { calls, restore } = await renderApp('/reports/completion?status=completed&q=ann&dateFrom=2026-01-01&dateTo=2026-01-31&page=2&pageSize=10', ALL_PRIVILEGES)
    await waitFor(() => expect(calls.some((c) => c.path === ROUTES.REPORT_COMPLETION)).toBe(true), { timeout: 4000 })
    const q = params(calls.find((c) => c.path === ROUTES.REPORT_COMPLETION)!.query)
    expect(q).toMatchObject({ status: 'completed', q: 'ann', dateFrom: '2026-01-01', dateTo: '2026-01-31', page: '2', pageSize: '10' })
    restore()
  })

  it('a typed search applies on Filter as one request with q and the page reset', async () => {
    const { calls, restore } = await renderApp('/reports/completion?page=3', ALL_PRIVILEGES)
    const box = await screen.findByLabelText('Employee Name')
    await waitFor(() => expect(calls.filter((c) => c.path === ROUTES.REPORT_COMPLETION)).toHaveLength(1), { timeout: 4000 })
    await userEvent.type(box, 'raj')
    expect(calls.filter((c) => c.path === ROUTES.REPORT_COMPLETION)).toHaveLength(1) // nothing is sent while typing
    await userEvent.click(screen.getByRole('button', { name: /Filter/ }))
    await waitFor(() => expect(calls.some((c) => c.path === ROUTES.REPORT_COMPLETION && params(c.query).q === 'raj')).toBe(true), { timeout: 4000 })
    const reports = calls.filter((c) => c.path === ROUTES.REPORT_COMPLETION)
    expect(reports).toHaveLength(2)
    expect(params(reports[1].query).page).toBe('1') // page reset to 1 (was 3)
    restore()
  })

  it('Reset clears typed and selected draft filters before they are applied', async () => {
    const { calls, restore } = await renderApp('/reports/completion', ALL_PRIVILEGES)
    const search = await screen.findByLabelText('Employee Name')
    const box = search as HTMLInputElement
    await waitFor(() => expect(calls.filter((c) => c.path === ROUTES.REPORT_COMPLETION)).toHaveLength(1), { timeout: 4000 })
    await userEvent.type(search, 'raj')
    await userEvent.click(screen.getByRole('combobox', { name: 'Status' }))
    await waitFor(() => expect(document.querySelector('.ant-select-dropdown .ant-select-item-option[title="Enrolled"]')).not.toBeNull(), { timeout: 4000 })
    await userEvent.click(document.querySelector('.ant-select-dropdown .ant-select-item-option[title="Enrolled"]') as HTMLElement)
    expect(box.value).toBe('raj')
    expect(screen.getByText('Enrolled', { selector: '.ant-select-content' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }))
    expect(box.value).toBe('')
    expect(screen.getByText('All Statuses', { selector: '.ant-select-content' })).toBeInTheDocument()
    expect(calls.filter((c) => c.path === ROUTES.REPORT_COMPLETION)).toHaveLength(1)
    restore()
  })

  it('Reset also clears an applied filter', async () => {
    const { calls, restore } = await renderApp('/reports/completion?status=completed&q=ann', ALL_PRIVILEGES)
    const box = (await screen.findByLabelText('Employee Name')) as HTMLInputElement
    expect(box.value).toBe('ann')
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }))
    await waitFor(() => expect(box.value).toBe(''), { timeout: 4000 })
    await waitFor(() => {
      const reports = calls.filter((c) => c.path === ROUTES.REPORT_COMPLETION)
      expect(params(reports[reports.length - 1].query).q).toBeUndefined()
    }, { timeout: 4000 })
    restore()
  })
  it('export uses the same filters as the screen (without page/pageSize)', async () => {
    const { calls, restore } = await renderApp('/reports/completion?status=in_progress&q=ann&page=2', ALL_PRIVILEGES)
    const button = await screen.findByRole('button', { name: /Export Excel/ })
    await userEvent.click(button)
    await waitFor(() => expect(calls.some((c) => c.path === ROUTES.REPORT_COMPLETION_EXPORT)).toBe(true), { timeout: 4000 })
    const q = params(calls.find((c) => c.path === ROUTES.REPORT_COMPLETION_EXPORT)!.query)
    expect(q).toMatchObject({ format: 'xlsx', status: 'in_progress', q: 'ann' })
    expect(q).not.toHaveProperty('page')
    expect(q).not.toHaveProperty('pageSize')
    restore()
  })

  it('hides export buttons without report.export', async () => {
    const { restore } = await renderApp('/reports/group-training', ['report.group_training.view'])
    await screen.findByText('Location-Wise Training', { selector: 'h6' })
    expect(screen.queryByRole('button', { name: /Export/ })).not.toBeInTheDocument()
    restore()
  })
})

describe('report pages look like the source LMS', () => {
  it('completion report filters take several values, except status', async () => {
    const { calls, restore } = await renderApp('/reports/completion', ALL_PRIVILEGES)
    const asked = (key: string) => calls.filter((c) => c.path === ROUTES.REPORT_COMPLETION).map((c) => new URLSearchParams(c.query).get(key))
    await screen.findByRole('button', { name: 'Org' })
    expect(screen.getByRole('combobox', { name: 'Status' }).closest('.ant-select')).not.toHaveClass('ant-select-multiple')

    // tick two: the box names the first and counts the rest
    await userEvent.click(screen.getByRole('button', { name: 'Org' }))
    await userEvent.click(await screen.findByRole('checkbox', { name: 'Tech' }, { timeout: 8000 }))
    await userEvent.click(screen.getByRole('checkbox', { name: 'Support' }))
    expect(screen.getByRole('button', { name: 'Org' })).toHaveTextContent('Tech+1')
    await userEvent.keyboard('{Escape}')
    await userEvent.click(screen.getByRole('button', { name: /Filter/ }))
    await waitFor(() => expect(asked('org')).toContain('Tech,Support'), { timeout: 8000 })

    // search, Select All and Clear inside the panel; the cross on the box clears too
    await userEvent.click(screen.getByRole('button', { name: 'Department' }))
    await userEvent.type(await screen.findByRole('textbox', { name: 'Search Department' }, { timeout: 8000 }), 'human')
    await userEvent.click(screen.getByRole('button', { name: 'Select All' }))
    expect(screen.getByRole('button', { name: 'Department' })).toHaveTextContent('Human Resources')
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(screen.getByRole('button', { name: 'Department' })).toHaveTextContent('All Departments')
    await userEvent.keyboard('{Escape}')
    await userEvent.click(screen.getByRole('button', { name: 'Clear Org' }))
    expect(screen.getByRole('button', { name: 'Org' })).toHaveTextContent('All Orgs')
    restore()
  }, 40000)

  it('completion report shows the stat tiles, the status label and the score report', async () => {
    const { restore } = await renderApp('/reports/completion', ALL_PRIVILEGES)
    expect(await screen.findByText('Total Enrollments')).toBeInTheDocument()
    expect(screen.getByText('Certificates Issued')).toBeInTheDocument()
    expect(screen.getByText('Overdue')).toBeInTheDocument()
    expect((await screen.findAllByText('Pass (1 attempt)')).length).toBeGreaterThan(0) // the attempt count stays; "1/3" had the limit in it
    await userEvent.click(document.querySelector('.tenant-table tbody tr.ant-table-row') as HTMLElement) // View Score is in the row's details
    await userEvent.click((await screen.findAllByRole('button', { name: /View Score/ }))[0])
    expect(await screen.findByText('Pass Score: 70%', {}, { timeout: 4000 })).toBeInTheDocument()
    expect(screen.getAllByText("Learner's answer").length).toBeGreaterThan(0)
    restore()
  })

  it('group-wise report lists the locations, a TOTAL row and the completed / pending drill-down', async () => {
    const { restore } = await renderApp('/reports/group-training', ALL_PRIVILEGES)
    expect(await screen.findByText('TOTAL')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Pending Participants' })).toBeInTheDocument()
    const href = screen.getByRole('link', { name: 'View pending in Pune' }).getAttribute('href') ?? ''
    expect(href).toContain('/reports/training-participation')
    expect(params(href.split('?')[1])).toMatchObject({ dim: 'location', key: 'Pune', view: 'pending' })
    restore()
  })

  it('category report has a TOTAL row and filters its rows from the search box', async () => {
    const { restore } = await renderApp('/reports/category-participation', ALL_PRIVILEGES)
    expect(await screen.findByText('TOTAL')).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'Compliance' })).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Search categories...'), 'safe')
    expect(screen.queryByRole('cell', { name: 'Compliance' })).not.toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'Safety' })).toBeInTheDocument()
    restore()
  })

  it('participation drill-down sends the reminder for its scope', async () => {
    const { calls, restore } = await renderApp('/reports/training-participation?dim=location&key=Pune&view=pending', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: /Send Reminders \(7\)/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Send Reminders' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === ROUTES.REPORT_REMINDERS)).toBe(true), { timeout: 4000 })
    const list = calls.find((c) => c.path === ROUTES.REPORT_PARTICIPATION)!
    expect(params(list.query)).toMatchObject({ dim: 'location', key: 'Pune', view: 'pending' })
    restore()
  })

  it('switches between pending and completed participation rows', async () => {
    const { calls, restore } = await renderApp('/reports/training-participation?dim=location&key=Pune&view=pending', ALL_PRIVILEGES)
    expect(await screen.findByRole('radio', { name: 'Pending', checked: true })).toBeInTheDocument()
    expect(await screen.findByRole('columnheader', { name: 'Days Pending' })).toBeInTheDocument() // the table shows once its rows load
    expect(screen.getByRole('columnheader', { name: 'Status' })).toBeInTheDocument()
    const pendingHeaders = screen.getAllByRole('columnheader').map((header) => header.textContent?.trim())

    await userEvent.click(screen.getByRole('radio', { name: 'Completed' }).closest('label')!)

    await waitFor(() => expect(calls.some((c) => c.path === ROUTES.REPORT_PARTICIPATION && params(c.query).view === 'completed')).toBe(true))
    await waitFor(() => expect(screen.getByText('Completed', { selector: '.ant-segmented-item-selected .ant-segmented-item-label' })).toBeInTheDocument())
    expect(screen.getByRole('columnheader', { name: 'Completed On' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Days Pending' })).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: 'Status' })).toBeInTheDocument()
    expect(screen.getAllByRole('columnheader').map((header) => header.textContent?.trim())).toEqual(pendingHeaders)
    await waitFor(() => expect(calls.some((c) => c.path === ROUTES.REPORT_PARTICIPATION && params(c.query).view === 'completed')).toBe(true))
    restore()
  })
})

describe('training feedback is read per course', () => {
  it('shows the first course and loads another one from the course list', async () => {
    const { calls, restore } = await renderApp('/reports/feedback', ALL_PRIVILEGES)
    expect(await screen.findByText(/Statement Ratings — Workplace Safety/)).toBeInTheDocument()
    expect(screen.getByText('Overall Rating /5')).toBeInTheDocument()
    expect(screen.getByText('Trainer Score /5')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Data Privacy/ }))
    await waitFor(() => expect(calls.some((c) => c.path === ROUTES.REPORT_FEEDBACK && params(c.query).courseId === '2')).toBe(true), { timeout: 4000 })
    expect(await screen.findByText(/Statement Ratings — Data Privacy/, {}, { timeout: 4000 })).toBeInTheDocument()
    restore()
  })

  it('exports the course on screen', async () => {
    const { calls, restore } = await renderApp('/reports/feedback?courseId=2', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: /Export Excel/ }))
    await waitFor(() => expect(calls.some((c) => c.path === ROUTES.REPORT_FEEDBACK_EXPORT)).toBe(true), { timeout: 4000 })
    expect(params(calls.find((c) => c.path === ROUTES.REPORT_FEEDBACK_EXPORT)!.query)).toMatchObject({ format: 'xlsx', courseId: '2' })
    restore()
  })
})
