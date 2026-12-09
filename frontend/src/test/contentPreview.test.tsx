import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { App as AntApp, ConfigProvider } from 'antd'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setAccessToken } from '../api/client'
import type { CourseDetail } from '../api/types'
import { ContentCoursePreview } from '../features/learning-management/ContentCoursePreview'
import { server, url } from './server'

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
beforeEach(() => setAccessToken('test-token'))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

const course = {
  id: 1, code: 'T-1', name: 'Safety', category: 'x', level: 'Beginner', description: '', durationHours: 1,
  passScore: null, hasScorm: true, moduleCount: 2,
  modules: [
    { id: 201, order: 1, title: 'Module A', type: 'scorm', hasScorm: true },
    { id: 202, order: 2, title: 'Module B', type: 'scorm', hasScorm: true },
  ],
} as unknown as CourseDetail

describe('LMS Content preview: SCORM launch', () => {
  it('does not show module A\'s player after the admin moved on to module B', async () => {
    server.use(http.post(url('/lms/content/1/preview'), async ({ request }) => {
      const { moduleId } = (await request.json()) as { moduleId: number }
      if (moduleId === 201) {
        await new Promise((r) => setTimeout(r, 500)) // A answers late
        return HttpResponse.json({ playerUrl: '/player/module-a' })
      }
      return HttpResponse.json({ playerUrl: '/player/module-b' })
    }))
    const { container } = render(
      <ConfigProvider><AntApp><ContentCoursePreview course={course} onClose={() => undefined} /></AntApp></ConfigProvider>,
    )
    const outline = within(await screen.findByRole('navigation', { name: 'Course Outline' }))
    await userEvent.click(outline.getByRole('button', { name: 'Module A' }))
    await userEvent.click(outline.getByRole('button', { name: 'Module B' }))
    await waitFor(() => expect(document.querySelector('iframe')?.getAttribute('src')).toMatch(/\/player\/module-b$/))
    // let A's slow response arrive: it must not replace B's player
    await new Promise((r) => setTimeout(r, 800))
    expect(document.querySelector('iframe')?.getAttribute('src')).toMatch(/\/player\/module-b$/)
    expect(container.ownerDocument.querySelectorAll('iframe')).toHaveLength(1)
  })
})

describe('LMS Content preview: quiz', () => {
  it('shows every question as a read-only form with the correct options marked and the explanation', async () => {
    server.use(http.get(url('/lms/content/courses/1/quiz'), () => HttpResponse.json([
      {
        id: 1, type: 'single choice', category: 'Final Assessment', text: 'Which colour is a safety exit sign?',
        options: ['Red', 'Green', 'Blue'], correctIndex: 1, correctIndices: [1], marks: 1, explanation: 'Exit signs are green.',
      },
      {
        id: 2, type: 'multi choice', category: 'Final Assessment', text: 'Select all valid exits.',
        options: ['Door', 'Window', 'Fire exit', 'Lift'], correctIndex: 0, correctIndices: [0, 2, 3], marks: 2, explanation: '',
      },
    ])))
    const quizCourse = { ...course, passScore: 70, hasFinalAssessment: true } as unknown as CourseDetail
    render(<ConfigProvider><AntApp><ContentCoursePreview course={quizCourse} onClose={() => undefined} /></AntApp></ConfigProvider>)
    await userEvent.click(await screen.findByRole('button', { name: 'Final Certification Quiz' }))

    // every question at once, the correct options marked, with the explanation
    const cardOf = async (text: string) => within((await screen.findByText(text)).closest('.rounded-3') as HTMLElement)
    const single = await cardOf('Which colour is a safety exit sign?')
    expect(single.getAllByLabelText('Correct Answer')).toHaveLength(1)
    expect(single.getByText('Green')).toBeInTheDocument()
    expect(single.getByText('Exit signs are green.')).toBeInTheDocument()
    expect(single.queryByRole('radio')).not.toBeInTheDocument() // read only: nothing to answer

    // three correct options of a multi-choice question are all marked (not just one)
    const multi = await cardOf('Select all valid exits.')
    expect(multi.getAllByLabelText('Correct Answer')).toHaveLength(3)
  })
})
