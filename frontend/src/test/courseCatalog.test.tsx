import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { configure, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http } from 'msw'
import { renderApp, type Call } from './renderApp'
import { ALL_PRIVILEGES, LEARNER_PRIVILEGES, server, url } from './server'

vi.setConfig({ testTimeout: 30000 })
configure({ asyncUtilTimeout: 8000 })
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
// the pages are lazy chunks: compile them once up front so the waits below are about the page, not the build
beforeAll(async () => {
  await import('../features/self-service/CourseCatalogPage')
  await import('../features/learning-management/LmsContentPage')
}, 60000)
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const SEARCH = '/lms/courses/search'
const cardNames = () => screen.getAllByTestId('catalog-card').map((c) => c.querySelector('h3')?.textContent)
const card = (name: string) => within(screen.getAllByTestId('catalog-card').find((c) => c.querySelector('h3')?.textContent === name)!)
const searches = (calls: Call[]) => calls.filter((c) => c.method === 'GET' && c.path === SEARCH).map((c) => new URLSearchParams(c.query))
const pickOption = async (combo: HTMLElement, text: string) => {
  await userEvent.click(combo)
  const option = await waitFor(() => {
    const found = [...document.querySelectorAll('.ant-select-item-option')].find((e) => e.textContent === text)
    expect(found).toBeTruthy()
    return found as HTMLElement
  })
  await userEvent.click(option)
}

describe('Course Catalog', () => {
  it('is in the Self-Service menu and lists the published courses by title with their catalog details', async () => {
    const { calls, restore } = await renderApp('/course-catalog', LEARNER_PRIVILEGES)
    await screen.findAllByTestId('catalog-card')
    expect(cardNames()).toEqual(['Acme Onboarding', 'Employee Handbook', 'Information Security', 'POSH Awareness', 'Workplace Safety'])
    expect(screen.getByRole('link', { name: /Course Catalog/ })).toBeInTheDocument()
    expect(screen.getByText('5 courses')).toBeInTheDocument()
    const first = searches(calls)[0]
    expect(Object.fromEntries(first)).toEqual({ sort: 'title', order: 'asc', page: '1', pageSize: '20' })

    const safety = card('Workplace Safety')
    for (const text of ['4.5', 'Enrolled']) expect(safety.getByText(text)).toBeInTheDocument()
    expect(safety.queryByText('12 learners')).not.toBeInTheDocument() // counts are left to the details
    expect(safety.queryByText('Self-paced')).not.toBeInTheDocument() // the usual way is left to the details
    expect(safety.getByRole('link', { name: 'Go to Course' })).toHaveAttribute('href', '/my-learning/1')
    // open for enrollment is the usual case: only the other states are marked on a card
    expect(card('POSH Awareness').queryByText('Open for Enrollment')).not.toBeInTheDocument()
    expect(card('Information Security').getByText('Enrollment Closed')).toBeInTheDocument()
    expect(card('POSH Awareness').getByText('No ratings yet')).toBeInTheDocument()
    expect(card('POSH Awareness').queryByRole('link', { name: 'Go to Course' })).not.toBeInTheDocument()
    restore()
  })

  it('opens the details of a course from its card', async () => {
    const { restore } = await renderApp('/course-catalog', LEARNER_PRIVILEGES)
    await screen.findAllByTestId('catalog-card')
    // an enrolled course opens itself instead
    expect(card('Workplace Safety').queryByRole('button', { name: 'Workplace Safety' })).not.toBeInTheDocument()
    await userEvent.click(card('POSH Awareness').getByRole('button', { name: 'POSH Awareness' }))
    const panel = within(await screen.findByRole('dialog'))
    expect(panel.getByRole('heading', { name: 'POSH Awareness' })).toBeInTheDocument()
    for (const text of ['Open for Enrollment', 'No ratings yet', 'Learners']) expect(panel.getByText(text)).toBeInTheDocument()
    restore()
  })

  it('takes its filters from the URL, searches as you type, sorts, and clears every filter at once', async () => {
    const { calls, restore } = await renderApp('/course-catalog?availability=closed', LEARNER_PRIVILEGES)
    await waitFor(() => expect(cardNames()).toEqual(['Information Security']))
    expect(searches(calls).at(-1)?.get('availability')).toBe('closed')
    // courses carry no band or grade, so there is nothing to filter them by
    expect(screen.queryByRole('combobox', { name: 'Band' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Grade' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Clear All' }))
    await waitFor(() => expect(cardNames()).toHaveLength(5))

    await userEvent.type(screen.getByRole('textbox', { name: 'Search Courses' }), 'priya')
    await waitFor(() => expect(cardNames()).toEqual(['Workplace Safety']))
    expect(searches(calls).at(-1)?.get('q')).toBe('priya')
    expect(screen.getByText(/for “priya”/)).toBeInTheDocument()

    await userEvent.clear(screen.getByRole('textbox', { name: 'Search Courses' }))
    await waitFor(() => expect(cardNames()).toHaveLength(5))
    await pickOption(screen.getByRole('combobox', { name: 'Sort By' }), 'Highest Rated')
    await waitFor(() => expect(cardNames()[0]).toBe('Workplace Safety'))
    expect(Object.fromEntries(searches(calls).at(-1)!)).toMatchObject({ sort: 'rating', order: 'desc' })
    restore()
  })

  it('filters by category from the chips, and "All courses" turns them off', async () => {
    const { calls, restore } = await renderApp('/course-catalog', LEARNER_PRIVILEGES)
    await screen.findAllByTestId('catalog-card')
    const chips = within(screen.getByRole('group', { name: 'Category' }))
    const all = chips.getByRole('button', { name: 'All courses' })
    const first = (await chips.findAllByRole('button'))[1]
    await userEvent.click(first)
    await waitFor(() => expect(searches(calls).at(-1)?.get('category')).toBe(first.textContent))
    expect(first).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(all)
    await waitFor(() => expect(cardNames()).toHaveLength(5))
    expect(all).toHaveAttribute('aria-pressed', 'true')
    restore()
  })

  it('sends the enrollment filter as the API expects it', async () => {
    const { calls, restore } = await renderApp('/course-catalog', LEARNER_PRIVILEGES)
    await screen.findAllByTestId('catalog-card')
    await pickOption(screen.getByRole('combobox', { name: 'Enrollment' }), 'Closed for Enrollment')
    await waitFor(() => expect(cardNames()).toEqual(['Information Security']))
    expect(searches(calls).at(-1)?.get('availability')).toBe('closed')
    restore()
  })

  it('sends the difficulty and delivery mode filters, and offers none for duration or language', async () => {
    const { calls, restore } = await renderApp('/course-catalog?level=Foundation', LEARNER_PRIVILEGES)
    await waitFor(() => expect(searches(calls).at(-1)?.get('level')).toBe('Foundation'))
    expect(screen.getByRole('combobox', { name: 'Difficulty Level' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Language' })).not.toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Duration' })).not.toBeInTheDocument()

    await pickOption(screen.getByRole('combobox', { name: 'Delivery Mode' }), 'Blended')
    await waitFor(() => expect(searches(calls).at(-1)?.get('deliveryMode')).toBe('Blended'))
    restore()
  })

  it('says so when nothing matches, and offers to clear the filters', async () => {
    const { restore } = await renderApp('/course-catalog?q=nothing-like-this', LEARNER_PRIVILEGES)
    expect(await screen.findByText(/No courses match your search/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Clear All Filters' }))
    await waitFor(() => expect(cardNames()).toHaveLength(5))
    restore()
  })

  it('is not open to a user who can neither learn nor view course content', async () => {
    const { restore } = await renderApp('/course-catalog', ['dashboard.view'])
    await waitFor(() => expect(screen.queryByTestId('catalog-card')).not.toBeInTheDocument())
    expect(screen.queryByRole('link', { name: /Course Catalog/ })).not.toBeInTheDocument()
    restore()
  })
})

describe('course form catalog details', () => {
  it('takes at most five keywords, typed by hand with no suggestion list', async () => {
    const { restore } = await renderApp('/course-content', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: 'New Course' }))
    const dialog = within(await screen.findByRole('dialog'))
    const box = dialog.getByRole('textbox', { name: 'Keywords' })
    await userEvent.type(box, 'one{enter}two{enter}three{enter}four{enter}five{enter}')
    expect(box).toBeDisabled()
    expect(dialog.getByText('5 of 5 keywords')).toBeInTheDocument()
    await userEvent.click(dialog.getByRole('button', { name: 'Remove keyword three' }))
    expect(box).toBeEnabled()
    expect(dialog.getByText('4 of 5 keywords')).toBeInTheDocument()
    restore()
  })

  it('sends the instructor, delivery mode, language, keywords and a closed enrollment on create', async () => {
    let body: Record<string, unknown> | undefined
    server.use(http.post(url('/lms/authoring/courses'), async ({ request }) => { body = (await request.clone().json()) as Record<string, unknown> }))
    const { restore } = await renderApp('/course-content', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: 'New Course' }))
    const dialog = within(await screen.findByRole('dialog'))
    await userEvent.type(dialog.getByRole('textbox', { name: /^Title/ }), 'Fire Drill')
    await userEvent.type(dialog.getByRole('textbox', { name: /^Course Code/ }), 'FD-1')
    await pickOption(dialog.getByRole('combobox', { name: 'Category' }), 'Technical')
    await userEvent.click(dialog.getByRole('combobox', { name: 'Certificate Template' }))
    await userEvent.click(await screen.findByTitle('Compliance Training'))

    await pickOption(dialog.getByRole('combobox', { name: 'Difficulty Level' }), 'Foundation')
    await pickOption(dialog.getByRole('combobox', { name: 'Delivery Mode' }), 'Blended')
    await userEvent.type(dialog.getByRole('textbox', { name: /^Instructor Name/ }), '  Anu   Rao ')
    await userEvent.type(dialog.getByRole('combobox', { name: 'Language' }), 'Telugu')
    await userEvent.type(dialog.getByRole('textbox', { name: 'Keywords' }), 'fire,drill,FIRE,')
    await userEvent.click(dialog.getByRole('checkbox', { name: /Open for Enrollment/ }))
    expect(dialog.getByRole('status')).toHaveTextContent('All required fields are filled')

    await userEvent.click(dialog.getByRole('button', { name: 'Create Course' }))
    await waitFor(() => expect(body).toBeTruthy())
    expect(body).toMatchObject({
      level: 'Foundation', deliveryMode: 'Blended', instructorName: 'Anu Rao', language: 'Telugu', keywords: ['fire', 'drill'],
      enrollmentOpen: false,
    })
    restore()
  })

  it('refuses a keyword with characters the catalog cannot filter on', async () => {
    const { restore } = await renderApp('/course-content', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: 'New Course' }))
    const dialog = within(await screen.findByRole('dialog'))
    await userEvent.type(dialog.getByRole('textbox', { name: 'Keywords' }), 'B1;B2{enter}')
    await userEvent.click(dialog.getByRole('button', { name: 'Create Course' }))
    expect(await dialog.findByText(/a keyword may only use letters, numbers, spaces/)).toBeInTheDocument()
    restore()
  })
})
