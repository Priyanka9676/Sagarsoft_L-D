import { describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { App as AntApp } from 'antd'
import { StatCard } from '../components/ui/StatCard'
import { BatchDetailDrawer } from '../features/learning-management/BatchDetailDrawer'
import type { BatchDetail } from '../api/types'

const getBatch = vi.hoisted(() => vi.fn())
vi.mock('../api/learning', () => ({ getBatch }))
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ has: () => true }) }))

const batch = (batchId: string, name: string): BatchDetail => ({
  batchId, name, courseName: `${name} course`, status: 'scheduled', startDate: '2026-12-01', endDate: '2026-12-31', dueDate: null,
  memberCount: 0, completedCount: 0, members: [],
} as unknown as BatchDetail)

describe('Course Schedule loading', () => {
  it('a stat card shows a placeholder, not a 0, until its number is known', () => {
    const { rerender } = render(<StatCard icon={null} label="Total batches" value={undefined} />)
    expect(document.querySelector('.stat-card .sk')).not.toBeNull()
    expect(screen.queryByText('0')).not.toBeInTheDocument()
    rerender(<StatCard icon={null} label="Total batches" value={12} />)
    expect(document.querySelector('.stat-card .sk')).toBeNull()
    expect(screen.getByText('12')).toBeInTheDocument()
  })

  it("the batch panel never shows the previous batch's details while the next one loads", async () => {
    let resolveB: (b: BatchDetail) => void = () => {}
    getBatch.mockImplementation((id: string) => (id === 'A' ? Promise.resolve(batch('A', 'Batch Alpha')) : new Promise((r) => { resolveB = r })))
    const ui = (id: string | null) => <AntApp><BatchDetailDrawer batchId={id} onClose={() => {}} onChanged={() => {}} /></AntApp>

    const { rerender } = render(ui('A'))
    expect(await screen.findByText('Batch Alpha')).toBeInTheDocument()
    rerender(ui(null)) // closed
    rerender(ui('B')) // another batch opened: its request is still running
    expect(screen.queryByText('Batch Alpha')).not.toBeInTheDocument()
    expect(screen.queryByText('Batch Alpha course')).not.toBeInTheDocument()
    await act(async () => resolveB(batch('B', 'Batch Beta')))
    expect(await screen.findByText('Batch Beta')).toBeInTheDocument()
  })
})
