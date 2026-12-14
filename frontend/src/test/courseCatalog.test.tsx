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
    for (const text of ['Priya Sharma', 'Self-paced', 'English', 'B1', 'B2', 'G3', '#fire', '4.5', '12 learners', 'Enrolled']) {
      expect(safety.getByText(text)).toBeInTheDocument()
    }
    expect(safety.getByRole('link', { name: 'Go to Course' })).toHaveAttribute('href', '/my-learning/1')
    expect(card('POSH Awareness').getByText('Open for Enrollment')).toBeInTheDocument()
    expect(card('Information Security').getByText('Enrollment Closed')).toBeInTheDocument()
    expect(card('POSH Awareness').getByText('No ratings yet')).toBeInTheDocument()
    expect(card('POSH Awareness').queryByRole('link', { name: 'Go to Course' })).not.toBeInTheDocument()
    restore()
  })

  it('takes its filters from the URL, searches as you type, sorts, and clears every filter at once', async () => {
    const { calls, restore } = await renderApp('/course-catalog?band=B10', LEARNER_PRIVILEGES)
    await waitFor(() => expect(cardNames()).toEqual(['Information Security']))
    expect(searches(calls).at(-1)?.get('band')).toBe('B10')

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

  it('sends the difficulty, duration, delivery mode and language filters', async () => {
    const { calls, restore } = await renderApp('/course-catalog?level=Foundation&language=English', LEARNER_PRIVILEGES)
    await waitFor(() => expect(searches(calls).at(-1)?.get('level')).toBe('Foundation'))
    expect(searches(calls).at(-1)?.get('language')).toBe('English')
    expect(screen.getByRole('combobox', { name: 'Difficulty Level' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Language' })).toBeInTheDocument()

    await pickOption(screen.getByRole('combobox', { name: 'Delivery Mode' }), 'Blended')
    await waitFor(() => expect(searches(calls).at(-1)?.get('deliveryMode')).toBe('Blended'))
    await pickOption(screen.getByRole('combobox', { name: 'Duration' }), '1 to 3 hours')
    await waitFor(() => expect(searches(calls).at(-1)?.get('minHours')).toBe('1.01'))
    expect(searches(calls).at(-1)?.get('maxHours')).toBe('3')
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
  it('sends the instructor, delivery mode, language, keywords, bands, grades and a closed enrollment on create', async () => {
    let body: Record<string, unknown> | undefined
    server.use(http.post(url('/lms/authoring/courses'), async ({ request }) => { body = (await request.clone().json()) as Record<string, unknown> }))
    const { restore } = await renderApp('/course-content', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: 'New Course' }))
    const dialog = within(await screen.findByRole('dialog'))
    await userEvent.type(dialog.getByRole('textbox', { name: /^Title/ }), 'Fire Drill')
    await userEvent.type(dialog.getByRole('textbox', { name: /^Course Code/ }), 'FD-1')
    await pickOption(dialog.getByRole('combobox', { name: 'Category' }), 'Organization-wide')
    await userEvent.click(dialog.getByRole('combobox', { name: 'Certificate Template' }))
    await userEvent.click(await screen.findByTitle('Compliance Training'))

    await pickOption(dialog.getByRole('combobox', { name: 'Difficulty Level' }), 'Foundation')
    await pickOption(dialog.getByRole('combobox', { name: 'Delivery Mode' }), 'Blended')
    await userEvent.type(dialog.getByRole('textbox', { name: /^Instructor Name/ }), '  Anu   Rao ')
    await userEvent.type(dialog.getByRole('combobox', { name: 'Language' }), 'Telugu')
    await userEvent.type(dialog.getByRole('combobox', { name: 'Keywords' }), 'fire,drill,FIRE,')
    await userEvent.type(dialog.getByRole('combobox', { name: 'Bands' }), 'B1,')
    await userEvent.type(dialog.getByRole('combobox', { name: 'Grades' }), 'G2,G3,')
    await userEvent.click(dialog.getByRole('checkbox', { name: /Open for Enrollment/ }))

    await userEvent.click(dialog.getByRole('button', { name: 'Create Course' }))
    await waitFor(() => expect(body).toBeTruthy())
    expect(body).toMatchObject({
      level: 'Foundation', deliveryMode: 'Blended', instructorName: 'Anu Rao', language: 'Telugu', keywords: ['fire', 'drill'],
      bands: ['B1'], grades: ['G2', 'G3'], enrollmentOpen: false,
    })
    restore()
  })

  it('refuses a band with characters the catalog cannot filter on', async () => {
    const { restore } = await renderApp('/course-content', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: 'New Course' }))
    const dialog = within(await screen.findByRole('dialog'))
    await userEvent.type(dialog.getByRole('combobox', { name: 'Bands' }), 'B1;B2{enter}')
    await userEvent.click(dialog.getByRole('button', { name: 'Create Course' }))
    expect(await dialog.findByText(/a band may only use letters, numbers, spaces/)).toBeInTheDocument()
    restore()
  })
})
