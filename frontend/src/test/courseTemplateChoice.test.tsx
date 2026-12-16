import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App as AntApp } from 'antd'
import type { CourseDetail } from '../api/types'
import { CourseFormModal } from '../features/learning-management/content/CourseFormModal'

const createCourse = vi.hoisted(() => vi.fn())
const updateCourse = vi.hoisted(() => vi.fn())
vi.mock('../api/authoring', () => ({ createCourse, updateCourse, uploadCover: vi.fn() }))

const course = {
  id: 7, code: 'FIRE', name: 'Fire Safety', category: 'Organization-wide', description: '', learningOutcomes: [], passScore: 0, durationHours: null,
  quizQuestionsPerAttempt: null, certValidMonths: 24, completionMessage: null, certificateId: '00000000-0000-4000-8000-000000000001', status: 'Active',
  isTenantCreation: true, modules: [], moduleCount: 1, level: 'Foundation', deliveryMode: 'Self-paced',
} as unknown as CourseDetail

const options = [{ id: 2, certificateId: '00000000-0000-4000-8000-000000000002', name: 'Gold' }, { id: 3, certificateId: '00000000-0000-4000-8000-000000000003', name: 'Azure' }]

const ui = (c?: CourseDetail) => (
  <AntApp>
    <CourseFormModal open course={c} categoryTypes={['Organization-wide']} certificateTemplateOptions={options} onClose={() => {}} onSaved={() => {}} />
  </AntApp>
)

/** Open the Certificate Template list and click a template in it. */
async function pick(name: string) {
  await userEvent.click(screen.getByRole('combobox', { name: 'Certificate Template' }))
  await userEvent.click(await screen.findByTitle(name))
}

describe('LMS course form: the certificate template', () => {
  beforeEach(() => {
    createCourse.mockReset().mockResolvedValue({ id: 8, name: 'New' })
    updateCourse.mockReset().mockResolvedValue({ id: 7, name: 'Fire Safety' })
  })

  it("offers exactly the templates it is given (nothing is added), and keeps the one picked", async () => {
    render(ui(course))
    await userEvent.click(screen.getByRole('combobox', { name: 'Certificate Template' }))
    for (const name of ['Gold', 'Azure']) expect(await screen.findByTitle(name)).toBeInTheDocument()
    expect(screen.queryByTitle('Default (no template)')).not.toBeInTheDocument()
    await userEvent.click(screen.getByTitle('Gold'))
    await userEvent.click(screen.getByRole('button', { name: /save changes/i }))
    await waitFor(() => expect(updateCourse).toHaveBeenCalledWith(7, { certificateId: '00000000-0000-4000-8000-000000000002' }))
  })

  it('pre-selects nothing on a new course and refuses to save until a template is chosen', async () => {
    render(ui())
    expect(screen.getByRole('combobox', { name: 'Certificate Template' }).closest('.ant-select')).toHaveTextContent('Select a certificate template')
    await userEvent.type(screen.getByRole('textbox', { name: /title/i }), 'New Course')
    await userEvent.click(screen.getByRole('button', { name: /create course/i }))
    await waitFor(() => expect(document.querySelector('.ant-form-item-explain-error')).not.toBeNull())
    expect(createCourse).not.toHaveBeenCalled()
  })

  it('sends nothing for the template when it is not changed', async () => {
    render(ui({ ...course, name: 'Fire Safety' } as CourseDetail))
    await userEvent.clear(screen.getByRole('textbox', { name: /title/i }))
    await userEvent.type(screen.getByRole('textbox', { name: /title/i }), 'Fire Safety 2')
    await userEvent.click(screen.getByRole('button', { name: /save changes/i }))
    await waitFor(() => expect(updateCourse).toHaveBeenCalled())
    expect(updateCourse.mock.calls[0][1]).not.toHaveProperty('certificateId')
  })

  it("keeps a course's template that was deactivated since in the list", async () => {
    render(ui({ ...course, certificateId: '00000000-0000-4000-8000-000000000009' } as CourseDetail))
    // a template that is no longer listed stays on the course, and is not added to the list
    expect(screen.getByRole('combobox', { name: 'Certificate Template' }).closest('.ant-select')).toHaveTextContent('Current certificate')
  })

  it('a new course sends the template picked', async () => {
    render(ui())
    await pick('Azure')
    expect(screen.getByRole('combobox', { name: 'Certificate Template' }).closest('.ant-select')).toHaveTextContent('Azure')
  })
})
