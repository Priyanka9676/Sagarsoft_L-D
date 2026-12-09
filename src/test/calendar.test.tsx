import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App as AntApp } from 'antd'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import * as api from '../api/calendar'
import { listBatches, listCourses } from '../api/learning'
import type { CalendarEvent, Me } from '../api/types'
import CalendarPage from '../features/calendar/CalendarPage'
import { layoutDay, onDay, place, rangeFor, shift, timeText } from '../features/calendar/calendarModel'
import { dayjs, fromPicker, toPicker } from '../features/calendar/zone'

vi.mock('../api/calendar', () => ({
  listCalendarEvents: vi.fn(),
  getCalendarEvent: vi.fn(),
  createCalendarEvent: vi.fn(),
  updateCalendarEvent: vi.fn(),
  cancelCalendarEvent: vi.fn(),
}))
vi.mock('../api/learning', () => ({ listCourses: vi.fn(), listBatches: vi.fn() }))

const auth = vi.hoisted(() => ({ privileges: [] as string[], timeZone: 'America/New_York' as string | null }))
vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({
    has: (p: string) => auth.privileges.includes(p),
    user: {
      id: 1, name: 'Ada', role: 'admin', privileges: auth.privileges, timeZone: auth.timeZone,
      tenant: { id: 1, code: 'acme', name: 'Acme', timeZone: 'Asia/Kolkata' },
    } as Me,
  }),
}))
const m = vi.mocked(api)

const NY = 'America/New_York'
const IST = 'Asia/Kolkata'
const tomorrow = () => dayjs().tz(NY).add(1, 'day').format('YYYY-MM-DD')
const at = (day: string, time: string, zone = NY) => dayjs.tz(`${day}T${time}`, zone).toISOString().replace('.000Z', 'Z')

const event = (over: Partial<CalendarEvent> = {}): CalendarEvent => ({
  key: 'event-7', source: 'event', id: 7, eventType: 'live_class', title: 'Fire drill walkthrough', courseId: 1,
  courseName: 'Fire Safety', batchId: null, batchName: null, allDay: false, startsAt: at(tomorrow(), '09:00'),
  endsAt: at(tomorrow(), '10:00'), status: 'scheduled', rescheduleCount: 0, meetingUrl: 'https://meet.example.com/drill',
  location: 'Room 4', createdByName: 'Ada', enrollmentId: 42, ...over,
})
const deadline = (): CalendarEvent => ({
  key: 'batch-b1', source: 'batch', eventType: 'course_deadline', title: 'Fire Safety: completion deadline', courseId: 1,
  courseName: 'Fire Safety', batchId: 'b1', batchName: 'Batch A', allDay: true, date: tomorrow(), status: 'scheduled',
  rescheduleCount: 0, learnerCount: 3,
})

function show(path = '/calendar') {
  return render(
    <AntApp>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/my-learning/:id" element={<p>Course page</p>} />
        </Routes>
      </MemoryRouter>
    </AntApp>,
  )
}
/** The open dialog with this title (antd's ids are all the same under test, so no lookup by accessible name). */
const dialogTitled = async (title: string) => (await screen.findByText(title)).closest('[role="dialog"]') as HTMLElement
const lastQuery = () => m.listCalendarEvents.mock.calls[m.listCalendarEvents.mock.calls.length - 1][0]

beforeEach(() => {
  vi.clearAllMocks()
  auth.privileges = ['learning.view']
  auth.timeZone = NY
  m.listCalendarEvents.mockResolvedValue({ items: [event(), deadline()], timeZone: NY })
  vi.mocked(listCourses).mockResolvedValue([{ id: 1, name: 'Fire Safety' }] as never)
  vi.mocked(listBatches).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 30 } as never)
})

// ------------------------------------------------------------------------------------------------ model
describe('calendar model', () => {
  it('shows six Monday-first weeks for a month, and asks for them as midnight to midnight in the zone', () => {
    const r = rangeFor('month', '2026-12-17', IST)
    expect(r.days).toHaveLength(42)
    expect(r.days[0]).toBe('2026-11-30') // the Monday before 1 December
    expect(r.title).toBe('December 2026')
    expect(r.start).toBe('2026-11-29T18:30:00.000Z') // midnight in India
    expect(rangeFor('week', '2026-12-17', NY).days).toEqual(
      ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'],
    )
    expect(rangeFor('day', '2026-12-17', NY).start).toBe('2026-12-17T05:00:00.000Z')
    expect(shift('month', '2026-12-17', 1)).toBe('2027-01-01')
    expect(shift('week', '2026-12-17', -1)).toBe('2026-12-10')
  })

  it('puts an event on the day and hour of the user’s time zone', () => {
    const ev = event({ startsAt: '2026-12-05T20:00:00Z', endsAt: '2026-12-05T21:00:00Z' })
    const inIndia = place([ev], IST)
    expect(onDay(inIndia, '2026-12-06', IST)).toHaveLength(1) // 01:30 the next morning in India
    expect(onDay(inIndia, '2026-12-05', IST)).toHaveLength(0)
    expect(timeText(inIndia[0])).toBe('01:30 – 02:30')
    const inNewYork = place([ev], NY)
    expect(onDay(inNewYork, '2026-12-05', NY)).toHaveLength(1)
    expect(timeText(inNewYork[0])).toBe('15:00 – 16:00')
  })

  it('keeps an all-day deadline on its date in every zone, and shows a deadline as its due time', () => {
    for (const zone of [IST, NY, 'Pacific/Auckland']) expect(onDay(place([deadline()], zone), tomorrow(), zone)).toHaveLength(1)
    const due = place([event({ eventType: 'assignment_deadline', startsAt: '2026-12-05T17:00:00Z', endsAt: null })], NY)[0]
    expect(timeText(due)).toBe('Due 12:00')
  })

  it('lays overlapping events side by side', () => {
    const day = '2026-12-05'
    const p = place([
      event({ key: 'a', startsAt: at(day, '09:00'), endsAt: at(day, '11:00') }),
      event({ key: 'b', startsAt: at(day, '10:00'), endsAt: at(day, '12:00') }),
      event({ key: 'c', startsAt: at(day, '14:00'), endsAt: at(day, '15:00') }),
    ], NY)
    const boxes = Object.fromEntries(layoutDay(p, day, NY).map((b) => [b.p.ev.key, b]))
    expect([boxes.a.lane, boxes.a.lanes, boxes.b.lane, boxes.b.lanes]).toEqual([0, 2, 1, 2])
    expect([boxes.c.lane, boxes.c.lanes, boxes.c.top]).toEqual([0, 1, 14 * 60])
  })

  it('reads and writes form times in the user’s zone, not the browser’s', () => {
    const picked = toPicker('2026-12-05T20:00:00Z', IST)
    expect(picked.format('YYYY-MM-DD HH:mm')).toBe('2026-12-06 01:30')
    expect(fromPicker(picked, IST)).toBe('2026-12-05T20:00:00.000Z')
  })
})

// ------------------------------------------------------------------------------------------------ page
describe('Calendar page', () => {
  it('shows a learner their events and deadlines, with no way to change them', async () => {
    show()
    expect(await screen.findByRole('button', { name: /Live Class: Fire drill walkthrough/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Course Completion Deadline: Fire Safety: completion deadline/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /New Event/ })).not.toBeInTheDocument()
    expect(lastQuery()).toMatchObject({ scope: 'mine', includeCancelled: true })
    expect(screen.getByText(/America\/New York/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Live Class: Fire drill walkthrough/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/09:00 – 10:00/)).toBeInTheDocument()
    expect(within(dialog).getByRole('link', { name: /Join online/ })).toHaveAttribute('href', 'https://meet.example.com/drill')
    expect(within(dialog).queryByRole('button', { name: /Edit or Reschedule/ })).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('link', { name: 'Open the course' }))
    expect(await screen.findByText('Course page')).toBeInTheDocument()
  })

  it('asks for a week when the week view is chosen', async () => {
    show('/calendar?date=2026-12-17')
    await screen.findByText('December 2026')
    await userEvent.click(screen.getByText('Week'))
    await waitFor(() => expect(lastQuery()).toMatchObject({ start: '2026-12-14T05:00:00.000Z', end: '2026-12-21T05:00:00.000Z' }))
    expect(screen.getByText('14 – 20 Dec 2026')).toBeInTheDocument()
  })

  it('opens the event a notification links to', async () => {
    show('/calendar?event=7')
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Fire drill walkthrough')).toBeInTheDocument()
  })

  it('marks a cancelled event and says why', async () => {
    m.listCalendarEvents.mockResolvedValue({ items: [event({ status: 'cancelled', cancelReason: 'The trainer is unwell.' })], timeZone: NY })
    show()
    await userEvent.click(await screen.findByRole('button', { name: /Fire drill walkthrough.*cancelled/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('This event was cancelled')).toBeInTheDocument()
    expect(within(dialog).getByText('The trainer is unwell.')).toBeInTheDocument()
  })

  describe('for instructors and administrators', () => {
    beforeEach(() => { auth.privileges = ['learning.view', 'calendar.manage'] })

    it('lists every event of the organisation, filtered by course', async () => {
      show('/calendar?courseId=1')
      await screen.findByRole('button', { name: /Fire drill walkthrough/ })
      expect(lastQuery()).toMatchObject({ scope: 'manage', courseId: '1' })
      await userEvent.click(screen.getByText('My calendar'))
      await waitFor(() => expect(lastQuery()).toMatchObject({ scope: 'mine' }))
    })

    it('schedules an event on the day clicked, in their own time zone', async () => {
      m.createCalendarEvent.mockResolvedValue({ event: event({ id: 8 }), notified: 12 })
      show('/calendar?courseId=1')
      await screen.findByRole('button', { name: /Fire drill walkthrough/ })
      const day = tomorrow()
      await userEvent.click(screen.getByRole('gridcell', { name: dayjs.utc(day).format('dddd D MMMM') }))
      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).getByText(/Times are in your time zone, America\/New York/)).toBeInTheDocument()
      await userEvent.type(within(dialog).getByPlaceholderText(/Fire drill walkthrough/), 'Evacuation practice')
      await userEvent.type(within(dialog).getByPlaceholderText(/Training Room 4/), 'Hall B')
      await userEvent.click(within(dialog).getByRole('button', { name: 'Schedule Event' }))
      await waitFor(() => expect(m.createCalendarEvent).toHaveBeenCalledWith({
        courseId: 1, batchId: null, eventType: 'live_class', title: 'Evacuation practice', description: null,
        location: 'Hall B', meetingUrl: null,
        startsAt: dayjs.tz(`${day}T10:00`, NY).toISOString(), endsAt: dayjs.tz(`${day}T11:00`, NY).toISOString(),
      }))
      expect(await screen.findByText('12 learners were notified.')).toBeInTheDocument()
    })

    it('saves a detail change as an update, not a reschedule', async () => {
      m.updateCalendarEvent.mockResolvedValue({ event: event({ title: 'Fire drill (updated)' }), notified: 4 })
      show()
      await userEvent.click(await screen.findByRole('button', { name: /Live Class: Fire drill walkthrough/ }))
      await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Edit or Reschedule/ }))
      const form = await dialogTitled('Edit Event')
      const title = within(form).getByDisplayValue('Fire drill walkthrough')
      await userEvent.clear(title)
      await userEvent.type(title, 'Fire drill (updated)')
      await userEvent.click(within(form).getByRole('button', { name: 'Save Changes' }))
      await waitFor(() => expect(m.updateCalendarEvent).toHaveBeenCalledWith(7, expect.objectContaining({
        title: 'Fire drill (updated)', startsAt: dayjs.utc(event().startsAt!).toISOString(), endsAt: dayjs.utc(event().endsAt!).toISOString(),
      })))
      expect(await screen.findByText('Event updated')).toBeInTheDocument()
    })

    it('cancels an event with a reason', async () => {
      m.cancelCalendarEvent.mockResolvedValue({ event: event({ status: 'cancelled' }), notified: 4 })
      show()
      await userEvent.click(await screen.findByRole('button', { name: /Live Class: Fire drill walkthrough/ }))
      await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Cancel Event/ }))
      const confirm = await dialogTitled('Cancel this event?')
      await userEvent.type(within(confirm).getByLabelText(/Reason/), 'The trainer is unwell.')
      await userEvent.click(within(confirm).getByRole('button', { name: 'Cancel Event' }))
      await waitFor(() => expect(m.cancelCalendarEvent).toHaveBeenCalledWith(7, 'The trainer is unwell.'))
      expect(await screen.findByText('4 learners were notified.')).toBeInTheDocument()
    })

    it('cannot change a batch’s completion deadline here', async () => {
      show()
      await userEvent.click(await screen.findByRole('button', { name: /Course Completion Deadline/ }))
      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).getByText(/set in Course Schedule/)).toBeInTheDocument()
      expect(within(dialog).queryByRole('button', { name: /Edit or Reschedule/ })).not.toBeInTheDocument()
    })
  })
})
