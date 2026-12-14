import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { cleanup, configure, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { renderApp, settle } from './renderApp'
import { LEARNER_PRIVILEGES, server, url } from './server'

configure({ asyncUtilTimeout: 8000 }) // routes are lazy-loaded; the first render in a file is slow
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

type Mod = { id: number; order: number; title: string; type: string }
const TEXT_COURSE: Mod[] = [
  { id: 101, order: 1, title: 'Intro', type: 'text' },
  { id: 102, order: 2, title: 'Clip', type: 'video' },
  { id: 103, order: 3, title: 'Wrap', type: 'text' },
]

interface Opts {
  modules?: Mod[]
  resumeModuleId?: number | null
  statuses?: Record<number, 'not_started' | 'in_progress' | 'completed'>
  positions?: Record<number, number>
  completeError?: { status: number; detail: string }
  expired?: boolean
  passScore?: number | null
  /** a completed enrollment that can (true) or can no longer (false) be opened again */
  canReview?: boolean
}

/** Serves one enrollment (id 11) whose course has `modules`; records every module-progress PUT. */
function setup(o: Opts = {}) {
  const modules = o.modules ?? TEXT_COURSE
  const done = new Set<number>(Object.entries(o.statuses ?? {}).filter(([, s]) => s === 'completed').map(([id]) => Number(id)))
  const puts: { moduleId: number; body: { action: string; videoPositionSeconds?: number } }[] = []
  const contentGets: number[] = []
  const counts = { progressGets: 0 }
  const pct = () => Math.round((100 * done.size) / modules.length)

  server.use(
    http.get(url('/lms/enrollments/11'), () => HttpResponse.json({
      id: 11, courseId: 1, courseName: 'Test Course', status: o.canReview === undefined ? 'in_progress' : 'completed', progressPct: pct(), isExpired: !!o.expired,
      ...(o.canReview === undefined ? {} : { canReview: o.canReview, endDate: '2026-12-31', certificateId: 5 }),
    })),
    http.get(url('/lms/courses/1'), () => HttpResponse.json({
      id: 1, code: 'T-1', name: 'Test Course', category: 'x', level: 'Beginner', description: '', durationHours: 1,
      passScore: o.passScore === undefined ? 70 : o.passScore, hasScorm: false, moduleCount: modules.length, modules,
    })),
    http.get(url('/lms/enrollments/11/progress'), () => {
      counts.progressGets += 1
      return HttpResponse.json({
        progressPct: pct(),
        courseModules: modules.map((m) => ({
          moduleId: m.id, order: m.order, title: m.title, type: m.type,
          status: o.statuses?.[m.id] ?? 'not_started', videoPositionSeconds: o.positions?.[m.id] ?? null, completedAt: null,
        })),
        resumeModuleId: o.resumeModuleId === undefined ? modules[0].id : o.resumeModuleId,
      })
    }),
    http.get(url('/lms/enrollments/11/modules/:moduleId'), ({ params }) => {
      const id = Number(params.moduleId)
      contentGets.push(id)
      const m = modules.find((x) => x.id === id)!
      return HttpResponse.json({
        id, order: m.order, title: m.title, type: m.type, duration: null,
        content: `<p>Body of ${m.title}</p><script>window.__xss = 1</script>`,
        mediaUrl: m.type === 'video' ? '/course-modules/media/clip.mp4' : null,
        hasScorm: false, status: 'not_started', videoPositionSeconds: o.positions?.[id] ?? null,
      })
    }),
    http.put(url('/lms/enrollments/11/modules/:moduleId/progress'), async ({ params, request }) => {
      const moduleId = Number(params.moduleId)
      const body = (await request.json()) as { action: string; videoPositionSeconds?: number }
      puts.push({ moduleId, body })
      if (body.action === 'complete' && o.completeError) {
        return HttpResponse.json({ detail: o.completeError.detail }, { status: o.completeError.status })
      }
      if (body.action === 'complete') done.add(moduleId)
      const idx = modules.findIndex((m) => m.id === moduleId)
      return HttpResponse.json({
        moduleId,
        status: done.has(moduleId) ? 'completed' : 'in_progress',
        videoPositionSeconds: body.videoPositionSeconds ?? null,
        completedAt: done.has(moduleId) ? '2026-10-13T08:15:00Z' : null,
        enrollment: { status: 'in_progress', progressPct: pct() },
        nextModuleId: body.action === 'complete' ? (modules[idx + 1]?.id ?? null) : null,
        allModulesCompleted: done.size === modules.length,
      })
    }),
  )
  const count = (action: string, moduleId?: number) => puts.filter((p) => p.body.action === action && (moduleId == null || p.moduleId === moduleId)).length
  return { puts, contentGets, counts, count }
}

/** jsdom has no media timeline: give the element a settable position and a duration. */
function fakeVideo(video: HTMLVideoElement, start = 0) {
  let t = start
  Object.defineProperty(video, 'currentTime', { configurable: true, get: () => t, set: (v: number) => { t = v } })
  Object.defineProperty(video, 'duration', { configurable: true, get: () => 600 })
  return { set: (v: number) => { t = v } }
}

const open = async () => {
  const r = await renderApp('/my-learning/11', LEARNER_PRIVILEGES)
  return r
}

describe('course player: per-module progress', () => {
  it('sends start once per module, even under StrictMode, and renders sanitised content', async () => {
    const s = setup()
    const { restore, container } = await open()
    await screen.findByText('Body of Intro')
    await waitFor(() => expect(s.count('start', 101)).toBe(1))
    await settle()
    expect(s.count('start', 101)).toBe(1)
    expect(s.puts).toHaveLength(1)
    expect(container.querySelector('.module-html script')).toBeNull()
    restore()
  })

  it('shows a loading note, not "0 modules", until the course has loaded, then the count and the assessment', async () => {
    setup()
    let release: () => void = () => undefined
    const gate = new Promise<void>((r) => { release = r })
    server.use(http.get(url('/lms/courses/1'), async () => {
      await gate // the course arrives late
      return HttpResponse.json({
        id: 1, code: 'T-1', name: 'Test Course', category: 'x', level: 'Beginner', description: '', durationHours: 1,
        passScore: 70, hasScorm: false, moduleCount: 3, modules: TEXT_COURSE,
      })
    }))
    const { restore } = await open()
    await screen.findByText('Course Outline')
    expect(await screen.findByText('Loading course content…')).toBeInTheDocument()
    expect(screen.queryByText(/^0 modules/)).not.toBeInTheDocument()
    expect(screen.queryByText(/final assessment$/)).not.toBeInTheDocument()
    release()
    expect(await screen.findByText('3 modules + final assessment')).toBeInTheDocument()
    expect(screen.queryByText('Loading course content…')).not.toBeInTheDocument()
    restore()
  }, 30000)

  it('shows an error with a retry when the course cannot be loaded, instead of loading forever', async () => {
    setup()
    let fail = true
    server.use(http.get(url('/lms/courses/1'), () => (fail
      ? HttpResponse.json({ detail: 'Course unavailable' }, { status: 500 })
      : HttpResponse.json({
        id: 1, code: 'T-1', name: 'Test Course', category: 'x', level: 'Beginner', description: '', durationHours: 1,
        passScore: 70, hasScorm: false, moduleCount: 3, modules: TEXT_COURSE,
      }))))
    const { restore } = await open()
    await screen.findByText('We could not load this')
    expect(screen.queryByText('Loading course...')).not.toBeInTheDocument()
    fail = false
    await userEvent.click(screen.getByRole('button', { name: 'Try Again' }))
    await screen.findByText('Body of Intro')
    restore()
  })

  it('shows module durations once ("5 min", not "5 min min")', async () => {
    setup()
    server.use(http.get(url('/lms/courses/1'), () => HttpResponse.json({
      id: 1, code: 'T-1', name: 'Test Course', category: 'x', level: 'Beginner', description: '', durationHours: 1,
      passScore: 70, hasScorm: false, moduleCount: 2,
      modules: [
        { id: 101, order: 1, title: 'Intro', type: 'text', duration: '5 min' },
        { id: 102, order: 2, title: 'Clip', type: 'video', duration: 10 },
      ],
    })))
    const { restore } = await open()
    await screen.findByText('Body of Intro')
    expect(screen.getAllByText('5 min').length).toBeGreaterThan(0)
    expect(screen.getByText('10 min')).toBeInTheDocument()
    expect(screen.queryByText(/min min/)).not.toBeInTheDocument()
    restore()
  })

  it('Complete & Next completes the module, advances and updates the progress bar from the response', async () => {
    const s = setup()
    const { restore } = await open()
    await userEvent.click(await screen.findByRole('button', { name: 'Complete & Next' }))
    await waitFor(() => expect(s.count('complete', 101)).toBe(1))
    await screen.findByText('Body of Clip')
    expect(screen.getByRole('heading', { name: '2. Clip' })).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Overall Progress' })).toHaveAttribute('aria-valuenow', '33')
    await waitFor(() => expect(s.count('start', 102)).toBe(1))
    expect(s.counts.progressGets).toBe(1) // no extra GET after the save
    restore()
  })

  it('the last module offers Complete, and finishing it opens the final assessment', async () => {
    const s = setup({ resumeModuleId: 103, statuses: { 101: 'completed', 102: 'completed' } })
    const { restore } = await open()
    const btn = await screen.findByRole('button', { name: 'Complete' })
    expect(screen.queryByRole('button', { name: 'Complete & Next' })).not.toBeInTheDocument()
    await userEvent.click(btn)
    await waitFor(() => expect(s.count('complete', 103)).toBe(1))
    await waitFor(() => expect(screen.getByRole('progressbar', { name: 'Overall Progress' })).toHaveAttribute('aria-valuenow', '100'))
    restore()
  })

  it('an already completed module shows Completed and a plain Next that makes no API call', async () => {
    const s = setup({ resumeModuleId: 101, statuses: { 101: 'completed' } })
    const { restore } = await open()
    await screen.findByText('Completed', { selector: '.ant-tag' })
    await screen.findByText('Body of Intro')
    await userEvent.click(screen.getByRole('button', { name: 'Next' }))
    await screen.findByText('Body of Clip')
    expect(s.count('complete')).toBe(0)
    expect(s.count('start', 101)).toBe(0)
    restore()
  })

  it('a SCORM module is started and launched inline (no Start/Continue screen); Complete stays disabled until the SCORM is finished', async () => {
    const s = setup({ modules: [{ id: 201, order: 1, title: 'SCORM lesson', type: 'scorm' }], resumeModuleId: 201 })
    let launches = 0
    server.use(http.post(url('/lms/content/1/launch'), () => {
      launches += 1
      return HttpResponse.json({ playerUrl: 'https://player.example.test/scorm/abc', expiresIn: 900 })
    }))
    const { restore } = await open()
    const frame = await screen.findByTitle('Test Course player')
    expect(frame).toHaveAttribute('src', 'https://player.example.test/scorm/abc')
    expect(screen.queryByRole('button', { name: /(Start|Continue) course/ })).not.toBeInTheDocument()
    await settle()
    expect(screen.getByRole('button', { name: /^Complete/ })).toBeDisabled()
    await waitFor(() => expect(s.count('start', 201)).toBe(1))
    expect(launches).toBe(1) // once, even under StrictMode
    expect(s.puts).toHaveLength(1) // only the start: no complete, no save
    expect(s.contentGets).toHaveLength(0)
    restore()
  })

  it('Back to My Learning returns to the tab the course was opened from', async () => {
    setup()
    const { restore } = await renderApp('/my-learning/11?from=in_progress', LEARNER_PRIVILEGES)
    const back = await screen.findByRole('link', { name: /Back to My Learning/ })
    expect(back).toHaveAttribute('href', '/my-learning?tab=in_progress')
    restore()
  })

  it('Back to My Learning goes to Assigned when the origin is unknown or not a tab', async () => {
    setup()
    const { restore } = await renderApp('/my-learning/11?from=bogus', LEARNER_PRIVILEGES)
    const back = await screen.findByRole('link', { name: /Back to My Learning/ })
    expect(back).toHaveAttribute('href', '/my-learning')
    restore()
  })

  describe('a completed course', () => {
    const ALL_DONE = { 101: 'completed', 102: 'completed', 103: 'completed' } as const

    it('opens read-only until the end date: Prev and Next only, and nothing is recorded', async () => {
      const s = setup({ canReview: true, statuses: ALL_DONE })
      const { restore } = await open()
      await screen.findByText('Body of Intro')
      expect(screen.getByText(/Preview Mode · until 31 Dec 2026/)).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /^Complete( & Next)?$/ })).not.toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Next' }))
      await screen.findByText('Body of Clip')
      await userEvent.click(screen.getByRole('button', { name: 'Next' }))
      await screen.findByText('Body of Wrap')
      expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument()
      await settle()
      expect(s.puts).toHaveLength(0)
      restore()
    }, 30000)

    it('records nothing on a module that was never marked complete either', async () => {
      const s = setup({ canReview: true, statuses: { 101: 'completed' }, resumeModuleId: 102 })
      const { restore } = await open()
      await screen.findByText('Body of Clip')
      expect(screen.queryByRole('button', { name: /^Complete( & Next)?$/ })).not.toBeInTheDocument()
      await settle()
      expect(s.puts).toHaveLength(0)
      restore()
    }, 30000)

    it('offers the certificate from the outline', async () => {
      setup({ canReview: true, statuses: ALL_DONE })
      const { restore } = await open()
      await screen.findByText('Body of Intro')
      expect(screen.getByRole('button', { name: /^Certificate/ })).toBeInTheDocument()
      restore()
    }, 30000)

    it('after the end date says the preview has ended, keeps the certificate, and loads no content', async () => {
      const s = setup({ canReview: false, statuses: ALL_DONE })
      const { restore } = await open()
      await screen.findByText('The preview period has ended')
      expect(screen.getByText(/could be previewed until 31 Dec 2026\. Your certificate is still available\./)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Preview Certificate/ })).toBeInTheDocument()
      await settle()
      expect(s.contentGets).toHaveLength(0)
      expect(s.puts).toHaveLength(0)
      restore()
    }, 30000)
  })

  describe('final assessment', () => {
    /** Opens the player on the last module, completes it, and lands on the assessment intro. */
    const toIntro = async () => {
      const s = setup({ resumeModuleId: 103, statuses: { 101: 'completed', 102: 'completed' } })
      const r = await open()
      await userEvent.click(await screen.findByRole('button', { name: 'Complete' }))
      await screen.findByRole('button', { name: /Start Final Assessment/ })
      return { s, ...r }
    }
    /** Starts the assessment and answers each question in turn (first option each), reaching the Finish button. */
    const answerAll = async () => {
      await userEvent.click(await screen.findByRole('button', { name: /Start Final Assessment/ }))
      const form = await screen.findByRole('form', { name: 'Final Assessment' })
      for (;;) {
        const group = within(form).getByTestId('quiz-question')
        await userEvent.click(within(group).getAllByRole(within(group).queryAllByRole('radio').length ? 'radio' : 'checkbox')[0])
        const next = within(form).queryByRole('button', { name: /^Next/ })
        if (!next) break
        await userEvent.click(next)
      }
    }

    it('shows the intro before the questions', async () => {
      const { restore } = await toIntro()
      expect(screen.getByText(/All Modules Complete\./)).toBeInTheDocument()
      expect(screen.queryByText(/Attempts So Far/)).not.toBeInTheDocument()
      expect(screen.queryByText(/^Question 1 of/)).not.toBeInTheDocument()
      restore()
    })

    it('shows one question at a time, keeps answers while moving around, and confirms before submitting', async () => {
      let submits = 0
      server.use(http.post(url('/lms/enrollments/11/quiz/submit'), () => { submits += 1; return HttpResponse.json({ detail: 'unexpected' }, { status: 500 }) }))
      const { restore } = await toIntro()
      await userEvent.click(screen.getByRole('button', { name: /Start Final Assessment/ }))
      await screen.findByRole('form', { name: 'Final Assessment' })
      expect(screen.getByText(/Final Assessment . Test Course/)).toBeInTheDocument()
      expect(screen.getByText('Pass Score: 70%')).toBeInTheDocument()
      // only the first question is on the page, and it can be skipped
      expect(screen.getAllByTestId('quiz-question')).toHaveLength(1)
      expect(screen.getByText('Question 1 of 2')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Previous/ })).toBeDisabled()
      expect(screen.queryByRole('button', { name: /Finish/ })).not.toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: /^Next/ }))
      expect(screen.getByText('Question 2 of 2')).toBeInTheDocument()
      // an unanswered paper is not submitted: Finish stays disabled until every question has an answer
      expect(screen.getByRole('button', { name: /Finish/ })).toBeDisabled()
      expect(screen.getByText('Answer every question to finish (0 of 2 answered).')).toBeInTheDocument()
      await userEvent.click(screen.getAllByRole('checkbox')[0])
      expect(screen.getByRole('button', { name: /Finish/ })).toBeDisabled()
      // the number goes straight back to the skipped question
      await userEvent.click(screen.getByRole('button', { name: 'Question 1, not answered' }))
      await userEvent.click(screen.getAllByRole('radio')[0])
      expect(screen.getByRole('button', { name: 'Question 1, answered' })).toHaveAttribute('aria-current', 'step')
      await userEvent.click(screen.getByRole('button', { name: /^Next/ }))
      // the answer given on the way past is still there
      expect(screen.getAllByRole('checkbox')[0]).toBeChecked()
      expect(screen.getByText('2 of 2 answered')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /Finish/ })).toBeEnabled()
      await userEvent.click(screen.getByRole('button', { name: /Finish/ }))
      const dialog = await screen.findByRole('dialog', { name: 'Submit Final Assessment?' })
      expect(within(dialog).getByText('You have answered 2 of 2 question(s).')).toBeInTheDocument()
      expect(within(dialog).getByText(/Once submitted, you cannot change your answers/)).toBeInTheDocument()
      await userEvent.click(within(dialog).getByRole('button', { name: 'Go Back' }))
      // Go back keeps the learner on the form, answers intact, with nothing submitted
      expect(screen.getByRole('form', { name: 'Final Assessment' })).toBeInTheDocument()
      expect(submits).toBe(0)
      restore()
    }, 30000)

    it('a failed attempt shows a "Not Passed" result with the score and marks, and always offers Try again', async () => {
      server.use(http.post(url('/lms/enrollments/11/quiz/submit'), () => HttpResponse.json({
        scorePct: 40, scoredMarks: 1, totalMarks: 3, passScore: 70, passed: false, certificateId: null,
      })))
      const { restore } = await toIntro()
      await answerAll()
      await userEvent.click(screen.getByRole('button', { name: /Finish/ }))
      const dialog = await screen.findByRole('dialog', { name: 'Submit Final Assessment?' })
      await userEvent.click(within(dialog).getByRole('button', { name: 'Submit Quiz' }))
      expect(await screen.findByRole('heading', { name: 'Not Passed' })).toBeInTheDocument()
      expect(screen.getByText('Score: 40% (1 / 3 marks)')).toBeInTheDocument()
      expect(screen.getByText('Pass mark: 70%')).toBeInTheDocument()
      expect(screen.queryByText(/attempt\(s\) left|attempts are over/)).not.toBeInTheDocument()
      // no per-question review, correct answers or explanations for the learner
      expect(screen.queryByRole('form', { name: 'Final Assessment' })).not.toBeInTheDocument()
      expect(screen.queryByText(/explanation/i)).not.toBeInTheDocument()
      // attempts are not limited, so the way on is always another try
      expect(screen.queryByRole('button', { name: 'Back to Course' })).not.toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Try Again' }))
      expect(await screen.findByRole('form', { name: 'Final Assessment' })).toBeInTheDocument()
      // a fresh paper: back on the first question with nothing answered
      expect(screen.getByText('Question 1 of 2')).toBeInTheDocument()
      expect(screen.getByText('0 of 2 answered')).toBeInTheDocument()
      restore()
    }, 30000)


    it('a learner who has passed can read the questions with the correct answers, but cannot take the quiz', async () => {
      setup({ canReview: true, statuses: { 101: 'completed', 102: 'completed', 103: 'completed' } })
      server.use(http.get(url('/lms/enrollments/11/quiz'), () => HttpResponse.json({
        enrollmentId: 11, passScore: 70, passed: true,
        questions: [
          { id: 1, type: 'single choice', text: 'Which extinguisher suits an electrical fire?', options: ['Water', 'CO2', 'Foam'], marks: 1, multiple: false, correctIndices: [1], explanation: 'CO2 does not conduct electricity.' },
          { id: 2, type: 'multi choice', text: 'Select all valid exits.', options: ['Main door', 'Lift', 'Fire exit'], marks: 1, multiple: true, correctIndices: [0, 2], explanation: null },
        ],
      })))
      const { restore } = await open()
      await userEvent.click(await screen.findByRole('button', { name: /Final Assessment/ }))
      // the question number and text sit in one element ("1. Which ..."), so match on the text alone
      expect(await screen.findByText(/Which extinguisher suits an electrical fire\?/)).toBeInTheDocument()
      expect(screen.getByText(/Select all valid exits\./)).toBeInTheDocument()
      expect(screen.getByText('CO2 does not conduct electricity.')).toBeInTheDocument()
      // the correct options are marked, and nothing can be answered or submitted
      expect(screen.getAllByLabelText('Correct Answer')).toHaveLength(3)
      expect(screen.queryByRole('button', { name: /Start Final Assessment|Finish|Submit Quiz/ })).not.toBeInTheDocument()
      restore()
    }, 30000)

    it('a pass lands on the Completed tab and opens the certificate', async () => {
      server.use(http.post(url('/lms/enrollments/11/quiz/submit'), () => HttpResponse.json({
        scorePct: 100, scoredMarks: 3, totalMarks: 3, passScore: 70, passed: true, certificateId: 5,
      })))
      const { restore } = await toIntro()
      await answerAll()
      await userEvent.click(screen.getByRole('button', { name: /Finish/ }))
      const dialog = await screen.findByRole('dialog', { name: 'Submit Final Assessment?' })
      await userEvent.click(within(dialog).getByRole('button', { name: 'Submit Quiz' }))
      await screen.findByRole('dialog', { name: /^Certificate/ })
      // the certificate can open before the tiles behind it have loaded
      expect(within(await screen.findByRole('group', { name: 'Course Status' })).getByRole('button', { name: /^Completed/ })).toHaveAttribute('aria-pressed', 'true')
      restore()
    }, 30000)
  })

  it('a video resumes at the saved position and pausing saves the new position', async () => {
    const s = setup({ resumeModuleId: 102, positions: { 102: 125 }, statuses: { 101: 'completed' } })
    const { restore, container } = await open()
    await screen.findByText('Body of Clip')
    const video = await waitFor(() => {
      const v = container.querySelector('video')
      expect(v).not.toBeNull()
      return v as HTMLVideoElement
    })
    const clock = fakeVideo(video)
    expect(video.getAttribute('src')).toMatch(/\/course-modules\/media\/clip\.mp4$/)
    fireEvent.loadedMetadata(video)
    expect(video.currentTime).toBe(125)

    clock.set(180.7)
    fireEvent.pause(video)
    await waitFor(() => expect(s.puts.some((p) => p.body.action === 'save' && p.body.videoPositionSeconds === 180)).toBe(true))
    // pause again at the same second: unchanged position is not re-sent
    fireEvent.pause(video)
    await settle()
    expect(s.count('save')).toBe(1)
    restore()
  })

  it('saves the video position when the player is left without pausing', async () => {
    const s = setup({ resumeModuleId: 102, statuses: { 101: 'completed' } })
    const { restore, container } = await open()
    await screen.findByText('Body of Clip')
    const video = await waitFor(() => {
      const v = container.querySelector('video')
      expect(v).not.toBeNull()
      return v as HTMLVideoElement
    })
    const clock = fakeVideo(video)
    fireEvent.loadedMetadata(video)
    clock.set(200.4)
    expect(s.count('save')).toBe(0)
    cleanup() // unmounts the page, like clicking "Back to My Learning"
    await waitFor(() => expect(s.puts.some((p) => p.body.action === 'save' && p.body.videoPositionSeconds === 200)).toBe(true))
    restore()
  })

  it('does not refresh progress when the tab becomes visible again (no polling)', async () => {
    const s = setup()
    const { restore } = await open()
    await screen.findByText('Body of Intro')
    await settle()
    expect(s.counts.progressGets).toBe(1)
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
    document.dispatchEvent(new Event('visibilitychange'))
    await settle()
    expect(s.counts.progressGets).toBe(1)
    restore()
  })

  it('shows the server message when completing fails with 409', async () => {
    const s = setup({ completeError: { status: 409, detail: 'SCORM modules are completed by the content itself' } })
    const { restore } = await open()
    await userEvent.click(await screen.findByRole('button', { name: 'Complete & Next' }))
    await screen.findByText('SCORM modules are completed by the content itself')
    expect(s.count('complete')).toBe(1)
    // the learner stays on the module and can retry (regex: antd keeps a leaving spinner icon in the name under jsdom)
    await waitFor(() => expect(screen.getByRole('button', { name: /Complete & Next/ })).toBeEnabled())
    restore()
  })

  it('shows the expired state when the server answers 403', async () => {
    setup({ completeError: { status: 403, detail: 'This enrollment has expired.' } })
    const { restore } = await open()
    await userEvent.click(await screen.findByRole('button', { name: 'Complete & Next' }))
    await screen.findByText('This course has expired')
    restore()
  })

  it('outline marks completed and in-progress modules', async () => {
    setup({ resumeModuleId: 102, statuses: { 101: 'completed', 102: 'in_progress' } })
    const { restore } = await open()
    const outline = await screen.findByRole('list', { name: 'Course Modules' })
    await within(outline).findByLabelText('Completed')
    expect(within(outline).getByLabelText('In Progress')).toBeInTheDocument()
    restore()
  })

  describe('full screen view', () => {
    const openFull = () => renderApp('/my-learning/11/learn?from=in_progress', LEARNER_PRIVILEGES)

    it('shows the module name beside the course name, with Prev and one Complete & Next button, and no outline', async () => {
      setup()
      const { restore } = await openFull()
      await screen.findByText('Body of Intro')
      expect(screen.getByRole('heading', { name: 'Intro' })).toBeInTheDocument() // no serial number: the sub line has Module x of n
      expect(screen.getByText('Module 1 of 3')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /^Prev/ })).toBeDisabled()
      expect(screen.getByRole('button', { name: 'Complete & Next' })).toBeEnabled()
      expect(screen.getAllByRole('button', { name: /Next/ })).toHaveLength(1) // only Complete & Next, no separate Next
      expect(screen.queryByRole('list', { name: 'Course Modules' })).not.toBeInTheDocument()
      restore()
    })

    it('shows loading, with no counts or percentage, until the course and progress have loaded', async () => {
      setup()
      let release: () => void = () => undefined
      const gate = new Promise<void>((r) => { release = r })
      server.use(http.get(url('/lms/courses/1'), async () => {
        await gate
        return HttpResponse.json({
          id: 1, code: 'T-1', name: 'Test Course', category: 'x', level: 'Beginner', description: '', durationHours: 1,
          passScore: 70, hasScorm: false, moduleCount: 3, modules: TEXT_COURSE,
        })
      }))
      const { restore } = await openFull()
      await screen.findByText('Loading…')
      expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
      expect(screen.queryByText(/Module \d+ of/)).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /Complete/ })).not.toBeInTheDocument()
      release()
      expect(await screen.findByText('Module 1 of 3')).toBeInTheDocument()
      expect(screen.getByRole('progressbar', { name: 'Overall Progress' })).toBeInTheDocument()
      restore()
    }, 30000)

    it('Complete & Next completes the module and moves on; Prev then offers just Next', async () => {
      const s = setup()
      const { restore } = await openFull()
      await screen.findByText('Body of Intro')
      await userEvent.click(screen.getByRole('button', { name: 'Complete & Next' }))
      await screen.findByText('Module 2 of 3')
      expect(s.count('complete', 101)).toBe(1)
      await userEvent.click(screen.getByRole('button', { name: /^Prev/ }))
      await screen.findByText('Module 1 of 3')
      const next = await screen.findByRole('button', { name: /Next/ }, { timeout: 5000 })
      expect(screen.queryByRole('button', { name: /Complete/ })).not.toBeInTheDocument()
      await userEvent.click(next)
      await screen.findByText('Module 2 of 3')
      expect(s.count('complete')).toBe(1)
      restore()
    }, 30000)

    it('completing the last module hands over to the normal view, where the final assessment opens', async () => {
      setup({ resumeModuleId: 103, statuses: { 101: 'completed', 102: 'completed' } })
      const { restore } = await openFull()
      await userEvent.click(await screen.findByRole('button', { name: 'Complete' }))
      // the full-screen view is for modules only: the assessment intro is in the outline view
      await screen.findByRole('button', { name: /Start Final Assessment/ }, { timeout: 8000 })
      expect(screen.getByRole('list', { name: 'Course Modules' })).toBeInTheDocument()
      expect(screen.queryByRole('region', { name: 'Full Screen Course View' })).not.toBeInTheDocument()
      // and the Full screen view link is hidden while the assessment is open
      expect(screen.queryByRole('link', { name: /Full Screen View/ })).not.toBeInTheDocument()
      restore()
    }, 30000)

    it('the close button explains it and returns to the course page it came from', async () => {
      setup()
      const { restore } = await openFull()
      await screen.findByText('Body of Intro')
      const close = screen.getByRole('button', { name: 'Close Full Screen Preview' })
      await userEvent.hover(close)
      expect(await screen.findByText('Close Full Screen Preview')).toBeInTheDocument()
      await userEvent.click(close)
      expect(await screen.findByRole('list', { name: 'Course Modules' })).toBeInTheDocument()
      expect(screen.getByRole('link', { name: /Back to My Learning/ })).toHaveAttribute('href', '/my-learning?tab=in_progress')
      expect(screen.getByRole('link', { name: /Full Screen View/ })).toHaveAttribute('href', '/my-learning/11/learn?from=in_progress')
      restore()
    })
  })
})
