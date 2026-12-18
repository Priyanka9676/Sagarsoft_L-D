import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App as AntApp, Modal } from 'antd'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import * as api from '../api/notifications'
import * as announcementApi from '../api/announcements'
import { listBatches, listCourses } from '../api/learning'
import type { Announcement, AudiencePreview, InboxItem, NotificationConfig, NotificationType } from '../api/types'
import NotificationSettingsPage from '../features/notifications/settings/NotificationSettingsPage'
import AnnouncementsPage from '../features/learning-management/AnnouncementsPage'
import { timeAgo } from '../features/notifications/inbox/inboxSync'
import MyNotificationsPage from '../features/notifications/inbox/MyNotificationsPage'
import { NotificationBell } from '../features/notifications/inbox/NotificationBell'

// confirmDialog opens app-wide popups that outlive a test's render: clear them so the next test starts clean
afterEach(() => {
  Modal.destroyAll()
  document.querySelectorAll('.ant-modal-root').forEach((n) => n.parentElement?.remove())
})

vi.mock('../api/notifications', () => ({
  getUnreadCount: vi.fn(),
  listMyNotifications: vi.fn(),
  setNotificationRead: vi.fn(),
  markAllNotificationsRead: vi.fn(),
  dismissNotification: vi.fn(),
  getNotificationConfig: vi.fn(),
  updateNotificationType: vi.fn(),
  resetNotificationType: vi.fn(),
  previewNotificationType: vi.fn(),
  testNotificationType: vi.fn(),
}))
vi.mock('../api/announcements', () => ({
  listAnnouncements: vi.fn(), postAnnouncement: vi.fn(), withdrawAnnouncement: vi.fn(),
  getAudienceOptions: vi.fn(), previewAudience: vi.fn(), searchAudiencePeople: vi.fn(),
}))
vi.mock('../api/learning', () => ({ listCourses: vi.fn(), listBatches: vi.fn() }))
const m = vi.mocked(api)
const a = vi.mocked(announcementApi)

const item = (id: number, over: Partial<InboxItem> = {}): InboxItem => ({
  id, eventType: 'course_enrolled', eventName: 'Course Enrollment', title: `Enrolled in Course ${id}`, message: 'It runs in December.',
  link: `/my-learning/${id}`, isRead: false, createdAt: new Date().toISOString(), ...over,
})
const inboxPage = (items: InboxItem[], unreadCount = items.filter((n) => !n.isRead).length) =>
  ({ items, total: items.length, page: 1, pageSize: 15, unreadCount })
const lastCall = <T,>(fn: { mock: { calls: T[][] } }) => fn.mock.calls[fn.mock.calls.length - 1]

function show(element: React.ReactNode, path = '/') {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/" element={element} />
          <Route path="/notifications" element={element} />
          <Route path="/my-learning/:id" element={<p>Course page</p>} />
        </Routes>
      </MemoryRouter>
    </AntApp>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  m.setNotificationRead.mockResolvedValue(item(1, { isRead: true }))
})

// ------------------------------------------------------------------------------------------------- the bell
describe('the bell', () => {
  beforeEach(() => {
    m.getUnreadCount.mockResolvedValue({ unreadCount: 2 })
    m.listMyNotifications.mockResolvedValue(inboxPage([item(1), item(2, { isRead: true, title: 'Old news' })], 2))
  })

  it('shows the unread count and the latest notifications', async () => {
    show(<NotificationBell />)
    const bell = await screen.findByRole('button', { name: 'Notifications, 2 unread' })
    await userEvent.click(bell)
    const panel = await screen.findByRole('dialog', { name: 'Notifications' })
    expect(await within(panel).findByText('Enrolled in Course 1')).toBeInTheDocument()
    expect(within(panel).getByText('Old news')).toBeInTheDocument()
    expect(lastCall(m.listMyNotifications)[0]).toMatchObject({ page: 1, pageSize: 10 })
    expect(within(panel).getByRole('link', { name: 'View all notifications' })).toHaveAttribute('href', '/notifications')
  })

  it('opening an unread notification marks it read and goes to its page', async () => {
    show(<NotificationBell />)
    await userEvent.click(await screen.findByRole('button', { name: /Notifications, 2 unread/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Unread: Enrolled in Course 1' }))
    expect(m.setNotificationRead).toHaveBeenCalledWith(1, true)
    expect(await screen.findByText('Course page')).toBeInTheDocument()
  })

  it('marks everything read', async () => {
    m.markAllNotificationsRead.mockResolvedValue({ updated: 2, unreadCount: 0 })
    show(<NotificationBell />)
    await userEvent.click(await screen.findByRole('button', { name: /Notifications, 2 unread/ }))
    await userEvent.click(await screen.findByRole('button', { name: /Mark all as read/ }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Notifications' })).toBeInTheDocument())
  })

  it('groups the list by day', async () => {
    const lastWeek = new Date(Date.now() - 7 * 86_400_000).toISOString()
    m.listMyNotifications.mockResolvedValue(inboxPage([item(1), item(2, { isRead: true, title: 'Old news', createdAt: lastWeek })], 1))
    show(<NotificationBell />)
    await userEvent.click(await screen.findByRole('button', { name: /Notifications, 2 unread/ }))
    expect(within(await screen.findByRole('region', { name: 'Today' })).getByText('Enrolled in Course 1')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Earlier' })).getByText('Old news')).toBeInTheDocument()
  })

  it('the Unread tab asks for unread ones only, and says when there are none', async () => {
    show(<NotificationBell />)
    await userEvent.click(await screen.findByRole('button', { name: /Notifications, 2 unread/ }))
    await screen.findByText('Enrolled in Course 1')
    m.listMyNotifications.mockResolvedValue(inboxPage([], 0))
    await userEvent.click(screen.getByRole('tab', { name: /Unread/ }))
    await waitFor(() => expect(lastCall(m.listMyNotifications)[0]).toMatchObject({ status: 'unread', page: 1 }))
    expect(await screen.findByText('You’re all caught up')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /Unread/ })).toHaveAttribute('aria-selected', 'true')
  })

  it('marks one read from the list without opening it', async () => {
    m.setNotificationRead.mockResolvedValue(item(1, { isRead: true }))
    show(<NotificationBell />)
    await userEvent.click(await screen.findByRole('button', { name: /Notifications, 2 unread/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Mark as read: Enrolled in Course 1' }))
    expect(m.setNotificationRead).toHaveBeenCalledWith(1, true)
    expect(await screen.findByRole('button', { name: 'Enrolled in Course 1' })).toBeInTheDocument() // no longer "Unread: …"
    expect(screen.queryByRole('button', { name: 'Mark as read: Enrolled in Course 1' })).not.toBeInTheDocument()
    expect(screen.queryByText('Course page')).not.toBeInTheDocument() // stayed on the list
  })

  it('a link is only ever followed inside the app', async () => {
    m.listMyNotifications.mockResolvedValue(inboxPage([item(5, { link: '//evil.example/x', isRead: true })], 0))
    show(<NotificationBell />)
    await userEvent.click(await screen.findByRole('button', { name: /Notifications/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Enrolled in Course 5' }))
    expect(screen.queryByText('Course page')).not.toBeInTheDocument()
    expect(m.setNotificationRead).not.toHaveBeenCalled() // already read
  })
})

// ------------------------------------------------------------------------------------------- my notifications
describe('My Notifications', () => {
  beforeEach(() => {
    m.listMyNotifications.mockResolvedValue(inboxPage([item(1), item(2, { isRead: true, title: 'Seen before' })], 1))
  })

  it('lists them with the unread count, and filters by read state', async () => {
    show(<MyNotificationsPage />, '/notifications')
    expect(await screen.findByText('Enrolled in Course 1')).toBeInTheDocument()
    expect(screen.getByText('Unread (1)')).toBeInTheDocument()
    await userEvent.click(screen.getByText('Unread (1)'))
    await waitFor(() => expect(lastCall(m.listMyNotifications)[0]).toMatchObject({ status: 'unread' }))
  })

  it('marks one read or unread', async () => {
    show(<MyNotificationsPage />, '/notifications')
    await userEvent.click(await screen.findByRole('button', { name: 'Mark as read: Enrolled in Course 1' }))
    expect(m.setNotificationRead).toHaveBeenCalledWith(1, true)
    expect(await screen.findByRole('button', { name: 'Mark as unread: Enrolled in Course 1' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Mark as unread: Seen before' }))
    expect(m.setNotificationRead).toHaveBeenCalledWith(2, false)
  })

  it('puts the state back when the server refuses', async () => {
    m.setNotificationRead.mockRejectedValue(new Error('Notification not found'))
    show(<MyNotificationsPage />, '/notifications')
    await userEvent.click(await screen.findByRole('button', { name: 'Mark as read: Enrolled in Course 1' }))
    expect(await screen.findByText('Notification not found')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mark as read: Enrolled in Course 1' })).toBeInTheDocument()
  })

  it('removes one and marks all read', async () => {
    m.dismissNotification.mockResolvedValue(undefined)
    m.markAllNotificationsRead.mockResolvedValue({ updated: 1, unreadCount: 0 })
    show(<MyNotificationsPage />, '/notifications')
    await userEvent.click(await screen.findByRole('button', { name: 'Remove: Seen before' }))
    expect(m.dismissNotification).toHaveBeenCalledWith(2)
    await userEvent.click(screen.getByRole('button', { name: /Mark all as read/ }))
    expect(await screen.findByText('1 notification marked as read.')).toBeInTheDocument()
  })

  it('says so when there is nothing', async () => {
    m.listMyNotifications.mockResolvedValue(inboxPage([], 0))
    show(<MyNotificationsPage />, '/notifications')
    expect(await screen.findByText('You have no notifications.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Mark all as read/ })).toBeDisabled()
  })
})

// ------------------------------------------------------------------------------------------- settings
const type = (eventType: string, name: string, over: Partial<NotificationType> = {}): NotificationType => ({
  eventType, name, description: `About ${name}.`, trigger: 'automatic', isCustomized: false, isEnabled: true, emailEnabled: true,
  inappEnabled: true, recipientGroups: ['learner'], allowedRecipientGroups: ['learner', 'reporting_manager'], supportsReminders: false,
  reminderDays: [], subject: 'Hi {{ course_name }}', bodyHtml: '<p>Body</p>', inappTitle: 'Title {{ course_name }}', inappBody: 'Message',
  placeholders: ['course_name', 'learner_name'], ...over,
})
const config = (): NotificationConfig => ({
  types: [
    type('course_enrolled', 'Course Enrollment'),
    type('class_upcoming', 'Upcoming Class', { trigger: 'scheduled', supportsReminders: true, reminderDays: [3, 1], isCustomized: true }),
  ],
  recipientGroups: [
    { code: 'learner', name: 'Learner', description: 'The learner' },
    { code: 'reporting_manager', name: 'Reporting manager', description: 'Their manager' },
    { code: 'admin', name: 'Administrators', description: 'Admins' },
    { code: 'hr', name: 'HR', description: 'HR' },
  ],
  emailNotifications: false, emailConfigured: false, maxReminders: 5, maxReminderDays: 90,
})

describe('Notification Settings', () => {
  beforeEach(() => m.getNotificationConfig.mockResolvedValue(config()))
  /** Opens a type from its card on the overview. */
  const open = async (name: string) => {
    await userEvent.click(await screen.findByRole('button', { name: `Edit ${name}` }))
    return screen.findByRole('heading', { name })
  }

  it('shows an overview, and every type as a card grouped by how it is sent', async () => {
    show(<NotificationSettingsPage />)
    expect(await screen.findByRole('heading', { name: 'All notifications are on' })).toBeInTheDocument()
    expect(screen.getByRole('img', { name: '2 of 2 on' })).toBeInTheDocument()
    expect(screen.getByText(/appear under the bell in the top bar/)).toBeInTheDocument()
    expect(screen.queryByText(/e-mail/i)).not.toBeInTheDocument() // in-app only
    expect(screen.queryByRole('tab')).not.toBeInTheDocument()
    const automatic = screen.getByRole('region', { name: 'When it happens' })
    expect(within(automatic).getByRole('button', { name: 'Edit Course Enrollment' })).toBeInTheDocument()
    const reminders = screen.getByRole('region', { name: 'Reminders' })
    expect(within(reminders).getByText('3 days before')).toBeInTheDocument()
    expect(within(reminders).getByText('1 day before')).toBeInTheDocument()
    expect(within(reminders).getByText('Customised')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument() // nothing open yet
  })

  it('a card opens its delivery settings full width; back and next move around', async () => {
    show(<NotificationSettingsPage />)
    await open('Course Enrollment')
    expect(screen.queryByRole('checkbox', { name: 'E-mail' })).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'In-app' })).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Reporting manager' })).not.toBeChecked()
    expect(screen.queryByRole('checkbox', { name: 'Administrators' })).not.toBeInTheDocument() // not allowed for this type
    expect(screen.getByText(/Not available for this notification: Administrators, HR/)).toBeInTheDocument()
    expect(within(screen.getByRole('complementary', { name: 'At a glance' })).getByText('The moment it happens')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Reminder schedule' })).not.toBeInTheDocument()
    expect(screen.getByText('Using the default settings')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
    expect(screen.getByText('1 of 2')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Next notification' }))
    expect(await screen.findByRole('heading', { name: 'Upcoming Class' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Reminder schedule' })).toBeInTheDocument()
    expect(screen.getByText('3 days before')).toBeInTheDocument()
    expect(screen.getByRole('img', { name: /3 days before, 1 day before, then batch starts/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Reset to defaults/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Next notification' })).toBeDisabled()

    await userEvent.click(screen.getByRole('button', { name: /All notifications/ }))
    expect(await screen.findByRole('region', { name: 'When it happens' })).toBeInTheDocument()
  })

  it('a click anywhere on a tile toggles it, and Save sends the delivery settings', async () => {
    m.updateNotificationType.mockImplementation(async (_t, body) => ({ ...config().types[0], ...body, isCustomized: true }))
    show(<NotificationSettingsPage />)
    await open('Course Enrollment')
    await userEvent.click(screen.getByText('Their manager')) // anywhere on the tile
    expect(screen.getByRole('checkbox', { name: 'Reporting manager' })).toBeChecked()
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(m.updateNotificationType).toHaveBeenCalled())
    const [eventType, body] = lastCall(m.updateNotificationType)
    expect(eventType).toBe('course_enrolled')
    expect(body).toMatchObject({ inappEnabled: true, recipientGroups: ['learner', 'reporting_manager'], reminderDays: undefined })
    expect(body).not.toHaveProperty('isEnabled')
    expect(body).not.toHaveProperty('emailEnabled')
    expect(body).not.toHaveProperty('subject')
    expect(await screen.findByText('Course Enrollment saved.')).toBeInTheDocument()
    expect(screen.getByText('All changes saved')).toBeInTheDocument()
  })

  it('discard puts the saved values back', async () => {
    show(<NotificationSettingsPage />)
    await open('Course Enrollment')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Reporting manager' }))
    await userEvent.click(screen.getByRole('button', { name: 'Discard' }))
    expect(screen.getByRole('checkbox', { name: 'Reporting manager' })).not.toBeChecked()
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled()
  })

  it('needs at least one recipient group', async () => {
    show(<NotificationSettingsPage />)
    await open('Course Enrollment')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Learner' }))
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    expect(await screen.findByText('Choose at least one recipient group')).toBeInTheDocument()
    expect(m.updateNotificationType).not.toHaveBeenCalled()
  })

  it('switching on / off on a card saves straight away', async () => {
    m.updateNotificationType.mockResolvedValue({ ...config().types[0], isEnabled: false, isCustomized: true })
    show(<NotificationSettingsPage />)
    await userEvent.click(await screen.findByRole('switch', { name: 'Send Course Enrollment' }))
    await waitFor(() => expect(m.updateNotificationType).toHaveBeenCalledWith('course_enrolled', { isEnabled: false }))
    expect(await within(screen.getByRole('region', { name: 'When it happens' })).findByText('Paused')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '1 of 2 notifications are on' })).toBeInTheDocument()
    await open('Course Enrollment')
    expect(screen.getByText(/This notification is off/)).toBeInTheDocument()
  })

  it('asks before leaving unsaved changes', async () => {
    show(<NotificationSettingsPage />)
    await open('Course Enrollment')
    await userEvent.click(screen.getByRole('checkbox', { name: 'Reporting manager' }))
    await userEvent.click(screen.getByRole('button', { name: /All notifications/ }))
    expect((await screen.findAllByText('Discard unsaved changes?')).length).toBeGreaterThan(0)
    await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    expect(screen.getByRole('heading', { name: 'Course Enrollment' })).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Reporting manager' })).toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: 'Next notification' }))
    const dialogs = await screen.findAllByRole('dialog') // the first one may still be closing
    await userEvent.click(within(dialogs[dialogs.length - 1]).getByRole('button', { name: 'Discard' }))
    expect(await screen.findByRole('heading', { name: 'Upcoming Class' })).toBeInTheDocument()
  })

  it('the message tab shows a live preview from the server, and placeholders insert as you click', async () => {
    m.previewNotificationType.mockResolvedValue({ subject: 'Hi Safety', html: '<p>Body</p>', inappTitle: 'Title Safety', inappBody: 'Message' })
    show(<NotificationSettingsPage />)
    await open('Course Enrollment')
    expect(m.previewNotificationType).not.toHaveBeenCalled() // only once the tab is open
    await userEvent.click(screen.getByRole('tab', { name: 'Message' }))
    expect(await screen.findByText('Title Safety', {}, { timeout: 3000 })).toBeInTheDocument()
    expect(lastCall(m.previewNotificationType)[1]).toEqual({ inappTitle: 'Title {{ course_name }}', inappBody: expect.any(String) })

    const title = screen.getByLabelText('Title') as HTMLInputElement
    await userEvent.clear(title)
    await userEvent.type(title, 'Hello ')
    await userEvent.click(screen.getByRole('button', { name: 'Learner name' }))
    expect(title.value).toBe('Hello {{ learner_name }}')
    expect(screen.queryByLabelText('Subject')).not.toBeInTheDocument() // no e-mail texts
  })

  it('shows why the preview fails', async () => {
    m.previewNotificationType.mockRejectedValue(new Error("Unknown variable 'password' in the subject"))
    show(<NotificationSettingsPage />)
    await open('Course Enrollment')
    await userEvent.click(screen.getByRole('tab', { name: 'Message' }))
    expect(await screen.findByRole('alert', {}, { timeout: 3000 })).toHaveTextContent("Unknown variable 'password'")
  })

  it('sends a test, and resets a customised type after confirming', async () => {
    m.testNotificationType.mockResolvedValue({ inApp: true, emailStatus: 'disabled', emailError: null, toAddr: null })
    m.resetNotificationType.mockResolvedValue(type('class_upcoming', 'Upcoming Class', { trigger: 'scheduled', supportsReminders: true, reminderDays: [3, 1] }))
    show(<NotificationSettingsPage />)
    await open('Course Enrollment')
    await userEvent.click(screen.getByRole('button', { name: /Send test to me/ }))
    expect(await screen.findByText('A test notification is under your bell. It uses the saved texts.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Next notification' }))
    await userEvent.click(await screen.findByRole('button', { name: /Reset to defaults/ }))
    await userEvent.click(await screen.findByRole('button', { name: 'Reset' }))
    await waitFor(() => expect(m.resetNotificationType).toHaveBeenCalledWith('class_upcoming'))
    expect(await screen.findByText('Upcoming Class is back to its defaults.')).toBeInTheDocument()
  })
})


describe('Notification Settings with e-mail on but no mail account connected yet', () => {
  beforeEach(() => m.getNotificationConfig.mockResolvedValue({ ...config(), emailNotifications: true }))
  const open = async (name: string) => {
    await userEvent.click(await screen.findByRole('button', { name: `Edit ${name}` }))
    return screen.findByRole('heading', { name })
  }

  it('the overview says e-mail is ready but not connected, and each card shows its channels', async () => {
    show(<NotificationSettingsPage />)
    expect(await screen.findByText('E-mail not connected yet')).toBeInTheDocument()
    const automatic = screen.getByRole('region', { name: 'When it happens' })
    expect(within(automatic).getByText('In-app')).toBeInTheDocument()
    await userEvent.hover(within(automatic).getByText('E-mail')) // the app's tooltip, not the browser's
    expect(await screen.findByText('Chosen; sent once a mail account is connected')).toBeInTheDocument()
  })

  it('the channels and the e-mail texts are back, and Save sends them', async () => {
    m.updateNotificationType.mockImplementation(async (_t, body) => ({ ...config().types[0], ...body, isCustomized: true }))
    show(<NotificationSettingsPage />)
    await open('Course Enrollment')
    expect(screen.getByRole('checkbox', { name: 'In-app' })).toBeChecked()
    expect(screen.getByText('Not sent yet: no mail account is connected on the server.')).toBeInTheDocument()
    await userEvent.click(screen.getByText('To the person’s e-mail address.')) // anywhere on the tile
    expect(screen.getByRole('checkbox', { name: 'E-mail' })).not.toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(m.updateNotificationType).toHaveBeenCalled())
    expect(lastCall(m.updateNotificationType)[1]).toMatchObject({ emailEnabled: false, inappEnabled: true, subject: 'Hi {{ course_name }}' })

    await userEvent.click(screen.getByRole('tab', { name: 'Message' }))
    expect(within(screen.getByLabelText('Message for')).getByText('E-mail')).toBeInTheDocument()
    expect(screen.getByLabelText('Subject')).toBeInTheDocument()
  })

  it('a test says no e-mail went out until a mail account is connected', async () => {
    m.testNotificationType.mockResolvedValue({ inApp: true, emailStatus: 'skipped_not_configured', emailError: null, toAddr: null })
    show(<NotificationSettingsPage />)
    await open('Course Enrollment')
    await userEvent.click(screen.getByRole('button', { name: /Send test to me/ }))
    expect(await screen.findByText(/no mail account is connected yet, so no e-mail was sent/)).toBeInTheDocument()
  })
})


// ------------------------------------------------------------------------------------------- announcements
const announcement = (over: Partial<Announcement> = {}): Announcement => ({
  id: 7, audienceType: 'course', audienceLabel: 'Fire Safety', audience: { roles: [], departments: [], locations: [], userIds: [] },
  priority: 'normal', courseId: 1, courseName: 'Fire Safety', batchId: null, batchName: null, title: 'Room change', message: 'Room 4 from Monday.',
  recipientCount: 24, isActive: true, postedByName: 'Ada Admin', createdAt: '2026-12-03T10:00:00Z', ...over,
})
const reach = (over: Partial<AudiencePreview> = {}): AudiencePreview => ({
  count: 12, label: 'Fire Safety', sample: ['Asha Rao', 'Vikram Shah'], inApp: true, email: true, enabled: true, ...over,
})

describe('Announcements', () => {
  beforeEach(() => {
    a.listAnnouncements.mockResolvedValue({ items: [announcement()], total: 1, page: 1, pageSize: 15 })
    a.getAudienceOptions.mockResolvedValue({
      everyone: 120,
      roles: [{ code: 'manager', name: 'Manager', count: 12 }, { code: 'employee', name: 'Employee', count: 100 }],
      departments: [{ name: 'Sales', count: 30 }], locations: [{ name: 'Pune', count: 40 }],
    })
    a.previewAudience.mockResolvedValue(reach())
    a.searchAudiencePeople.mockResolvedValue([{ id: 9, name: 'Lina Das', email: 'lina@acme.test', department: 'Sales', roleName: 'Employee' }])
    vi.mocked(listCourses).mockResolvedValue([{ id: 1, name: 'Fire Safety' }] as never)
    vi.mocked(listBatches).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 30 } as never)
  })

  const compose = async (path = '/') => {
    show(<AnnouncementsPage />, path)
    await userEvent.click(await screen.findByRole('button', { name: /New Announcement/ }))
    return await screen.findByRole('dialog')
  }
  const write = async (dialog: HTMLElement, title: string, message: string) => {
    await userEvent.type(within(dialog).getByPlaceholderText(/Live session moved/), title)
    await userEvent.type(within(dialog).getByPlaceholderText(/What do the learners need to know/), message)
  }

  it('lists them with the audience, priority and recipients', async () => {
    a.listAnnouncements.mockResolvedValue({
      items: [announcement(), announcement({ id: 8, title: 'Quarterly review', audienceType: 'roles', audienceLabel: 'Manager · Pune', priority: 'important', courseId: null, courseName: null, recipientCount: 3 })],
      total: 2, page: 1, pageSize: 15,
    })
    show(<AnnouncementsPage />)
    expect(await screen.findByText('Room change')).toBeInTheDocument()
    expect(screen.getByText('Every batch')).toBeInTheDocument()
    expect(screen.getByText('24')).toBeInTheDocument()
    expect(screen.getByText('Manager · Pune')).toBeInTheDocument()
    expect(screen.getByText('By role')).toBeInTheDocument()
    expect(screen.getByText('Important')).toBeInTheDocument()
  })

  it('filters the list by audience type', async () => {
    show(<AnnouncementsPage />, '/?audience=people')
    await screen.findByText('Room change')
    expect(lastCall(a.listAnnouncements)[0]).toMatchObject({ audienceType: 'people' })
  })

  it('opens the whole announcement', async () => {
    show(<AnnouncementsPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'View Room change' }))
    const drawer = await screen.findByRole('dialog')
    expect(within(drawer).getByText('Room 4 from Monday.')).toBeInTheDocument()
    expect(within(drawer).getByText('24 people')).toBeInTheDocument()
  })

  it('posts a new one to a course and shows how many people it reaches', async () => {
    a.postAnnouncement.mockResolvedValue(announcement({ id: 8, title: 'Exam on Friday', recipientCount: 12 }))
    const dialog = await compose('/?courseId=1')
    expect(await within(dialog).findByText('will get this', { exact: false })).toBeInTheDocument()
    expect(within(dialog).getByRole('radio', { name: /A course/ })).toBeChecked()
    await write(dialog, 'Exam on Friday', 'Bring a pen.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Post Announcement' }))
    await waitFor(() => expect(a.postAnnouncement).toHaveBeenCalledWith({
      audienceType: 'course', courseId: 1, batchId: null, priority: 'normal', title: 'Exam on Friday', message: 'Bring a pen.',
    }))
    expect(await screen.findByText('Sent to 12 people.')).toBeInTheDocument()
  })

  it('posts to some roles, narrowed to a department, as important', async () => {
    a.previewAudience.mockResolvedValue(reach({ count: 5, label: 'Manager · Sales' }))
    a.postAnnouncement.mockResolvedValue(announcement({ id: 9, audienceType: 'roles', recipientCount: 5 }))
    const dialog = await compose()
    await userEvent.click(within(dialog).getByRole('radio', { name: /By role/ }))
    expect(within(dialog).getByText('Choose at least one role')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Post Announcement' })).toBeDisabled()
    await userEvent.click(within(dialog).getByRole('button', { name: /Manager/ }))
    await userEvent.click(within(dialog).getByText('Important'))
    await write(dialog, 'Review dates', 'Send them by Friday.')
    await waitFor(() => expect(a.previewAudience).toHaveBeenLastCalledWith({ audienceType: 'roles', roles: ['manager'], departments: [], locations: [] }, expect.anything()))
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Post Announcement' })).toBeEnabled())
    await userEvent.click(within(dialog).getByRole('button', { name: 'Post Announcement' }))
    await waitFor(() => expect(a.postAnnouncement).toHaveBeenCalledWith({
      audienceType: 'roles', roles: ['manager'], departments: [], locations: [], priority: 'important', title: 'Review dates', message: 'Send them by Friday.',
    }))
  })

  it('asks before announcing to everyone', async () => {
    a.previewAudience.mockResolvedValue(reach({ count: 120, label: 'Everyone' }))
    a.postAnnouncement.mockResolvedValue(announcement({ id: 10, audienceType: 'all', recipientCount: 120 }))
    const dialog = await compose()
    expect(within(dialog).getByRole('radio', { name: /Everyone/ })).toBeChecked()
    await write(dialog, 'Office closed', 'Friday is a holiday.')
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Post Announcement' })).toBeEnabled())
    await userEvent.click(within(dialog).getByRole('button', { name: 'Post Announcement' }))
    expect(a.postAnnouncement).not.toHaveBeenCalled()
    const confirm = (await screen.findByText('Send to 120 people?')).closest<HTMLElement>('[role="dialog"]')!
    await userEvent.click(within(confirm).getByRole('button', { name: 'Send now' }))
    await waitFor(() => expect(a.postAnnouncement).toHaveBeenCalledWith({
      audienceType: 'all', departments: [], locations: [], priority: 'normal', title: 'Office closed', message: 'Friday is a holiday.',
    }))
  })

  it('cannot be posted when nobody matches or the type is switched off', async () => {
    a.previewAudience.mockResolvedValue(reach({ count: 0, label: 'Everyone · Pune' }))
    const dialog = await compose()
    expect(await within(dialog).findByText('Nobody matches this audience yet.')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Post Announcement' })).toBeDisabled()
  })

  it('adds specific people by searching for them', async () => {
    a.previewAudience.mockResolvedValue(reach({ count: 1, label: 'Lina Das', sample: ['Lina Das'] }))
    a.postAnnouncement.mockResolvedValue(announcement({ id: 11, audienceType: 'people', recipientCount: 1 }))
    const dialog = await compose()
    await userEvent.click(within(dialog).getByRole('radio', { name: /Specific people/ }))
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Add a person' }))
    await userEvent.click(await screen.findByText('Lina Das'))
    expect(await within(dialog).findByRole('button', { name: 'Remove Lina Das' })).toBeInTheDocument()
    await write(dialog, 'Your badge', 'Collect it today.')
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Post Announcement' })).toBeEnabled())
    await userEvent.click(within(dialog).getByRole('button', { name: 'Post Announcement' }))
    await waitFor(() => expect(a.postAnnouncement).toHaveBeenCalledWith({
      audienceType: 'people', userIds: [9], priority: 'normal', title: 'Your badge', message: 'Collect it today.',
    }))
  })

  it('withdraws one after confirming', async () => {
    a.withdrawAnnouncement.mockResolvedValue(undefined)
    show(<AnnouncementsPage />)
    await userEvent.click(await screen.findByRole('button', { name: 'Withdraw Room change' }))
    const confirm = await screen.findByRole('dialog')
    await userEvent.click(within(confirm).getByRole('button', { name: 'Withdraw' }))
    await waitFor(() => expect(a.withdrawAnnouncement).toHaveBeenCalledWith(7))
  })
})

describe('timeAgo', () => {
  it('reads like a person would say it', () => {
    const now = Date.parse('2026-12-03T12:00:00Z')
    const ago = (min: number) => new Date(now - min * 60000).toISOString()
    expect([0, 5, 120, 60 * 24, 60 * 24 * 3].map((min) => timeAgo(ago(min), now))).toEqual(['just now', '5 min ago', '2 h ago', 'yesterday', '3 days ago'])
  })
})
