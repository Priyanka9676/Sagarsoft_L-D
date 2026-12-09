import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App as AntApp } from 'antd'
import { changePassword } from '../api/auth'
import { ApiError } from '../api/client'
import { ChangePasswordModal } from '../layouts/ChangePasswordModal'
import { validatePassword } from '../utils/validation'

vi.mock('../api/auth', () => ({ changePassword: vi.fn() }))
const api = vi.mocked(changePassword)

function setup() {
  api.mockReset()
  const onClose = vi.fn()
  const onSignOut = vi.fn()
  render(<AntApp><ChangePasswordModal onClose={onClose} onSignOut={onSignOut} /></AntApp>)
  return { onClose, onSignOut, user: userEvent.setup() }
}
const current = () => screen.getByLabelText('Current Password')
const next = () => screen.getByLabelText('New Password')
const confirm = () => screen.getByLabelText('Confirm New Password')
const submit = () => screen.getByRole('button', { name: 'Change Password' })

describe('validatePassword', () => {
  it.each([
    ['', 'Password is required.'],
    ['Ab1!', 'Password must be at least 8 characters.'],
    [`Ab1!${'x'.repeat(61)}`, 'Password must be 64 characters or fewer.'],
    ['ABCDEF1!', 'Password must include a lowercase letter.'],
    ['abcdef1!', 'Password must include an uppercase letter.'],
    ['Abcdefg!', 'Password must include a number.'],
    ['Abcdefg1', 'Password must include a special character (e.g. ! @ # $).'],
    ['Abcdef1 !', 'Password cannot contain spaces.'],
    ['Abcdef1!', null],
  ])('%j', (value, message) => {
    expect(validatePassword(value)).toBe(message)
  })
})

describe('Change Password popup', () => {
  it('names every empty field and sends nothing', async () => {
    const { user } = setup()
    await user.click(submit())
    expect(screen.getByText('Enter your current password.')).toBeInTheDocument()
    expect(screen.getByText('New password is required.')).toBeInTheDocument()
    expect(screen.getByText('Re-enter the new password.')).toBeInTheDocument()
    expect(api).not.toHaveBeenCalled()
  })

  it('rejects a weak, an unchanged and an unconfirmed new password, and an edit clears that field\'s message', async () => {
    const { user } = setup()
    await user.type(current(), 'Oldpass1!')
    await user.type(next(), 'weak')
    await user.click(submit())
    expect(screen.getByText('New password must be at least 8 characters.')).toBeInTheDocument()

    await user.clear(next())
    expect(screen.queryByText('New password must be at least 8 characters.')).not.toBeInTheDocument()
    await user.type(next(), 'Oldpass1!')
    await user.type(confirm(), 'Oldpass1!')
    await user.click(submit())
    expect(screen.getByText('New password must be different from the current one.')).toBeInTheDocument()

    await user.clear(next())
    await user.type(next(), 'Newpass1!')
    await user.click(submit())
    expect(screen.getByText('New password and confirmation do not match.')).toBeInTheDocument()
    expect(api).not.toHaveBeenCalled()
  }, 30000) // types a lot, one key at a time

  it('leaves out spaces as they are typed', async () => {
    const { user } = setup()
    await user.type(next(), 'New pass 1!')
    expect(next()).toHaveValue('Newpass1!')
  })

  it('shows a wrong current password on its field', async () => {
    const { user } = setup()
    api.mockRejectedValue(new ApiError('Current password is incorrect', 400))
    await user.type(current(), 'Wrongpass1!')
    await user.type(next(), 'Newpass1!')
    await user.type(confirm(), 'Newpass1!')
    await user.click(submit())
    expect(await screen.findByText('Current password is incorrect')).toBeInTheDocument()
  })

  it('saves, then Done signs out because the server ended the session', async () => {
    const { user, onSignOut, onClose } = setup()
    api.mockResolvedValue(undefined as never)
    await user.type(current(), 'Oldpass1!')
    await user.type(next(), 'Newpass1!')
    await user.type(confirm(), 'Newpass1!')
    await user.click(submit())
    await user.click(await screen.findByRole('button', { name: 'Done' }))
    expect(api).toHaveBeenCalledExactlyOnceWith({ currentPassword: 'Oldpass1!', newPassword: 'Newpass1!' })
    expect(onSignOut).toHaveBeenCalledOnce()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('Cancel just closes', async () => {
    const { user, onClose, onSignOut } = setup()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledOnce()
    expect(onSignOut).not.toHaveBeenCalled()
  })
})
