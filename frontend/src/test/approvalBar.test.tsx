import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App as AntApp } from 'antd'
import type { CourseDetail } from '../api/types'
import * as learning from '../api/learning'
import { ApprovalBar } from '../features/learning-management/content/ApprovalBar'

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ has: () => false }) }))
vi.mock('../api/learning', async (load) => ({
  ...(await load<typeof learning>()),
  submitCourse: vi.fn(() => Promise.resolve()),
}))

const draft = (questions: number) => ({ id: 7, status: 'Inactive', approvalStatus: 'draft', modules: [{ id: 1, status: 'Active' }], quizQuestionCount: questions }) as unknown as CourseDetail
const show = (course: CourseDetail) => render(<AntApp><ApprovalBar course={course} onChanged={() => {}} /></AntApp>)
const send = () => screen.getByRole('button', { name: 'Send for Approval' })

describe('send for approval', () => {
  beforeEach(() => vi.clearAllMocks())

  it('waits for a quiz question', () => {
    show(draft(0))
    expect(send()).toBeDisabled()
  })

  it('sends a finished draft', async () => {
    show(draft(2))
    await userEvent.click(send())
    expect(learning.submitCourse).toHaveBeenCalledWith(7)
  })
})
