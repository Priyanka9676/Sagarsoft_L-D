import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { renderApp } from './renderApp'
import { ALL_PRIVILEGES, server, url } from './server'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const base = { courseId: 1, courseName: 'Safety', employeeName: 'Asha', status: 'in_progress', progressPct: 50 }
const rows = [
  { ...base, id: 1, employeeName: 'Asha' },
  { ...base, id: 2, employeeName: 'Bala' },
]

describe('LMS admin Enrollments tab: no quiz attempts', () => {
  it('lists the learners without an attempts column or a Grant Attempt button', async () => {
    server.use(http.get(url('/lms/enrollments'), () => HttpResponse.json({ items: rows, total: 2, page: 1, pageSize: 15 })))
    const { restore } = await renderApp('/course-admin?tab=enrollments', ALL_PRIVILEGES)
    await screen.findByText('Asha', {}, { timeout: 5000 })
    expect(screen.getByText('Bala')).toBeInTheDocument()
    expect(screen.queryByText('Quiz Attempts')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Grant Attempt' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Grant Attempt unlocks/)).not.toBeInTheDocument()
    restore()
  }, 30000) // the first render in a file loads the lazy route chunk, which can be slow
})
