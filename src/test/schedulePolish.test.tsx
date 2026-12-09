import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from './renderApp'
import { ALL_PRIVILEGES, LEARNER_PRIVILEGES, server } from './server'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const rows = () => [...document.querySelectorAll('.tenant-table tbody tr.ant-table-row')] as HTMLElement[]
const loaded = () => waitFor(() => expect(rows().length).toBeGreaterThan(0), { timeout: 8000 })
const drawer = () => document.querySelector('.ant-drawer-open')

describe('Course Schedule, laid out like the Learning Progress Report', () => {
  it('Batches has the report footer and the same filters, and a row opens the batch', async () => {
    const { restore } = await renderApp('/course-admin', ALL_PRIVILEGES)
    await loaded()
    expect(screen.getByRole('combobox', { name: 'Rows per Page' })).toBeInTheDocument()
    expect(screen.getByText(/^Showing \d+–\d+ of \d+ items?$/)).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Filter by Course' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Filter by Status' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Create Schedule/ })).toBeInTheDocument()
    await userEvent.click(rows()[0])
    await waitFor(() => expect(drawer()).not.toBeNull(), { timeout: 8000 })
    restore()
  }, 40000)

  it('on Approvals, Approve opens its own popup and not the batch as well', async () => {
    const { restore } = await renderApp('/course-admin?tab=approvals', ALL_PRIVILEGES)
    await loaded()
    const pending = rows().find((r) => within(r).queryByText('Pending Approval')) as HTMLElement
    await userEvent.click(within(pending).getByRole('button', { name: /^Approve batch/ }))
    await waitFor(() => expect(document.querySelector('.ant-modal')).not.toBeNull(), { timeout: 8000 })
    expect(drawer()).toBeNull()
    restore()
  }, 40000)

  it('Enrollments has no Grant Attempt buttons or note', async () => {
    const { restore } = await renderApp('/course-admin?tab=enrollments', ALL_PRIVILEGES)
    await loaded()
    expect(screen.queryByRole('button', { name: 'Grant Attempt' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Grant Attempt unlocks when all/)).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Quiz Attempts' })).not.toBeInTheDocument()
    restore()
  }, 40000)
})

describe('Training Feedback form', () => {
  it('marks an answered row, keeps every rating choice, and still asks for what is missing', async () => {
    const { restore } = await renderApp('/my-learning/13/feedback', LEARNER_PRIVILEGES)
    const first = await screen.findByRole('radio', { name: 'The training met my expectations: Agree' }, { timeout: 8000 })
    await userEvent.click(first)
    expect(first).toBeChecked()
    expect(first.closest('tr')).toHaveClass('feedback-row-done')
    await userEvent.click(screen.getByRole('button', { name: /Submit Feedback/ }))
    expect(await screen.findByText(/Please answer every statement/)).toBeInTheDocument()
    restore()
  }, 40000)
})

describe('Dashboard', () => {
  it('keeps the card wording and links, and shows a cover on a pending course', async () => {
    const { restore } = await renderApp('/', ALL_PRIVILEGES)
    expect(await screen.findByText('My Learning', { selector: '.qa-title' }, { timeout: 8000 })).toBeInTheDocument()
    expect(screen.getByText('Courses, Quizzes & Certificates')).toBeInTheDocument()
    await screen.findAllByRole('link', { name: /Start Course|Submit Feedback/ }, { timeout: 8000 })
    expect(document.querySelector('.pending-row img.course-row-cover')).not.toBeNull()
    restore()
  }, 40000)
})
