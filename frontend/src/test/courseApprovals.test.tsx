import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App as AntApp } from 'antd'
import { MemoryRouter } from 'react-router-dom'
import ApprovalsPage from '../features/approvals'
import * as learning from '../api/learning'

const auth = vi.hoisted(() => ({ privileges: new Set<string>() }))
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ has: (p: string) => auth.privileges.has(p) }) }))
vi.mock('../api/learning', async (load) => ({
  ...(await load<typeof learning>()),
  listCourseApprovals: vi.fn(),
  approveCourse: vi.fn(() => Promise.resolve()),
  submitCourse: vi.fn(() => Promise.resolve()),
  withdrawCourse: vi.fn(() => Promise.resolve()),
}))

const row = { courseId: 7, code: 'C007', name: 'Fire Safety', category: 'Technical', moduleCount: 1, questionCount: 1, requestedAt: '2026-12-16T05:00:00Z', requestedBy: 'Lata' }
const answer = (status: 'pending' | 'rejected') => vi.mocked(learning.listCourseApprovals).mockResolvedValue({
  items: [{ ...row, status, rejectionReason: status === 'rejected' ? 'Add a quiz' : null }],
  total: 1, page: 1, pageSize: 10, counts: { pending: status === 'pending' ? 1 : 0, approved: 0, rejected: status === 'rejected' ? 1 : 0 },
})
const show = () => render(<AntApp><MemoryRouter><ApprovalsPage /></MemoryRouter></AntApp>)

describe('course approvals', () => {
  beforeEach(() => vi.clearAllMocks())

  it('lets an approver approve a pending course after confirming', async () => {
    auth.privileges = new Set(['course.approve', 'content.view'])
    answer('pending')
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Approve course Fire Safety' }))
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(learning.approveCourse).toHaveBeenCalledWith(7)
  })

  it('gives an author the reason and a way to send it again, but no decision', async () => {
    auth.privileges = new Set(['content.view'])
    answer('rejected')
    show()
    expect(await screen.findByText('Add a quiz')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve course Fire Safety' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Edit' })).toHaveAttribute('href', '/course-content?tab=modules&course=7')
    await userEvent.click(screen.getByRole('button', { name: 'Send Again' }))
    expect(learning.submitCourse).toHaveBeenCalledWith(7)
  })

  it('lets an author withdraw a pending course', async () => {
    auth.privileges = new Set(['content.view'])
    answer('pending')
    show()
    await userEvent.click(await screen.findByRole('button', { name: 'Withdraw' }))
    expect(learning.withdrawCourse).toHaveBeenCalledWith(7)
  })
})
