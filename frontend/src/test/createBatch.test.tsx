import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { renderApp, settle } from './renderApp'
import { ALL_PRIVILEGES, server, url } from './server'

vi.setConfig({ testTimeout: 30000 })
configure({ asyncUtilTimeout: 8000 }) // routes are lazy-loaded; the first render in a file is slow
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const U = (id: number, name: string, extra: object = {}) => ({
  id, employeeCode: `E${id}`, name, roleCode: 'employee', department: 'Finance', location: 'Pune', isActive: true,
  alreadyAssigned: false, assignedReason: null, assignedBatchName: null, ...extra,
})
const ITEMS = [
  U(1, 'Anna Free'),
  U(2, 'Ben Enrolled', { alreadyAssigned: true, assignedReason: 'enrolled' }),
  U(3, 'Cara Pending', { alreadyAssigned: true, assignedReason: 'pending_batch', assignedBatchName: 'Q4 Safety' }),
]

interface Opts { eligibleCount?: number; assignedCount?: number; items?: object[]; conflict?: number[]; createError?: { status: number; detail: string } }

function setup(o: Opts = {}) {
  const userQueries: Record<string, string>[] = []
  const filterQueries: Record<string, string>[] = []
  const created: Record<string, unknown>[] = []
  server.use(
    http.get(url('/lms/users/filter-options'), ({ request }) => {
      const q = Object.fromEntries(new URL(request.url).searchParams)
      filterQueries.push(q)
      return HttpResponse.json({
        locations: ['Hyderabad', 'Pune'],
        departments: ['Finance', 'HR'],
        bands: ['Doer', 'Trainee'],
        grades: ['G1', 'G2'],
      })
    }),
    http.get(url('/lms/job-titles'), () => HttpResponse.json([
      { name: 'Engineer', org: 'Tech', band: 'Doer', grade: 'G2' },
      { name: 'Trainee', org: 'Support', band: 'Trainee', grade: 'G1' },
    ])),
    http.get(url('/lms/users'), ({ request }) => {
      userQueries.push(Object.fromEntries(new URL(request.url).searchParams))
      const items = o.items ?? ITEMS
      return HttpResponse.json({
        items, total: items.length, page: 1, pageSize: 30,
        eligibleCount: o.eligibleCount ?? 42, assignedCount: o.assignedCount ?? 8,
      })
    }),
    http.post(url('/lms/batches'), async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      created.push(body)
      if (o.conflict) return HttpResponse.json({ detail: 'Some learners are already assigned.', userIds: o.conflict }, { status: 409 })
      if (o.createError) return HttpResponse.json({ detail: o.createError.detail }, { status: o.createError.status })
      return HttpResponse.json({ batchId: 'b-1', addedCount: 42, skippedCount: 8 }, { status: 201 })
    }),
  )
  server.use(
    http.post(url('/lms/batches/multiple'), async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      created.push(body)
      const one = { batchId: 'b-1', addedCount: 1, skippedCount: 0 }
      return HttpResponse.json({
        batches: [{ ...one, courseId: 1, courseName: 'Workplace Safety' }],
        addedCount: 1, skippedCount: 1, skippedCourses: ['POSH Awareness'],
      }, { status: 201 })
    }),
  )
  return { userQueries, filterQueries, created }
}

const pick = async (comboName: string, optionText: string) => {
  await userEvent.click(screen.getByRole('combobox', { name: comboName }))
  const opts = await waitFor(() => {
    const found = optionRows().filter((el) => el.textContent?.includes(optionText))
    expect(found.length).toBeGreaterThan(0)
    return found
  })
  await userEvent.click(opts[0])
}

/** Opens the Create batch modal and fills the required scalar fields. */
async function openModal(withCourse = true) {
  const r = await renderApp('/lms-admin', ALL_PRIVILEGES)
  await userEvent.click(await screen.findByRole('button', { name: /Create Schedule/ }))
  const dialog = await screen.findByRole('dialog')
  await pick('Organisation', 'Tech Org') // the organisation comes first; the other filters wait for it
  if (withCourse) await pick('Course', 'Workplace Safety')
  return { ...r, dialog }
}
const createButton = () => within(screen.getByRole('dialog')).getByRole('button', { name: /^Create Batch$/ })
/** option rows of the dropdown that is currently open (closed dropdowns stay mounted) */
/** only the learner options (they carry the employee code) of the open dropdown */
const learnerRows = () => optionRows().map((el) => el.textContent ?? '').filter((t) => /\(E\d+\)/.test(t))
const optionRows = () => [...document.querySelectorAll<HTMLElement>('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option')]

describe('create batch: location -> department -> users', () => {
  it('defaults Location and Department to All and keeps the department when the location changes', async () => {
    const s = setup()
    const { restore } = await openModal(false)
    await waitFor(() => expect(s.filterQueries).toHaveLength(1))
    expect(s.filterQueries[0]).toEqual({})
    expect(screen.getByRole('combobox', { name: 'Location' }).closest('.ant-select')).toHaveTextContent('All')
    expect(screen.getByRole('combobox', { name: 'Department' }).closest('.ant-select')).toHaveTextContent('All')

    await pick('Department', 'HR') // available while location is All
    await pick('Location', 'Pune')
    await userEvent.click(screen.getByRole('combobox', { name: 'Department' }))
    await waitFor(() => expect(optionRows().find((r) => r.textContent === 'HR')).toHaveClass('ant-select-item-option-selected'))
    restore()
  })

  it('several departments at once are sent comma-separated', async () => {
    const s = setup()
    const { restore } = await openModal()
    await pick('Department', 'Finance')
    await pick('Department', 'HR')
    await waitFor(() => expect(s.userQueries.some((q) => q.department === 'Finance,HR')).toBe(true))
    restore()
  })

  it('the Category filter narrows the courses and drops a course of another category', async () => {
    setup()
    const { restore } = await openModal(false)
    await pick('Course', 'Workplace Safety')
    await pick('Category', 'Compliance')
    const course = () => screen.getByRole('combobox', { name: 'Course' })
    expect(course().closest('.ant-select')).toHaveTextContent('Select one or more courses')
    await userEvent.click(course())
    const names = () => optionRows().map((r) => r.textContent)
    await waitFor(() => expect(names()).toContain('POSH Awareness'))
    expect(names()).not.toContain('Workplace Safety')
    restore()
  }, 30000)

  it('does not list users until a course is chosen, then sends courseId and the filters', async () => {
    const s = setup()
    const { restore } = await openModal(false)
    await settle()
    expect(s.userQueries).toHaveLength(0)
    await pick('Course', 'Workplace Safety')
    await waitFor(() => expect(s.userQueries.length).toBeGreaterThan(0))
    expect(s.userQueries[0]).toMatchObject({ courseId: '1', isActive: 'true', page: '1' })
    expect(s.userQueries[0]).not.toHaveProperty('location')
    await pick('Location', 'Pune')
    await waitFor(() => expect(s.userQueries.some((q) => q.location === 'Pune' && q.courseId === '1')).toBe(true))
    restore()
  })

  it('narrows the employees by the Organisation, Band and Grade drop-downs', async () => {
    const s = setup()
    const { restore } = await openModal()
    await waitFor(() => expect(s.userQueries.length).toBeGreaterThan(0))
    expect(s.userQueries[0]).toMatchObject({ org: 'Tech' })
    expect(s.userQueries[0]).not.toHaveProperty('band')
    // only the bands the Tech organisation has
    await pick('Band', 'Doer')
    await userEvent.click(screen.getByRole('combobox', { name: 'Band' }))
    await waitFor(() => expect(optionRows().map((r) => r.textContent)).not.toContain('Trainee'))
    await pick('Grade', 'G2 · Engineer')
    await waitFor(() => expect(s.userQueries.some((q) => q.org === 'Tech' && q.band === 'Doer' && q.grade === 'G2')).toBe(true))
    // choosing another organisation drops the band it does not have
    await pick('Organisation', 'Support Org')
    await waitFor(() => expect(s.userQueries.some((q) => q.org === 'Support' && !('band' in q))).toBe(true))
    restore()
  })

  it('has no All option for Organisation and keeps the other filters off until one is chosen', async () => {
    setup()
    const r = await renderApp('/lms-admin', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: /Create Schedule/ }))
    await screen.findByRole('dialog')
    for (const n of ['Location', 'Department', 'Band', 'Grade']) expect(screen.getByRole('combobox', { name: n })).toBeDisabled()
    await userEvent.click(screen.getByRole('combobox', { name: 'Organisation' }))
    await waitFor(() => expect(optionRows().map((o) => o.textContent)).toEqual(['Tech Org', 'Support Org']))
    await userEvent.click(optionRows()[0])
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Location' })).toBeEnabled())
    // the grades depend on the band: Grade stays off until a band is picked, and clearing the bands switches it off again
    expect(screen.getByRole('combobox', { name: 'Grade' })).toBeDisabled()
    await pick('Band', 'Doer')
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Grade' })).toBeEnabled())
    r.restore()
  })

  it('disables already-assigned users, tags them, and shows the summary counts', async () => {
    setup()
    const { restore } = await openModal()
    await screen.findByText('0 will be added | 8 already assigned (skipped)')
    await userEvent.click(screen.getByRole('combobox', { name: 'Select Users' }))
    const rows = await waitFor(() => {
      const found = optionRows().filter((r) => /\(E\d+\)/.test(r.textContent ?? ''))
      expect(found).toHaveLength(3)
      return found
    })
    const byName = (n: string) => rows.find((r) => r.textContent?.includes(n))!
    expect(byName('Anna Free')).not.toHaveClass('ant-select-item-option-disabled')
    expect(byName('Ben Enrolled')).toHaveClass('ant-select-item-option-disabled')
    expect(byName('Ben Enrolled')).toHaveTextContent('Already assigned (enrolled)')
    expect(byName('Cara Pending')).toHaveClass('ant-select-item-option-disabled')
    expect(byName('Cara Pending')).toHaveTextContent('In pending batch: Q4 Safety')
    restore()
  })

  it('All employees submits the ids of the eligible employees only', async () => {
    const s = setup()
    const { restore } = await openModal()
    await userEvent.type(screen.getByLabelText('Batch Name'), 'Q4 Safety wave')
    await pick('Assign Type', 'All Employees')
    await screen.findByText(/42 employees will be added/)
    expect(screen.queryByRole('combobox', { name: 'Select Users' })).not.toBeInTheDocument()
    // dates (range picker): type both ends
    const [start, end] = screen.getAllByPlaceholderText(/Start date|End date/)
    await userEvent.type(start, '2099-01-10{enter}')
    await userEvent.type(end, '2099-01-20{enter}')
    expect(createButton()).toBeEnabled()
    await userEvent.click(createButton())
    await waitFor(() => expect(s.created).toHaveLength(1))
    // only the employees who will actually be added (Anna; the two already-assigned ones are left out)
    expect(s.created[0]).toMatchObject({ courseId: 1, name: 'Q4 Safety wave', userIds: [1] })
    expect(s.created[0]).not.toHaveProperty('location')
    expect(s.created[0]).not.toHaveProperty('excludeUserIds')
    await screen.findByText('Batch created: 42 added, 8 skipped (already assigned)')
    restore()
  })

  it('explicit picks send userIds only', async () => {
    const s = setup()
    const { restore } = await openModal()
    await userEvent.type(screen.getByLabelText('Batch Name'), 'Hand picked')
    await pick('Select Users', 'Anna Free')
    // the pill under the field (the open dropdown's own panel also counts what is picked)
    expect(document.querySelector('.batch-selected-pill')).toHaveTextContent('1 selected')
    expect(screen.getByText('1 will be added | 8 already assigned (skipped)')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /Select all eligible/ })).not.toBeInTheDocument()
    const [start, end] = screen.getAllByPlaceholderText(/Start date|End date/)
    await userEvent.type(start, '2099-01-10{enter}')
    await userEvent.type(end, '2099-01-20{enter}')
    await userEvent.click(createButton())
    await waitFor(() => expect(s.created).toHaveLength(1))
    expect(s.created[0]).toMatchObject({ userIds: [1] })
    expect(s.created[0]).not.toHaveProperty('location')
    restore()
  })

  it('several courses: asks for one batch each, without a course on the user list', async () => {
    const s = setup()
    const { restore } = await openModal()
    await pick('Course', 'POSH Awareness')
    await waitFor(() => expect(s.userQueries.some((q) => !('courseId' in q))).toBe(true))
    expect(screen.getByText('Each course gets its own batch with the same name, dates and learners.')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Batch Name'), 'Two at once')
    await pick('Assign Type', 'All Employees')
    await screen.findByText(/to each of the 2 batches/)
    const [start, end] = screen.getAllByPlaceholderText(/Start date|End date/)
    await userEvent.type(start, '2099-01-10{enter}')
    await userEvent.type(end, '2099-01-20{enter}')
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Create 2 Batches' }))
    await waitFor(() => expect(s.created).toHaveLength(1))
    expect(s.created[0]).toMatchObject({ courseIds: [1, expect.any(Number)], name: 'Two at once' })
    expect(s.created[0]).not.toHaveProperty('courseId')
    expect(s.created[0]).not.toHaveProperty('userIds') // the server picks them course by course
    await screen.findByText('1 batch created: 1 added, 1 skipped (already assigned). No batch for POSH Awareness: nobody left to add')
    restore()
  })

  it('keeps Create disabled and shows the rule when nothing can be selected', async () => {
    setup({ items: [ITEMS[1], ITEMS[2]], eligibleCount: 0, assignedCount: 2 })
    const { restore } = await openModal()
    await screen.findByText('0 will be added | 2 already assigned (skipped)')
    expect(createButton()).toBeDisabled()
    restore()
  })

  it('searches locally: typing sends no request and no q', async () => {
    const s = setup()
    const { restore } = await openModal()
    await waitFor(() => expect(s.userQueries.length).toBeGreaterThan(0))
    const before = s.userQueries.length
    await userEvent.click(screen.getByRole('combobox', { name: 'Select Users' }))
    await userEvent.type(await screen.findByLabelText('Search Learners'), 'anna')
    await settle()
    expect(s.userQueries.length).toBe(before)
    expect(s.userQueries.some((q) => 'q' in q)).toBe(false)
    // only the matching employee is left to pick
    await waitFor(() => expect(learnerRows()).toEqual([expect.stringContaining('Anna Free')]))
    restore()
  })

  it('loads every page of the scope so more than 30 employees can be picked', async () => {
    const s = setup()
    const everyone = Array.from({ length: 70 }, (_, i) => U(i + 1, `Employee ${String(i + 1).padStart(2, '0')}`))
    const pages: string[] = []
    server.use(
      http.get(url('/lms/users'), ({ request }) => {
        const q = Object.fromEntries(new URL(request.url).searchParams)
        pages.push(q.page)
        const size = Number(q.pageSize)
        const start = (Number(q.page) - 1) * size
        return HttpResponse.json({
          items: everyone.slice(start, start + size), total: everyone.length, page: Number(q.page), pageSize: size,
          eligibleCount: 70, assignedCount: 0,
        })
      }),
    )
    const { restore } = await openModal()
    await waitFor(() => expect([...pages].sort()).toEqual(['1', '2', '3']))
    await userEvent.click(screen.getByRole('combobox', { name: 'Select Users' }))
    await userEvent.type(await screen.findByLabelText('Search Learners'), 'Employee 70')
    await waitFor(() => expect(learnerRows()).toEqual([expect.stringContaining('Employee 70')]))
    expect(s.userQueries).toHaveLength(0) // setup()'s handler was overridden
    restore()
  })

  it('lets the server resolve "All Employees" when the scope is larger than what was loaded', async () => {
    const s = setup()
    let requests = 0
    server.use(
      http.get(url('/lms/users'), ({ request }) => {
        requests += 1
        const q = Object.fromEntries(new URL(request.url).searchParams)
        const size = Number(q.pageSize)
        const start = (Number(q.page) - 1) * size
        // 6000 users in scope but the list is capped at 5000; the first 100 are already assigned, so the
        // loaded eligible ids would fit under the explicit-ids limit and silently leave ~1000 people out
        const items = Array.from({ length: size }, (_, i) =>
          U(start + i + 1, `Employee ${start + i + 1}`, start + i < 100 ? { alreadyAssigned: true, assignedReason: 'enrolled' } : {}))
        return HttpResponse.json({ items, total: 6000, page: Number(q.page), pageSize: size, eligibleCount: 5900, assignedCount: 100 })
      }),
    )
    const { restore } = await openModal()
    await userEvent.type(screen.getByLabelText('Batch Name'), 'Everyone')
    await pick('Assign Type', 'All Employees')
    await screen.findByText(/5900 employees will be added/)
    await waitFor(() => expect(requests).toBe(167)) // 5000 / 30 per page, rounded up
    await settle()
    const [start, end] = screen.getAllByPlaceholderText(/Start date|End date/)
    await userEvent.type(start, '2099-01-10{enter}')
    await userEvent.type(end, '2099-01-20{enter}')
    await userEvent.click(createButton())
    await waitFor(() => expect(s.created).toHaveLength(1))
    expect(s.created[0]).not.toHaveProperty('userIds')
    expect(s.created[0]).toHaveProperty('location')
    expect(s.created[0]).toHaveProperty('department')
    restore()
  })

  it('lists the conflicting users when the server answers 409', async () => {
    const s = setup({ conflict: [1] })
    const { restore } = await openModal()
    await userEvent.type(screen.getByLabelText('Batch Name'), 'Clash')
    await pick('Select Users', 'Anna Free')
    const [start, end] = screen.getAllByPlaceholderText(/Start date|End date/)
    await userEvent.type(start, '2099-01-10{enter}')
    await userEvent.type(end, '2099-01-20{enter}')
    await userEvent.click(createButton())
    await waitFor(() => expect(s.created).toHaveLength(1))
    await screen.findByText(/Already assigned: Anna Free \(E1\)/)
    restore()
  })
})

describe('batch approval privilege', () => {
  it('a user with batch.manage but not batch.approve sees no Approve / Reject', async () => {
    const { restore } = await renderApp('/lms-admin', ['batch.manage', 'learning.view'])
    await userEvent.click(await screen.findByRole('button', { name: 'View batch POSH Pune' }))
    await screen.findByRole('dialog')
    await screen.findAllByText('Pending Approval')
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reject' })).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: /Approvals/ })).toBeInTheDocument() // the tab follows batch.manage; only the actions need batch.approve
    restore()
  })

  it('with batch.approve the same pending batch shows Approve and Reject', async () => {
    const { restore } = await renderApp('/lms-admin', ['batch.manage', 'batch.approve', 'learning.view'])
    await userEvent.click(await screen.findByRole('button', { name: 'View batch POSH Pune' }))
    await screen.findByRole('button', { name: 'Approve' })
    expect(screen.getByRole('button', { name: 'Reject' })).toBeInTheDocument()
    restore()
  })
})
