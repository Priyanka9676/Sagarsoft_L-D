import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ROUTES } from '../api/paths'
import { renderApp } from './renderApp'
import { ALL_PRIVILEGES, server } from './server'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const params = (q: string) => Object.fromEntries(new URLSearchParams(q))
const rows = () => [...document.querySelectorAll('.tenant-table tbody tr.ant-table-row')]

describe('the Learning Progress table', () => {
  it('rows per page and the page buttons change the rows on screen', async () => {
    const { calls, restore } = await renderApp('/reports/completion', ALL_PRIVILEGES)
    await waitFor(() => expect(rows()).toHaveLength(15), { timeout: 8000 })
    expect(screen.getByText(/^Showing 1–15 of \d+ items$/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('combobox', { name: 'Rows per Page' }))
    await waitFor(() => expect(document.querySelector('.ant-select-dropdown .ant-select-item-option[title="5"]')).not.toBeNull(), { timeout: 4000 })
    await userEvent.click(document.querySelector('.ant-select-dropdown .ant-select-item-option[title="5"]') as HTMLElement)
    await waitFor(() => expect(rows()).toHaveLength(5), { timeout: 8000 })
    const reports = () => calls.filter((c) => c.path === ROUTES.REPORT_COMPLETION)
    expect(params(reports()[reports().length - 1].query)).toMatchObject({ pageSize: '5' })
    expect(screen.getByText(/^Showing 1–5 of \d+ items$/)).toBeInTheDocument()
    const firstPage = rows()[0].textContent

    await userEvent.click(screen.getByRole('button', { name: 'Next Page' }))
    await waitFor(() => expect(params(reports()[reports().length - 1].query)).toMatchObject({ pageSize: '5', page: '2' }), { timeout: 8000 })
    await waitFor(() => expect(rows()[0].textContent).not.toBe(firstPage), { timeout: 8000 })
    expect(within(document.querySelector('.pager-controls') as HTMLElement).getByText('2')).toBeInTheDocument()
    restore()
  }, 40000)

  it('has no number or action column, and a row click shows only what the table does not, inside its card', async () => {
    const { restore } = await renderApp('/reports/completion', ALL_PRIVILEGES)
    await waitFor(() => expect(rows().length).toBeGreaterThan(0), { timeout: 8000 })
    expect(screen.queryByRole('columnheader', { name: '#' })).not.toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Actions' })).not.toBeInTheDocument()
    for (const filtered of ['Org', 'Band', 'Grade', 'Department', 'Course', 'Batch', 'Status']) { // every dropdown's value has a column
      expect(screen.getAllByRole('columnheader', { name: filtered }).length).toBeGreaterThan(0)
    }
    expect(rows()[0].querySelector('.report-row-arrow')).not.toBeNull() // every row shows that it opens
    expect(screen.getAllByRole('columnheader', { name: 'Details' }).length).toBeGreaterThan(0)
    expect(within(rows()[0] as HTMLElement).queryByRole('button', { name: /details/i })).not.toBeInTheDocument()
    const paneNow = () => screen.queryByRole('complementary', { name: /^Details of / })

    await userEvent.click(rows()[0])
    const pane = await screen.findByRole('complementary', { name: /^Details of / }, { timeout: 4000 })
    expect(pane.closest('.list-card')).not.toBeNull() // in the card, not a popup over the page
    expect(document.querySelector('.ant-drawer')).toBeNull()
    expect(rows()[0]).toHaveClass('is-selected')
    for (const missing of ['Quiz Score', 'Enrolled', 'Completed']) {
      expect(within(pane).getByText(missing)).toBeInTheDocument()
    }
    expect(within(pane).getByRole('button', { name: /Preview Certificate/ })).toBeInTheDocument() // this enrollment has one
    expect(within(pane).getByRole('button', { name: /View Score/ })).toBeInTheDocument()
    // each value is in one place only: the table's columns are not repeated
    for (const inTable of ['Employee', 'Org', 'Band', 'Grade', 'Department', 'Course', 'Batch', 'Category', 'Status', 'Progress']) {
      expect(within(pane).queryByText(inTable)).not.toBeInTheDocument()
      expect(screen.getAllByRole('columnheader', { name: inTable }).length).toBeGreaterThan(0) // stays in the table while a row is open
    }
    expect(pane.querySelector('.badge-soft')).toBeNull()
    expect(pane.querySelector('.progress-outside')).toBeNull()
    expect(rows()[0].textContent).toContain(pane.querySelector('.report-pane-title strong')?.textContent) // says whose details these are

    await userEvent.click(within(pane).getByRole('button', { name: 'Close Details' }))
    await waitFor(() => expect(paneNow()).not.toBeInTheDocument(), { timeout: 4000 })

    // from the keyboard too, and the same row closes it again
    ;(rows()[0] as HTMLElement).focus()
    await userEvent.keyboard('{Enter}')
    await screen.findByRole('complementary', { name: /^Details of / }, { timeout: 4000 })
    await userEvent.click(rows()[0])
    await waitFor(() => expect(paneNow()).not.toBeInTheDocument(), { timeout: 4000 })
    restore()
  }, 40000)

  it('the details offer only what an enrollment has, and say so in words when a value is missing', async () => {
    const { restore } = await renderApp('/reports/completion', ALL_PRIVILEGES)
    await waitFor(() => expect(rows().length).toBeGreaterThan(0), { timeout: 8000 })
    const notStarted = rows().find((r) => r.textContent?.includes('Enrolled') && r.textContent?.includes('0%')) as HTMLElement
    await userEvent.click(notStarted)
    const pane = await screen.findByRole('complementary', { name: /^Details of / }, { timeout: 4000 })
    expect(within(pane).getByText('Not yet')).toBeInTheDocument()
    expect(within(pane).getByText('Not attempted')).toBeInTheDocument()
    expect(within(pane).queryByRole('button', { name: /Preview certificate|View Score/ })).not.toBeInTheDocument()
    restore()
  }, 40000)

  it('View Score lives in the details, not the table, and opens the score report', async () => {
    const { restore } = await renderApp('/reports/completion', ALL_PRIVILEGES)
    await waitFor(() => expect(rows().length).toBeGreaterThan(0), { timeout: 8000 })
    expect(screen.queryByRole('columnheader', { name: 'Score Report' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /View Score/ })).not.toBeInTheDocument()
    await userEvent.click(rows()[0])
    const pane = await screen.findByRole('complementary', { name: /^Details of / }, { timeout: 4000 })
    await userEvent.click(within(pane).getByRole('button', { name: /View Score/ }))
    expect(await screen.findByText('Pass Score: 70%', {}, { timeout: 4000 })).toBeInTheDocument()
    restore()
  }, 40000)
})
