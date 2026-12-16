import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, configure, screen, waitFor, within } from '@testing-library/react'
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
const mod = (id: number, order: number, title: string, status = 'Active', type = 'text') => ({ id, order, title, type, status })
const course = (id: number, extra: Record<string, unknown> = {}) => ({
  id, code: `C-${id}`, name: `Course ${id}`, category: CAT, level: 'Beginner', deliveryMode: 'Self-paced', description: 'A course for learners.', durationHours: 2, passScore: 70,
  hasScorm: false, moduleCount: 1, quizQuestionCount: 0, isTenantCreation: true, status: 'Active', quizQuestionsPerAttempt: 'all',
  certValidMonths: 24, completionMessage: 'Well done!', learningOutcomes: ['Know things'],
  certificateId: '00000000-0000-4000-8000-000000000901', // the mock's 'Compliance Training' template
  modules: [mod(id * 10, 1, 'First'), mod(id * 10 + 1, 2, 'Second', 'Inactive', 'video')], ...extra,
})

interface Written { method: string; path: string; body: Record<string, any> }

/** Stateful course list + capture of every write. */
function setup(opts: { courses?: Record<string, any>[]; quiz?: Record<string, any>[]; fail?: Record<string, { status: number; detail: string }> } = {}) {
  const list = opts.courses ?? [course(2, { name: 'Alpha' }), course(4, { name: 'Retired', status: 'Inactive' })]
  const written: Written[] = []
  const uploads: string[] = []
  const record = (method: string) => async ({ request }: { request: Request }) => {
    const path = new URL(request.url).pathname
    const body = (await request.json()) as Record<string, any>
    written.push({ method, path, body })
    const failure = opts.fail?.[`${method} ${path}`]
    if (failure) return HttpResponse.json({ detail: failure.detail }, { status: failure.status })
    return null
  }
  server.use(
    http.get(url('/lms/content/courses'), () => HttpResponse.json(list)), // every course, Active and Inactive
    http.get(url('/lms/content/courses/:id/quiz'), () => HttpResponse.json(opts.quiz ?? [])),
    http.get(url('/lms/authoring/options'), () => HttpResponse.json({ categoryTypes: [CAT, 'Role-based'], levels: ['Foundation'], deliveryModes: ['Blended'] })),
    http.post(url('/lms/authoring/uploads/cover'), () => { uploads.push('cover'); return HttpResponse.json({ coverImage: 'cover-1.png' }) }),
    http.post(url('/lms/authoring/uploads/media'), ({ request }) => { uploads.push(`media:${new URL(request.url).searchParams.get('kind')}`); return HttpResponse.json({ media: 'media-1.mp4' }) }),
    http.post(url('/lms/authoring/courses'), async (ctx) => {
      const failed = await record('POST')(ctx)
      if (failed) return failed
      const body = written[written.length - 1].body
      const created = course(50, { name: body.name, code: body.code ?? 'GEN-50', modules: [], moduleCount: 0 })
      list.push(created)
      return HttpResponse.json({ ...created, certificateTemplate: 'Default', tenantCreatorId: 1 }, { status: 201 })
    }),
    http.put(url('/lms/authoring/courses/:id'), async (ctx) => (await record('PUT')(ctx)) ?? HttpResponse.json({ id: 2 })),
    http.post(url('/lms/authoring/courses/:id/modules'), async (ctx) => (await record('POST')(ctx)) ?? HttpResponse.json({ id: 60 }, { status: 201 })),
    http.put(url('/lms/authoring/courses/:id/modules/:mid'), async (ctx) => (await record('PUT')(ctx)) ?? HttpResponse.json({ id: 21 })),
    http.post(url('/lms/authoring/courses/:id/quiz-questions'), async (ctx) => (await record('POST')(ctx)) ?? HttpResponse.json({ id: 70 }, { status: 201 })),
    http.put(url('/lms/authoring/courses/:id/quiz-questions/:qid'), async (ctx) => (await record('PUT')(ctx)) ?? HttpResponse.json({ id: 7 })),
  )
  return { written, uploads, list }
}

const dialog = () => within(screen.getByRole('dialog'))
const pickOption = async (combo: HTMLElement, text: string) => {
  await userEvent.click(combo)
  const option = await waitFor(() => {
    const found = [...document.querySelectorAll('.ant-select-item-option')].find((e) => e.textContent === text)
    expect(found).toBeTruthy()
    return found as HTMLElement
  })
  await userEvent.click(option)
}
const PNG = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])], 'cover.png', { type: 'image/png' })
const MP4 = () => new File([new Uint8Array([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32])], 'clip.mp4', { type: 'video/mp4' })
const lastWrite = (written: Written[], method: string, re: RegExp) => [...written].reverse().find((w) => w.method === method && re.test(w.path))

describe('course form', () => {
  it('validates the fields, upper-cases the code, uploads the cover at once, creates the course and lands on Modules with it selected', async () => {
    const { written, uploads } = setup()
    const { restore } = await renderApp('/course-content', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: 'New Course' }))
    await screen.findByRole('dialog')

    await userEvent.click(dialog().getByRole('button', { name: 'Create Course' }))
    expect(await dialog().findByText('Course title is required.')).toBeInTheDocument()
    expect(dialog().getByText('Please select a category.')).toBeInTheDocument()
    expect(written).toHaveLength(0)

    await userEvent.type(dialog().getByRole('textbox', { name: /^Title/ }), 'Ab')
    await userEvent.click(dialog().getByRole('button', { name: 'Create Course' }))
    expect(await dialog().findByText('Course title must be at least 3 characters.')).toBeInTheDocument()

    await userEvent.type(dialog().getByRole('textbox', { name: /^Title/ }), 'c Safety')
    await userEvent.type(dialog().getByRole('textbox', { name: /^Course Code/ }), 'saf-9')
    expect(dialog().getByRole('textbox', { name: /^Course Code/ })).toHaveValue('SAF-9')
    await pickOption(dialog().getByRole('combobox', { name: 'Category' }), 'Role-based')
    await pickOption(dialog().getByRole('combobox', { name: 'Difficulty Level' }), 'Foundation')
    await pickOption(dialog().getByRole('combobox', { name: 'Delivery Mode' }), 'Blended')
    await userEvent.upload(dialog().getByLabelText('Cover Image File'), PNG())
    await waitFor(() => expect(uploads).toEqual(['cover']))
    await userEvent.click(dialog().getByRole('combobox', { name: 'Certificate Template' }))
    await userEvent.click(await screen.findByTitle('Compliance Training'))

    await userEvent.click(dialog().getByRole('button', { name: 'Create Course' }))
    await waitFor(() => expect(lastWrite(written, 'POST', /\/courses$/)).toBeTruthy())
    const body = lastWrite(written, 'POST', /\/courses$/)!.body
    expect(body).toMatchObject({ name: 'Abc Safety', code: 'SAF-9', category: 'Role-based', coverImage: 'cover-1.png', passScore: 0, certValidMonths: 3 })
    expect(body.certificateId).toEqual(expect.any(String))
    for (const forbidden of ['price', 'type', 'status', 'lmsCourseId', 'scormPackage', 'certificateTemplate']) expect(body).not.toHaveProperty(forbidden)

    // lands on the Modules tab with the new course picked
    const add = await screen.findByRole('button', { name: /New Module/ })
    expect(add).toBeEnabled()
    const picker = screen.getByText('Course', { selector: 'p' }).closest('.course-picker')! as HTMLElement
    await waitFor(() => expect(within(picker).getByText('Abc Safety')).toBeInTheDocument())
    expect(within(picker).getByRole('button', { name: /Abc Safety/ })).toHaveAttribute('aria-pressed', 'true')
    restore()
  })

  it('shows a duplicate code (409) on the code field', async () => {
    setup({ fail: { 'POST /lms/authoring/courses': { status: 409, detail: "Course code 'DUP-1' is already in use" } } })
    const { restore } = await renderApp('/course-content', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: 'New Course' }))
    await screen.findByRole('dialog')
    await userEvent.type(dialog().getByRole('textbox', { name: /^Title/ }), 'Duplicate me')
    await userEvent.type(dialog().getByRole('textbox', { name: /^Course Code/ }), 'dup-1')
    await pickOption(dialog().getByRole('combobox', { name: 'Category' }), CAT)
    await pickOption(dialog().getByRole('combobox', { name: 'Difficulty Level' }), 'Foundation')
    await pickOption(dialog().getByRole('combobox', { name: 'Delivery Mode' }), 'Blended')
    await userEvent.click(dialog().getByRole('combobox', { name: 'Certificate Template' }))
    await userEvent.click(await screen.findByTitle('Compliance Training'))
    await userEvent.click(dialog().getByRole('button', { name: 'Create Course' }))
    expect(await dialog().findByText("Course code 'DUP-1' is already in use")).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument() // the form stays open
    restore()
  })

  it('edit: the code is read-only, the quiz count is prefilled from the setting, and only the changed fields go in a PUT', async () => {
    const { written } = setup()
    const { restore } = await renderApp('/course-content', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: 'List View' })) // the first category starts open
    await userEvent.click(await screen.findByRole('button', { name: 'Edit course Alpha' }))
    await screen.findByRole('dialog')
    expect(dialog().getByRole('textbox', { name: /^Course Code/ })).toBeDisabled()
    expect(dialog().getByRole('textbox', { name: /^Course Code/ })).toHaveValue('C-2')
    expect(dialog().getByRole('textbox', { name: /^Quiz Questions/ })).toHaveValue('all')

    const title = dialog().getByRole('textbox', { name: /^Title/ })
    await userEvent.clear(title)
    await userEvent.type(title, 'Alpha Renamed')
    await userEvent.click(dialog().getByRole('button', { name: 'Save Changes' }))
    await waitFor(() => expect(lastWrite(written, 'PUT', /\/authoring\/courses\/2$/)).toBeTruthy())
    expect(lastWrite(written, 'PUT', /\/authoring\/courses\/2$/)!.body).toEqual({ name: 'Alpha Renamed' })
    restore()
  })
})

describe('deactivate and re-activate', () => {
  it('needs a reason of 3+ characters, then sends status Inactive with the reason; re-activate sends status Active only', async () => {
    const { written } = setup()
    const { restore } = await renderApp('/course-content', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: 'List View' })) // the first category starts open
    await userEvent.click(await screen.findByRole('button', { name: 'Deactivate Alpha' }))
    const confirm = await screen.findByRole('button', { name: 'Deactivate' })
    await userEvent.click(confirm) // no reason yet: says so and sends nothing
    expect(await screen.findByText('Please enter a reason (at least 3 characters).')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText(/^Reason/), 'ab')
    await userEvent.click(confirm)
    expect(lastWrite(written, 'PUT', /\/authoring\/courses\/2$/)).toBeUndefined()
    await userEvent.type(screen.getByLabelText(/^Reason/), 'c')
    await userEvent.click(confirm)
    await waitFor(() => expect(lastWrite(written, 'PUT', /\/authoring\/courses\/2$/)).toBeTruthy())
    expect(lastWrite(written, 'PUT', /\/authoring\/courses\/2$/)!.body).toEqual({ status: 'Inactive', reason: 'abc' })

    await userEvent.click(screen.getByRole('radio', { name: 'Inactive' }).closest('label')!)
    await userEvent.click(await screen.findByRole('button', { name: 'Re-Activate Retired' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Re-Activate' }))
    await waitFor(() => expect(lastWrite(written, 'PUT', /\/authoring\/courses\/4$/)).toBeTruthy())
    expect(lastWrite(written, 'PUT', /\/authoring\/courses\/4$/)!.body).toEqual({ status: 'Active' })
    restore()
  })
})

describe('Modules tab', () => {
  it('lists modules by order with a slate Inactive badge, has no delete button, and creates a video module with the uploaded file', async () => {
    const { written, uploads } = setup()
    const { restore } = await renderApp('/course-content?tab=modules&course=2', ALL_PRIVILEGES)
    await screen.findByRole('button', { name: /New Module/ })
    const rows = await screen.findAllByRole('row')
    expect(rows[1]).toHaveTextContent('First')
    expect(rows[2]).toHaveTextContent('Second')
    expect(within(rows[2]).getByText('Inactive')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /New Module/ }))
    await screen.findByRole('dialog')
    await userEvent.type(dialog().getByRole('textbox', { name: /^Module Title/ }), 'Intro video')
    expect(dialog().getByRole('textbox', { name: /^Sequence Order/ })).toHaveValue('3') // max + 1
    await pickOption(dialog().getByRole('combobox', { name: 'Content Type' }), 'Video')
    await userEvent.click(dialog().getByRole('button', { name: 'Create Module' }))
    expect(await dialog().findByText('Upload a video file.')).toBeInTheDocument()
    await userEvent.upload(dialog().getByLabelText('Module File'), MP4())
    await waitFor(() => expect(uploads).toEqual(['media:video']))
    await userEvent.click(dialog().getByRole('button', { name: 'Create Module' }))
    await waitFor(() => expect(lastWrite(written, 'POST', /\/modules$/)).toBeTruthy())
    expect(lastWrite(written, 'POST', /\/modules$/)!.body).toEqual({ order: 3, title: 'Intro video', type: 'video', media: 'media-1.mp4', content: '<!-- display-size:100 -->' }) // the default display size
    restore()
  })

  it('edits a module with a PUT of the changed fields only (status Inactive -> Active)', async () => {
    const { written } = setup()
    const { restore } = await renderApp('/course-content?tab=modules&course=2', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: 'Edit module Second' }))
    await screen.findByRole('dialog')
    // the video module already has no file in this fixture: give it one so the form is valid, then only status changes
    await userEvent.upload(dialog().getByLabelText('Module File'), MP4())
    await pickOption(dialog().getByRole('combobox', { name: 'Status' }), 'Active')
    await userEvent.click(dialog().getByRole('button', { name: 'Save Changes' }))
    await waitFor(() => expect(lastWrite(written, 'PUT', /\/modules\/21$/)).toBeTruthy())
    expect(lastWrite(written, 'PUT', /\/modules\/21$/)!.body).toEqual({ status: 'Active', media: 'media-1.mp4' })
    restore()
  })

  it('text and hybrid modules use the rich-text editor; only hybrid can insert images and videos', async () => {
    const { written } = setup()
    const { restore } = await renderApp('/course-content?tab=modules&course=2', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: /New Module/ }))
    await screen.findByRole('dialog')

    // text (the default type): formatting toolbar, no Insert menu
    expect(await dialog().findByRole('button', { name: 'Bold' })).toBeInTheDocument()
    expect(dialog().queryByRole('button', { name: 'Insert' })).not.toBeInTheDocument()
    await userEvent.type(dialog().getByRole('textbox', { name: /^Module Title/ }), 'Reading')
    await userEvent.click(dialog().getByRole('button', { name: 'Create Module' }))
    expect(await dialog().findByText('Module content is required. Write something for learners to read.')).toBeInTheDocument()

    // ProseMirror does not take typed input under jsdom; Tiptap puts its instance on the editor element, so set the content through it
    const editor = (document.querySelector('.ProseMirror') as HTMLElement & { editor: { commands: { setContent: (c: string, o: object) => void } } }).editor
    act(() => editor.commands.setContent('<p>Hello learners</p>', { emitUpdate: true }))
    await userEvent.click(dialog().getByRole('button', { name: 'Create Module' }))
    await waitFor(() => expect(lastWrite(written, 'POST', /\/modules$/)).toBeTruthy())
    expect(lastWrite(written, 'POST', /\/modules$/)!.body).toMatchObject({ title: 'Reading', type: 'text', content: '<p>Hello learners</p>' })
    restore()
  })

  it('hybrid modules get the Insert menu in the editor', async () => {
    setup()
    const { restore } = await renderApp('/course-content?tab=modules&course=2', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: /New Module/ }))
    await screen.findByRole('dialog')
    await pickOption(dialog().getByRole('combobox', { name: 'Content Type' }), 'Hybrid')
    expect(await dialog().findByRole('button', { name: 'Insert' })).toBeInTheDocument()
    expect(dialog().queryByLabelText('Module File')).not.toBeInTheDocument() // no separate attachment picker
    await userEvent.type(dialog().getByRole('textbox', { name: /^Module Title/ }), 'Mixed')
    await userEvent.click(dialog().getByRole('button', { name: 'Create Module' }))
    expect(await dialog().findByText('Add some text, an image or a video to this module.')).toBeInTheDocument()
    restore()
  })

  it('uploads a SCORM ZIP and sends its package id; on edit, Remove SCORM sends removeScorm', async () => {
    const existing = { ...mod(20, 1, 'Existing scorm', 'Active', 'scorm'), hasScorm: true, scormPackageId: 'abc' }
    const { written } = setup({ courses: [course(2, { name: 'Alpha', modules: [existing] })] })
    server.use(http.post(url('/lms/authoring/uploads/scorm'), () => HttpResponse.json({
      packageId: 'pkg-1', title: 'Fire drill', version: '1.2', launchFile: 'index.html', modules: [], sizeBytes: 10, fileCount: 4,
    })))
    const { restore } = await renderApp('/course-content?tab=modules&course=2', ALL_PRIVILEGES)

    await userEvent.click(await screen.findByRole('button', { name: /New Module/ }))
    await screen.findByRole('dialog')
    await userEvent.type(dialog().getByRole('textbox', { name: /^Module Title/ }), 'New scorm')
    await pickOption(dialog().getByRole('combobox', { name: 'Content Type' }), 'SCORM')
    await userEvent.click(dialog().getByRole('button', { name: 'Create Module' }))
    expect(await dialog().findByText('Upload a SCORM package for this module.')).toBeInTheDocument()
    const zip = new File([new Uint8Array([0x50, 0x4b, 3, 4])], 'pkg.zip', { type: 'application/zip' })
    await userEvent.upload(document.querySelector('.scorm-dragger input[type=file]') as HTMLInputElement, zip)
    expect(await dialog().findByText('SCORM package detected')).toBeInTheDocument()
    expect(dialog().getByText('Title:', { exact: false })).toHaveTextContent('Fire drill')
    await userEvent.click(dialog().getByRole('button', { name: 'Create Module' }))
    await waitFor(() => expect(lastWrite(written, 'POST', /\/modules$/)).toBeTruthy())
    expect(lastWrite(written, 'POST', /\/modules$/)!.body).toEqual({ order: 2, title: 'New scorm', type: 'scorm', scormPackage: 'pkg-1' })

    await userEvent.click(await screen.findByRole('button', { name: 'Edit module Existing scorm' }))
    await waitFor(() => expect(screen.getByRole('dialog')).toBeInTheDocument())
    await userEvent.click(await dialog().findByRole('button', { name: /Remove SCORM/ }))
    await userEvent.click(dialog().getByRole('button', { name: 'Save Changes' }))
    await waitFor(() => expect(lastWrite(written, 'PUT', /\/modules\/20$/)).toBeTruthy())
    expect(lastWrite(written, 'PUT', /\/modules\/20$/)!.body).toEqual({ removeScorm: true })
    restore()
  })

  it('shows the inactive notice and disables Add and Edit for an Inactive course', async () => {
    setup()
    const { restore } = await renderApp('/course-content?tab=modules&course=4', ALL_PRIVILEGES)
    expect(await screen.findByText('This course is inactive. Re-activate it to make changes.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /New Module/ })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Edit module First' })).toBeDisabled()
    restore()
  })
})

describe('Quiz questions tab', () => {
  const QUESTION = { id: 7, type: 'single choice', category: 'Final Assessment', text: 'Pick one', options: ['A', 'B'], correctIndex: 0, correctIndices: [0], marks: 1, explanation: '', moduleId: null }

  it('says to add a module first for a course without modules, and a click on Create Question only warns', async () => {
    setup({ courses: [course(3, { name: 'Bare', modules: [], moduleCount: 0 })] })
    const { restore } = await renderApp('/course-content?tab=quiz&course=3', ALL_PRIVILEGES)
    expect(await screen.findByText(/This course has no modules yet/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Create Question/ }))
    expect(await screen.findByText('Add a Module First')).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    restore()
  })

  it('true/false fixes the options; multi choice needs two or more correct answers', async () => {
    const { written } = setup()
    const { restore } = await renderApp('/course-content?tab=quiz&course=2', ALL_PRIVILEGES)
    await userEvent.click(await screen.findByRole('button', { name: /Create Question/ }))
    await screen.findByRole('dialog')
    await userEvent.type(dialog().getByRole('textbox', { name: /^Question/ }), 'Is the sky blue?')

    await pickOption(dialog().getByRole('combobox', { name: 'Question Type' }), 'Multiple Choice')
    await userEvent.type(dialog().getByLabelText('Option 1'), 'Red')
    await userEvent.type(dialog().getByLabelText('Option 2'), 'Blue')
    await userEvent.click(dialog().getByLabelText('Option 1 is correct'))
    await userEvent.click(dialog().getByRole('button', { name: 'Create Question' }))
    expect(await dialog().findByText('Tick at least two correct answers.')).toBeInTheDocument()
    expect(written).toHaveLength(0)

    await pickOption(dialog().getByRole('combobox', { name: 'Question Type' }), 'True / False')
    expect(dialog().queryByLabelText('Option 1')).not.toBeInTheDocument()
    await userEvent.click(dialog().getByRole('button', { name: 'Create Question' }))
    await waitFor(() => expect(lastWrite(written, 'POST', /quiz-questions$/)).toBeTruthy())
    expect(lastWrite(written, 'POST', /quiz-questions$/)!.body).toMatchObject({
      type: 'true false', options: ['True', 'False'], correctIndex: 0, moduleId: null, category: 'Final Assessment', marks: 1, text: 'Is the sky blue?',
    })
    restore()
  })

  it('editing a question sends only what changed and keeps its module', async () => {
    const { written } = setup({ quiz: [QUESTION] })
    const { restore } = await renderApp('/course-content?tab=quiz&course=2', ALL_PRIVILEGES)
    expect(await screen.findByText('Final Assessment')).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: 'Edit question 7' }))
    await screen.findByRole('dialog')
    const text = dialog().getByRole('textbox', { name: /^Question/ })
    await userEvent.clear(text)
    await userEvent.type(text, 'Pick one, please')
    await userEvent.click(dialog().getByRole('button', { name: 'Save Changes' }))
    await waitFor(() => expect(lastWrite(written, 'PUT', /quiz-questions\/7$/)).toBeTruthy())
    const body = lastWrite(written, 'PUT', /quiz-questions\/7$/)!.body
    expect(body).toMatchObject({ text: 'Pick one, please' })
    expect(body).not.toHaveProperty('moduleId')
    restore()
  })
})
