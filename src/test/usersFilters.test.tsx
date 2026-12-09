import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { renderApp } from './renderApp'
import { ALL_PRIVILEGES, server } from './server'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const T = { timeout: 5000 }

describe('Users tab: Location and Department filters', () => {
  it('keeps the Location and Department columns and offers a filter for each', async () => {
    const { restore } = await renderApp('/admin', ALL_PRIVILEGES)
    await screen.findByRole('columnheader', { name: 'Location' }, T)
    expect(screen.getByRole('columnheader', { name: 'Department' })).toBeInTheDocument()
    expect(screen.getByLabelText('Filter by Location')).toBeInTheDocument()
    expect(screen.getByLabelText('Filter by Department')).toBeInTheDocument()
    restore()
  }, 30000)

  it('choosing a location asks the users list for that location and narrows the departments', async () => {
    const { calls, restore } = await renderApp('/admin', ALL_PRIVILEGES)
    await screen.findByRole('columnheader', { name: 'Location' }, T)
    await userEvent.click(screen.getByLabelText('Filter by Location'))
    await userEvent.click(await screen.findByTitle('Pune', {}, T))
    await waitFor(() => {
      const list = calls.filter((c) => c.path === '/lms/users' && new URLSearchParams(c.query).get('location') === 'Pune')
      expect(list.length).toBeGreaterThan(0)
    }, T)
    await waitFor(() => {
      const options = calls.filter((c) => c.path === '/lms/users/filter-options' && new URLSearchParams(c.query).get('location') === 'Pune')
      expect(options.length).toBeGreaterThan(0)
    }, T)
    restore()
  }, 30000)
})
