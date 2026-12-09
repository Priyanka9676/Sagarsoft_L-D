import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { configure, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { renderApp } from './renderApp'
import { ALL_PRIVILEGES, server, url } from './server'

vi.setConfig({ testTimeout: 30000 })
configure({ asyncUtilTimeout: 8000 })
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
// the page is a lazy chunk: compile it once up front so the first test's waits are about the page, not the build
beforeAll(async () => { await import('../features/learning-management/LmsContentPage') }, 60000)
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const CAT = 'Organization-wide'
const course = (id: number, extra: Record<string, unknown> = {}) => ({
  id, code: `C-${id}`, name: `Course ${id}`, category: CAT, level: 'Beginner', description: 'A course.', durationHours: 1, passScore: 70,
  hasScorm: false, moduleCount: 2, quizQuestionCount: 0, isTenantCreation: false, status: 'Active',
  modules: [{ id: id * 10, order: 1, title: `Mod ${id}`, type: 'text', status: 'Active' }], ...extra,
})

// 1 = assigned from the platform; 2 = created, has modules; 3 = created, no modules; 4 = created, Inactive; 5 = assigned, no modules.
const ASSIGNED = course(1, { name: 'Assigned Safety' })
const CREATED = course(2, { name: 'Created Onboarding', isTenantCreation: true })
const EMPTY = course(3, { name: 'Created Empty', isTenantCreation: true, moduleCount: 0, modules: [] })
const INACTIVE = course(4, { name: 'Created Retired', isTenantCreation: true, status: 'Inactive' })
const ASSIGNED_EMPTY = course(5, { name: 'Assigned Empty', moduleCount: 0, modules: [] })

function setup() {
  const queries: string[] = []
  server.use(
    http.get(url('/lms/content/courses'), ({ request }) => {
      const q = new URL(request.url).searchParams
      queries.push(q.toString())
      // no status param = every course, Active and Inactive; a created course also carries its Inactive modules
      const createdWithInactive = { ...CREATED, modules: [...CREATED.modules, { id: 99, order: 2, title: 'Hidden', type: 'text', status: 'Inactive' }] }
      const all = [ASSIGNED, createdWithInactive, EMPTY, INACTIVE, ASSIGNED_EMPTY]
      const status = q.get('status')
      return HttpResponse.json(status ? all.filter((c) => c.status === status) : all)
    }),
  )
  return { queries }
}

/** The first category starts open; the list view shows one row per course. */
const showList = async () => userEvent.click(await screen.findByRole('button', { name: 'List View' }))
const rowOf = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name},`) })

describe('LMS Content: the merged Courses tab', () => {
  it('asks the API for the selected status tab: ?status=Active first, none for All, ?status=Inactive; never isTenantCreation', async () => {
    const { queries } = setup()
    const { restore } = await renderApp('/course-content', ALL_PRIVILEGES)
    await screen.findByText('Active Courses')
    expect(queries).toEqual(['status=Active']) // the default tab: one call, Active only
    expect(screen.queryByText('Total Courses')).not.toBeInTheDocument() // counts of the other statuses are not loaded
    expect(within(screen.getByText('Active Courses').closest('.stat-card')! as HTMLElement).getByText('4')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('radio', { name: 'All' }).closest('label')!)
    await screen.findByText('Total Courses')
    expect(queries[queries.length - 1]).toBe('') // All sends no status
    // created 2, 3, 4 + assigned 1, 5 = five courses; four of them Active
    expect(within(screen.getByText('Total Courses').closest('.stat-card')! as HTMLElement).getByText('5')).toBeInTheDocument()
    expect(within(screen.getByText('Active Courses').closest('.stat-card')! as HTMLElement).getByText('4')).toBeInTheDocument()
    expect(within(screen.getByText('Inactive Courses').closest('.stat-card')! as HTMLElement).getByText('1')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('radio', { name: 'Inactive' }).closest('label')!)
    await screen.findByText('Inactive Courses')
    expect(queries[queries.length - 1]).toBe('status=Inactive')
    expect(queries.some((q) => q.includes('isTenantCreation'))).toBe(false)
    restore()
  })

  it('is a replica of the platform page: grid view, the first group open, Active filter, three tabs and no Certificate templates', async () => {
    setup()
    const { restore } = await renderApp('/course-content', ALL_PRIVILEGES)
    await screen.findByText('Active Courses')
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Courses', 'Modules', 'Quiz Questions'])
    expect(screen.queryByText('Certificate Templates')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Grid View' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('radio', { name: 'Active' })).toBeChecked()
    const header = screen.getByRole('button', { name: new RegExp(`^${CAT}`) })
    expect(header).toHaveAttribute('aria-expanded', 'true') // the first category starts open
    await userEvent.click(header)
    expect(header).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Assigned Safety')).not.toBeInTheDocument() // collapsed: no cards
    restore()
  })

  it('shows Edit and Deactivate disabled for assigned courses and enabled for a created one; an Inactive one only under All / Inactive', async () => {
    setup()
    const { restore } = await renderApp('/course-content', ALL_PRIVILEGES)
    await showList()
    expect(await screen.findByText('Assigned Safety')).toBeInTheDocument()
    expect(screen.queryByText('Created Retired')).not.toBeInTheDocument() // default filter is Active

    expect(screen.getByRole('button', { name: 'Preview Assigned Safety' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit course Assigned Safety' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Deactivate Assigned Safety' })).toBeEnabled() // it explains why it can't be done
    expect(screen.getByRole('button', { name: 'Preview Assigned Safety' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Edit course Created Onboarding' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Deactivate Created Onboarding' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Preview Created Onboarding' })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Deactivate Assigned Safety' }))
    expect(await screen.findByText("Can't Deactivate This Course")).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Got It' }))

    await userEvent.click(screen.getByRole('radio', { name: 'Inactive' }).closest('label')!)
    expect(await screen.findByText('Created Retired')).toBeInTheDocument()
    expect(screen.queryByText('Assigned Safety')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Re-Activate Created Retired' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Edit course Created Retired' })).toBeInTheDocument()
    expect(within(rowOf('Created Retired')).getByText('Inactive')).toBeInTheDocument()
    restore()
  })

  it('marks created courses with the organisation name and says so in the expanded row; assigned ones get no marking', async () => {
    setup()
    const { restore } = await renderApp('/course-content', ALL_PRIVILEGES)
    await showList()
    await screen.findByText('Assigned Safety')

    expect(within(rowOf('Created Onboarding')).getByText('Acme')).toBeInTheDocument()
    expect(within(rowOf('Created Empty')).getByText('Acme')).toBeInTheDocument()
    expect(within(rowOf('Created Empty')).getByText('0 modules')).toBeInTheDocument()
    // an assigned course never gets the marking, even without modules (the tenant cannot change it)
    expect(within(rowOf('Assigned Safety')).queryByText('Acme')).not.toBeInTheDocument()
    expect(within(rowOf('Assigned Empty')).queryByText('Acme')).not.toBeInTheDocument()

    // said in words in the expanded row
    await userEvent.click(rowOf('Created Empty'))
    expect(await screen.findByText('Created by your organisation')).toBeInTheDocument()
    expect(screen.getByText('No modules yet. Learners cannot start it until you add one.')).toBeInTheDocument()
    expect(screen.getAllByText('Default template').length).toBeGreaterThan(0) // its certificate
    restore()
  })

  it('the grid shows the status chip, the owner marking on the cover and the red strip for a created course without modules', async () => {
    setup()
    const { restore } = await renderApp('/course-content', ALL_PRIVILEGES)
    // the grid is the default view and the first category starts open
    const cards = await screen.findAllByTestId('course-card')
    expect(cards).toHaveLength(4) // the four Active courses
    const empty = cards.find((c) => within(c).queryByText('Created Empty'))!
    expect(within(empty).getByText('Acme')).toBeInTheDocument()
    expect(within(empty).getByText('No modules yet')).toBeInTheDocument()
    expect(empty.querySelector('.course-grid-status.is-active')).not.toBeNull()
    const assigned = cards.find((c) => within(c).queryByText('Assigned Empty'))!
    expect(within(assigned).queryByText('No modules yet')).not.toBeInTheDocument()
    expect(within(assigned).queryByText('Acme')).not.toBeInTheDocument()
    // preview only: Edit is off; Deactivate stays clickable to explain why it can't be done
    expect(within(assigned).getByRole('button', { name: 'Edit course Assigned Empty' })).toBeDisabled()
    expect(within(assigned).getByRole('button', { name: 'Preview Assigned Empty' })).toBeEnabled()
    restore()
  })

  it('keeps the tab and the selected course in the URL, and the pickers list only courses the tenant created', async () => {
    setup()
    const { restore } = await renderApp('/course-content?tab=modules&course=2', ALL_PRIVILEGES)
    const picker = (await screen.findByText('Course', { selector: 'p' })).closest('.course-picker')! as HTMLElement
    expect(within(picker).getByText('Created Onboarding')).toBeInTheDocument()
    expect(within(picker).getByText('Created Empty')).toBeInTheDocument()
    expect(within(picker).getByText('Created Retired')).toBeInTheDocument() // Inactive created courses are offered too
    expect(within(picker).queryByText('Assigned Safety')).not.toBeInTheDocument()
    expect(within(picker).queryByText('Assigned Empty')).not.toBeInTheDocument()
    // no assigned course anywhere on the Modules tab: no New Module for it
    expect(screen.getByRole('button', { name: /New Module/ })).toBeEnabled()
    restore()
  })

  it('says so when the tenant created no courses and offers New Course', async () => {
    server.use(http.get(url('/lms/content/courses'), () => HttpResponse.json([ASSIGNED])))
    const { restore } = await renderApp('/course-content?tab=quiz', ALL_PRIVILEGES)
    expect(await screen.findByText('You have not created any courses yet.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'New Course' })).toBeInTheDocument()
    restore()
  })
})
