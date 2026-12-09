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

describe('Users: Employee Code', () => {
  it('has no tenant-code note or prefix in the add-user popup', async () => {
    const { restore } = await renderApp('/admin', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: /add user/i }, T))
    const dialog = within(await screen.findByRole('dialog', {}, T))
    expect(dialog.queryByText(/tenant code as prefix/i)).not.toBeInTheDocument()
    expect(dialog.queryByText('acme-')).not.toBeInTheDocument()
    expect(dialog.getByLabelText('Employee Code')).toBeEnabled()
    restore()
  }, 30000)

  it('sends the code exactly as typed, hyphens included', async () => {
    let body: Record<string, unknown> | undefined
    server.use(http.post(url('/lms/users'), async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>
      return HttpResponse.json({ id: 999, name: 'New Person', roleCode: 'employee', isActive: true, temporaryPassword: 'Temp#1234' }, { status: 201 })
    }))
    const { restore } = await renderApp('/admin', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: /add user/i }, T))
    const dialog = within(await screen.findByRole('dialog', {}, T))
    await userEvent.type(dialog.getByLabelText(/^Full Name/), 'New Person')
    await userEvent.type(dialog.getByLabelText('Employee Code'), 'EMP-007')
    await userEvent.click(dialog.getByRole('button', { name: /create user/i }))
    await waitFor(() => expect(body).toBeDefined(), T)
    expect(body?.employeeCode).toBe('EMP-007')
    restore()
  }, 30000)

  it('is not locked on an edit: the changed code is sent', async () => {
    let body: Record<string, unknown> | undefined
    server.use(http.patch(url('/lms/users/:id'), async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>
      return HttpResponse.json({ id: 1, name: 'Asha Rao', roleCode: 'admin', isActive: true })
    }))
    const { restore } = await renderApp('/admin', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Asha Rao' }, T))
    const dialog = within(await screen.findByRole('dialog', {}, T))
    const code = dialog.getByLabelText('Employee Code')
    expect(code).toBeEnabled()
    await userEvent.clear(code)
    await userEvent.type(code, 'NEW-1')
    await userEvent.click(dialog.getByRole('button', { name: /save changes/i }))
    await waitFor(() => expect(body).toBeDefined(), T)
    expect(body?.employeeCode).toBe('NEW-1')
    restore()
  }, 30000)
})
