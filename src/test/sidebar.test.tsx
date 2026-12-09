import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Link, MemoryRouter } from 'react-router-dom'
import { Sidebar } from '../layouts/Sidebar'
import { SidebarCollapseProvider } from '../layouts/useSidebarCollapse'

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ has: () => true }) }))

const show = (path = '/') => render(
  <MemoryRouter initialEntries={[path]}>
    <SidebarCollapseProvider>
      <Sidebar />
      <Link to="/reports/feedback">to a report</Link>
    </SidebarCollapseProvider>
  </MemoryRouter>,
)
const group = (name: string) => screen.getByRole('button', { name })
const isOpen = (name: string) => group(name).getAttribute('aria-expanded') === 'true'
const linkBox = (name: string) => screen.getByRole('link', { name }).closest('.lms-nav-group')

describe('sidebar groups', () => {
  beforeEach(() => localStorage.clear())

  it('are all open at first, and fold one at a time', async () => {
    show()
    for (const name of ['Self-Service', 'Learning Management', 'Policies', 'Reports', 'Administration']) expect(isOpen(name)).toBe(true)
    await userEvent.click(group('Reports'))
    expect(isOpen('Reports')).toBe(false)
    expect(linkBox('Policy Dashboard')).toHaveAttribute('inert') // out of the keyboard's reach
    expect(isOpen('Administration')).toBe(true)
    await userEvent.click(group('Reports'))
    expect(linkBox('Policy Dashboard')).not.toHaveAttribute('inert')
  })

  it('stay folded after a reload', async () => {
    const { unmount } = show()
    await userEvent.click(group('Administration'))
    unmount()
    show()
    expect(isOpen('Administration')).toBe(false)
    expect(isOpen('Reports')).toBe(true)
  })

  it('open when one of their pages is opened, and can be folded while on it', async () => {
    show()
    await userEvent.click(group('Reports'))
    await userEvent.click(screen.getByRole('link', { name: 'to a report' }))
    expect(isOpen('Reports')).toBe(true)
    expect(screen.getByRole('link', { name: 'Training Feedback' })).toHaveAttribute('aria-current', 'page')
    await userEvent.click(group('Reports'))
    expect(isOpen('Reports')).toBe(false)
    expect(group('Reports')).toHaveClass('has-current')
  })

  it('are all shown on the icon-only strip, whatever is folded', async () => {
    show()
    await userEvent.click(group('Reports'))
    await userEvent.click(group('Collapse Sidebar'))
    expect(linkBox('Policy Dashboard')).not.toHaveAttribute('inert')
    await userEvent.click(group('Expand Sidebar'))
    expect(group('Collapse Sidebar')).toBeInTheDocument()
    expect(isOpen('Reports')).toBe(false)
  })

  it('ignores a saved list it cannot read', () => {
    localStorage.setItem('lms-sidebar-closed-groups', '{oops')
    show()
    expect(isOpen('Reports')).toBe(true)
  })
})
