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

/** Records the body of the next POST /lms/users (and answers 201), so a test can see what the popup sent. */
function captureCreate() {
  const sent: { body?: Record<string, unknown> } = {}
  server.use(http.post(url('/lms/users'), async ({ request }) => {
    sent.body = (await request.json()) as Record<string, unknown>
    return HttpResponse.json({ id: 999, name: 'New Person', roleCode: 'employee', isActive: true, temporaryPassword: 'Temp#1234' }, { status: 201 })
  }))
  return sent
}

describe('Users: "Reporting To" in the add-user popup', () => {
  const openAddUser = async () => {
    const app = await renderApp('/admin', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: /add user/i }, T))
    const dialog = within(await screen.findByRole('dialog', {}, T))
    return { ...app, dialog }
  }
  const fillRequired = async (dialog: ReturnType<typeof within>) => {
    await userEvent.type(dialog.getByLabelText(/^Full Name/), 'New Person')
    await userEvent.type(dialog.getByLabelText('Employee Code'), 'NEW1')
  }

  it('offers only active admins, HR and managers, each shown with their name and role', async () => {
    const { restore, dialog } = await openAddUser()
    await userEvent.click(dialog.getByLabelText('Reporting To'))
    expect(await screen.findByText('Asha Rao (Admin)', {}, T)).toBeInTheDocument()
    expect(screen.getByText('Vikram Shah (HR)')).toBeInTheDocument()
    expect(screen.getByText('Vikram Shah 7 (Manager)')).toBeInTheDocument()
    expect(screen.queryByText('Meera Iyer (Employee)')).not.toBeInTheDocument() // an employee
    expect(screen.queryByText(/Kiran Patel 21/)).not.toBeInTheDocument() // a manager who is inactive
    restore()
  }, 30000)

  it('saves the chosen person as managerUserId', async () => {
    const sent = captureCreate()
    const { restore, dialog } = await openAddUser()
    await fillRequired(dialog)
    await userEvent.click(dialog.getByLabelText('Reporting To'))
    await userEvent.click(await screen.findByText('Asha Rao (Admin)', {}, T))
    await userEvent.click(dialog.getByRole('button', { name: /create user/i }))
    await waitFor(() => expect(sent.body).toBeDefined(), T)
    expect(sent.body?.managerUserId).toBe(1)
    restore()
  }, 30000)

  it('is optional: leaving it empty sends no managerUserId', async () => {
    const sent = captureCreate()
    const { restore, dialog } = await openAddUser()
    await fillRequired(dialog)
    await userEvent.click(dialog.getByRole('button', { name: /create user/i }))
    await waitFor(() => expect(sent.body).toBeDefined(), T)
    expect(sent.body).not.toHaveProperty('managerUserId')
    restore()
  }, 30000)

  it('sends null on an edit when nobody is chosen, so a cleared value is cleared', async () => {
    let body: Record<string, unknown> | undefined
    server.use(http.patch(url('/lms/users/:id'), async ({ request }) => {
      body = (await request.json()) as Record<string, unknown>
      return HttpResponse.json({ id: 1, name: 'Asha Rao', roleCode: 'admin', isActive: true })
    }))
    const { restore } = await renderApp('/admin', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Asha Rao' }, T))
    const dialog = within(await screen.findByRole('dialog', {}, T))
    await userEvent.click(dialog.getByRole('button', { name: /save changes/i }))
    await waitFor(() => expect(body).toBeDefined(), T)
    expect(body).toHaveProperty('managerUserId', null)
    restore()
  }, 30000)
})

describe('Users table', () => {
  it('shows the account, the employee details, both managers, status and actions', async () => {
    const { restore } = await renderApp('/admin', ALL_PRIVILEGES)
    await screen.findByText('Meera Iyer', {}, T)
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Name', 'Employee Code', 'Email', 'Role', 'Emp Type', 'DOJ', 'Location', 'Department', 'Designation', 'Reporting To',
      'L2 Manager', 'Client', 'Experience', 'Status', 'Actions',
    ])
    restore()
  }, 30000)

  it('names the person each user reports to', async () => {
    const { restore } = await renderApp('/admin', ALL_PRIVILEGES)
    const row = (await screen.findByText('Meera Iyer', {}, T)).closest('tr') as HTMLElement
    expect(within(row).getByText('Vikram Shah')).toBeInTheDocument()
    restore()
  }, 30000)
})

describe('Users: employee details in the popup', () => {
  it('sends what is filled in and leaves the blank ones out', async () => {
    const sent = captureCreate()
    const { restore } = await renderApp('/admin', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: /add user/i }, T))
    const dialog = within(await screen.findByRole('dialog', {}, T))
    await userEvent.type(dialog.getByLabelText(/^Full Name/), 'New Person')
    await userEvent.type(dialog.getByLabelText('Employee Code'), 'NEW1')
    await userEvent.type(dialog.getByLabelText(/^Client/), 'Acme Corp')
    await userEvent.click(dialog.getByLabelText('Emp Type'))
    await userEvent.click((await screen.findAllByTitle('Contract', {}, T))[0])
    await userEvent.click(dialog.getByRole('button', { name: /create user/i }))
    await waitFor(() => expect(sent.body).toBeDefined(), T)
    expect(sent.body).toMatchObject({ client: 'Acme Corp', empType: 'Contract' })
    expect(sent.body).not.toHaveProperty('dateOfJoining')
    expect(sent.body).not.toHaveProperty('l2ManagerUserId')
    restore()
  }, 30000)
})
