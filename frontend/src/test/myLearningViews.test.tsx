import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { renderApp } from './renderApp'
import { LEARNER_PRIVILEGES, server, url } from './server'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

describe('My Learning views', () => {
  const inGrid = async () => {
    await userEvent.click(await screen.findByRole('button', { name: 'Grid View' }, { timeout: 8000 }))
    return screen.findAllByTestId('learning-card')
  }

  const inList = async () => {
    await userEvent.click(await screen.findByRole('button', { name: 'List View' }, { timeout: 8000 }))
    return screen.findAllByTestId('learning-row')
  }

  it('shows the course cover in both views, and the default artwork when there is none or it fails to load', async () => {
    const { restore } = await renderApp('/my-learning', LEARNER_PRIVILEGES)
    await inList()
    for (const closed of document.querySelectorAll('.course-group-header[aria-expanded="false"]')) await userEvent.click(closed)
    expect([...document.querySelectorAll('.course-row-cover')].some((i) => i.getAttribute('src')?.includes('/courses/covers/safety.png'))).toBe(true)
    const cards = await inGrid()
    const img = cards.map((c) => c.querySelector('.course-grid-cover img') as HTMLImageElement).find((i) => i.getAttribute('src')?.includes('/courses/covers/')) as HTMLImageElement
    expect(cards.some((c) => !c.querySelector('.course-grid-cover img')?.getAttribute('src')?.includes('/courses/covers/'))).toBe(true)
    fireEvent.error(img)
    expect(img.getAttribute('src')).not.toContain('/courses/covers/')
    restore()
  }, 40000)

  it('opens as a grid, groups by category, and List view and Grid view show the same courses with their actions as icons', async () => {
    const { restore } = await renderApp('/my-learning', LEARNER_PRIVILEGES)
    await screen.findAllByTestId('learning-card', {}, { timeout: 8000 })
    expect(screen.getByRole('button', { name: 'Grid View' })).toHaveAttribute('aria-pressed', 'true')
    const rows = await inList()
    const names = rows.map((r) => r.querySelector('.course-row-title')?.textContent)
    expect(screen.getByRole('button', { name: 'List View' })).toHaveAttribute('aria-pressed', 'true')
    expect(document.querySelectorAll('.course-group').length).toBeGreaterThan(0)
    const start = within(rows[0]).getByRole('link', { name: /(Start|Continue) course/ })
    expect(start.getAttribute('href')).toMatch(/^\/my-learning\/\d+\/learn\?from=assigned$/)
    expect(start.textContent).toBe('')

    const cards = await inGrid()
    expect(screen.queryByTestId('learning-row')).not.toBeInTheDocument()
    expect(cards.map((c) => c.querySelector('h3')?.textContent)).toEqual(names)
    expect(within(cards[0]).getByRole('link', { name: /(Start|Continue) course/ })).toBeInTheDocument()
    restore()
  }, 40000)

  it('opens only the first group, a closed one opens on click, and a search opens them all', async () => {
    const item = (enrollmentId: number, courseName: string, category: string) => ({
      enrollmentId, courseId: enrollmentId, courseName, category, status: 'enrolled', progressPct: 0, isExpired: false, feedbackSubmitted: false,
    })
    server.use(http.get(url('/lms/my/learning'), () => HttpResponse.json({
      stats: { total: 3, notStarted: 3, inProgress: 0, completed: 0, expired: 0, completionPct: 0, hoursCompleted: 0 },
      items: [item(31, 'Alpha course', 'Zeta'), item(32, 'Beta course', 'Yota'), item(33, 'Gamma course', 'Xi')],
    })))
    const { restore } = await renderApp('/my-learning', LEARNER_PRIVILEGES)
    await screen.findAllByTestId('learning-card', {}, { timeout: 8000 })
    const headers = () => [...document.querySelectorAll('.course-group-header')] as HTMLElement[]
    const expanded = () => headers().map((h) => h.getAttribute('aria-expanded'))
    const shown = () => screen.queryAllByTestId('learning-card').length
    expect(expanded()).toEqual(['true', 'false', 'false'])
    expect(shown()).toBe(1)
    await userEvent.click(headers()[1])
    expect(expanded()).toEqual(['true', 'true', 'false'])
    expect(shown()).toBe(2)
    await userEvent.click(headers()[1])
    // a match in a closed group is not hidden
    await userEvent.type(screen.getByRole('textbox', { name: 'Search Courses' }), 'course')
    expect(shown()).toBe(3)
    await userEvent.clear(screen.getByRole('textbox', { name: 'Search Courses' }))
    expect(expanded()).toEqual(['true', 'false', 'false'])
    restore()
  }, 40000)

  it('collapsing a group hides its courses', async () => {
    const { restore } = await renderApp('/my-learning', LEARNER_PRIVILEGES)
    const before = (await inList()).length
    await userEvent.click(document.querySelector('.course-group-header') as HTMLElement)
    expect(screen.queryAllByTestId('learning-row').length).toBeLessThan(before)
    restore()
  }, 40000)

  it('search narrows the courses, and the status pills change the tab in the URL', async () => {
    const { restore, calls } = await renderApp('/my-learning', LEARNER_PRIVILEGES)
    const rows = await inList()
    const name = rows[0].querySelector('.course-row-title')?.textContent as string
    await userEvent.type(screen.getByRole('textbox', { name: 'Search Courses' }), name)
    expect(screen.getAllByTestId('learning-row')).toHaveLength(1)
    await userEvent.clear(screen.getByRole('textbox', { name: 'Search Courses' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Search Courses' }), 'zzz-no-such-course')
    expect(screen.getByText('No courses match your search.')).toBeInTheDocument()
    await userEvent.clear(screen.getByRole('textbox', { name: 'Search Courses' }))
    await userEvent.click(screen.getByText('Completed', { selector: '.ant-segmented-item-label, .ant-segmented-item-label *' }))
    await screen.findByRole('button', { name: 'Preview Certificate' }, { timeout: 8000 })
    expect(calls.some((c) => c.query.includes('tab=completed'))).toBe(true)
    restore()
  }, 40000)

  it('a completed course can be previewed until its end date; after that it says when it ended, and keeps the certificate', async () => {
    const item = (enrollmentId: number, courseName: string, canReview: boolean) => ({
      enrollmentId, courseId: enrollmentId, courseName, category: 'IT', startDate: '2026-01-01', endDate: '2026-12-31',
      status: 'completed', progressPct: 100, isExpired: false, canReview, certificateId: enrollmentId, certificateNumber: 'KAN-1', feedbackSubmitted: true,
    })
    server.use(http.get(url('/lms/my/learning'), () => HttpResponse.json({
      stats: { total: 2, notStarted: 0, inProgress: 0, completed: 2, expired: 0, completionPct: 100, hoursCompleted: 1 },
      items: [item(21, 'Open course', true), item(22, 'Closed course', false)],
    })))
    const { restore } = await renderApp('/my-learning?tab=completed', LEARNER_PRIVILEGES)
    await screen.findByText('Open course', {}, { timeout: 8000 })
    const card = (name: string) => screen.getByText(name).closest('[data-testid="learning-card"]') as HTMLElement
    // grid: the offer is on the cover, as on Course content, and is the card's only way in
    const open = within(card('Open course')).getByRole('link', { name: 'Preview Course' })
    expect(open.getAttribute('href')).toBe('/my-learning/21/learn?from=completed') // straight into full screen
    expect(open.closest('.course-grid-cover')).not.toBeNull()
    expect(within(card('Closed course')).queryByRole('link', { name: 'Preview Course' })).not.toBeInTheDocument()
    expect(within(card('Closed course')).getByRole('img', { name: 'Preview ended on 31 Dec 2026' })).toBeInTheDocument()
    expect(within(card('Closed course')).getByRole('button', { name: 'Preview Certificate' })).toBeInTheDocument()
    // list: the row's cover is too small for it, so it stays an icon
    await userEvent.click(screen.getByRole('button', { name: 'List View' }))
    const [openRow] = screen.getAllByTestId('learning-row')
    expect(within(openRow).getByRole('link', { name: 'Preview Course' }).closest('.course-row-actions')).not.toBeNull()
    expect(within(openRow).getByRole('link', { name: 'Preview Course' }).getAttribute('href')).toBe('/my-learning/21/learn?from=completed')
    restore()
  }, 40000)

  it('shows the KPIs as Total, Not started, In progress, Completed, Expired, Completion', async () => {
    const { restore } = await renderApp('/my-learning', LEARNER_PRIVILEGES)
    await screen.findAllByTestId('learning-card', {}, { timeout: 8000 })
    const labels = [...document.querySelectorAll('.learning-stats .col')].map((c) => c.textContent ?? '')
    const order = ['Total', 'Not Started', 'In Progress', 'Completed', 'Expired', 'Completion']
    expect(labels).toHaveLength(order.length)
    order.forEach((label, n) => expect(labels[n]).toContain(label))
    expect(labels.some((l) => l.includes('Hours completed'))).toBe(false)
    restore()
  }, 40000)

  it('All (the default, tab=assigned) lists every course; Not started asks for tab=not_started and lists only the not started ones', async () => {
    const { restore, calls } = await renderApp('/my-learning', LEARNER_PRIVILEGES)
    await inList()
    for (const closed of document.querySelectorAll('.course-group-header[aria-expanded="false"]')) await userEvent.click(closed)
    const stats = document.querySelector('.learning-stats')?.textContent ?? ''
    const total = screen.getAllByTestId('learning-row').length
    expect(total).toBeGreaterThan(1)
    expect(stats).toContain(`Total${total}`)
    expect(calls.some((c) => c.query.includes('tab=assigned'))).toBe(true)
    await userEvent.click(screen.getByText('Not Started', { selector: '.ant-segmented-item-label, .ant-segmented-item-label *' }))
    await vi.waitFor(() => expect(calls.some((c) => c.query.includes('tab=not_started'))).toBe(true))
    await vi.waitFor(() => expect(screen.getAllByTestId('learning-row').length).toBeLessThan(total))
    for (const row of screen.getAllByTestId('learning-row')) expect(within(row).getByText('Not Started')).toBeInTheDocument()
    restore()
  }, 40000)

  it('a completed course offers its certificate and feedback as icons instead of Start', async () => {
    const { restore } = await renderApp('/my-learning?tab=completed', LEARNER_PRIVILEGES)
    const [row] = await inList()
    expect(within(row).getByText('Completed')).toBeInTheDocument()
    expect(within(row).getByRole('button', { name: 'Preview Certificate' }).textContent).toBe('')
    expect(within(row).getByRole('link', { name: 'Give Feedback' }).getAttribute('href')).toMatch(/\/feedback$/)
    expect(within(row).queryByRole('link', { name: 'Start course' })).not.toBeInTheDocument()
    expect((await inGrid()).length).toBeGreaterThan(0)
    expect(screen.getByText(/Certificate Earned/)).toBeInTheDocument()
    restore()
  }, 40000)
})
