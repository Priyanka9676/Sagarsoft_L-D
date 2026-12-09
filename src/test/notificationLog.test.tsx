import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App as AntApp } from 'antd'
import { MemoryRouter } from 'react-router-dom'
import { listNotificationLogs } from '../api/admin'
import NotificationLogPage from '../features/administration/NotificationLogPage'

vi.mock('../api/admin', () => ({ listNotificationLogs: vi.fn() }))
vi.mock('../api/notifications', () => ({
  getNotificationLogSummary: vi.fn().mockResolvedValue({ total: 57, sent: 40, pending: 2, failed: 5, skipped: 10, inAppRead: 3, inAppUnread: 4, byChannelAndStatus: [] }),
  exportNotificationLogs: vi.fn(),
  resendNotification: vi.fn(),
}))
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ has: () => true }) }))
const api = vi.mocked(listNotificationLogs)

const item = { id: 1, eventType: 'batch_assigned', recipient: 'asha@example.com', subject: 'POSH training', status: 'sent', createdAt: '2026-10-20T10:15:00Z' }
const lastQuery = () => api.mock.calls[api.mock.calls.length - 1][0] as Record<string, unknown>

function show() {
  render(<AntApp><MemoryRouter initialEntries={['/admin/notification-log']}><NotificationLogPage /></MemoryRouter></AntApp>)
}

describe('Notification Log', () => {
  beforeEach(() => {
    api.mockReset()
    api.mockResolvedValue({ items: [item], total: 57, page: 1, pageSize: 15 } as never)
  })

  it('starts with no date filter and the default page size', async () => {
    show()
    expect(await screen.findByText('asha@example.com')).toBeInTheDocument()
    expect(lastQuery()).toMatchObject({ dateFrom: '', dateTo: '', pageSize: 15 })
    expect(screen.queryByText(/^\d+ days?$/)).not.toBeInTheDocument()
    expect(screen.getByText('Showing 1–15 of 57 items')).toBeInTheDocument()
  })

  it('a date preset applies the range and shows its length', async () => {
    show()
    await screen.findByText('asha@example.com')
    await userEvent.click(screen.getAllByRole('textbox', { name: /date range/i })[0])
    await userEvent.click(await screen.findByText('Last 7 Days'))
    expect(await screen.findByText('7 days')).toBeInTheDocument()
    await waitFor(() => expect(lastQuery().dateFrom).not.toBe(''))
  })

  it('the status pills filter by the server status', async () => {
    show()
    await screen.findByText('asha@example.com')
    await userEvent.click(screen.getByText('No Recipient'))
    await waitFor(() => expect(lastQuery()).toMatchObject({ status: 'skipped_no_recipient' }))
    await userEvent.click(screen.getByText('All'))
    await waitFor(() => expect(lastQuery()).toMatchObject({ status: '' }))
  })

  it('searches after a pause', async () => {
    show()
    await screen.findByText('asha@example.com')
    await userEvent.type(screen.getByRole('textbox', { name: 'Search' }), 'posh')
    await waitFor(() => expect(lastQuery()).toMatchObject({ q: 'posh' }))
  })

  it('says so when nothing matches', async () => {
    api.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 15 } as never)
    show()
    expect(await screen.findByText('No notifications match these filters.')).toBeInTheDocument()
  })
})
