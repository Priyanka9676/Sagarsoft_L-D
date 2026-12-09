import { useState, type FormEvent, type ReactNode } from 'react'
import { Alert, Button, Input } from 'antd'
import { KeyRound } from 'lucide-react'
import { changePassword } from '../api/auth'
import { errorMessage } from '../api/client'
import { BrandModal } from '../components/ui/BrandModal'
import { FieldLabel } from '../components/ui/FieldLabel'
import { scrollToFirstError } from '../components/ui/scrollToError'
import { useNotify } from '../hooks/useNotify'
import { PASSWORD_HINT, stripSpaces, validatePassword } from '../utils/validation'

function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <div>
      <label className="d-block fw-semibold" style={{ fontSize: 13, lineHeight: '18px', color: 'var(--shell-text-900)', marginBottom: 6 }}>
        <FieldLabel label={label} required hint={hint} />
      </label>
      {children}
      {error && (
        <div data-field-error style={{ fontSize: 12, lineHeight: '16px', color: 'var(--tone-dc2626)', marginTop: 6 }}>
          {error}
        </div>
      )}
    </div>
  )
}

/**
 * The platform app's Change Password popup: same look, same rules, same messages. The one difference is the ending: here
 * the server ends every session of the user on a password change, so closing the done step signs out (`onSignOut`).
 */
export function ChangePasswordModal({ onClose, onSignOut }: { onClose: () => void; onSignOut: () => void }) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [saving, setSaving] = useState(false)
  const [done, setDone] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<{ current?: string; next?: string; confirm?: string }>({})
  const notify = useNotify()

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (saving) return // Enter pressed again while the first save is still running
    const errs: typeof fieldErrors = {}
    if (!currentPassword) errs.current = 'Enter your current password.'
    const nextError = validatePassword(newPassword)
    if (nextError) errs.next = nextError.replace(/^Password/, 'New password')
    else if (newPassword === currentPassword) errs.next = 'New password must be different from the current one.'
    if (!confirmPassword) errs.confirm = 'Re-enter the new password.'
    else if (newPassword !== confirmPassword) errs.confirm = 'New password and confirmation do not match.'
    setFieldErrors(errs)
    if (errs.current || errs.next || errs.confirm) {
      scrollToFirstError(e.currentTarget)
      return
    }
    setSaving(true)
    try {
      await changePassword({ currentPassword, newPassword })
      notify.success('Password Changed', 'Your password has been updated.')
      setDone(true)
    } catch (err) {
      const message = errorMessage(err)
      if (/current password/i.test(message)) setFieldErrors({ current: message })
      else notify.error(err)
    } finally {
      setSaving(false)
    }
  }

  return (
    <BrandModal
      open
      width={560}
      className="change-password-modal"
      title="Change Password"
      subtitle="Update the password for your own account"
      icon={<KeyRound size={20} strokeWidth={1.75} />}
      footer={null}
      mask={{ closable: false }}
      onCancel={done ? onSignOut : onClose}
    >
      {done ? (
        <>
          <Alert type="success" showIcon title="Your password has been changed." className="mb-4" />
          <div className="d-flex justify-content-end">
            <Button type="primary" onClick={onSignOut}>
              Done
            </Button>
          </div>
        </>
      ) : (
        <form onSubmit={handleSubmit} noValidate className="d-flex flex-column gap-3">
          <Field label="Current Password" error={fieldErrors.current}>
            <Input.Password aria-label="Current Password" value={currentPassword} onChange={(e) => { setCurrentPassword(stripSpaces(e.target.value)); setFieldErrors((p) => ({ ...p, current: undefined })) }} status={fieldErrors.current ? 'error' : undefined} placeholder="Enter current password" autoComplete="current-password" />
          </Field>
          <Field label="New Password" error={fieldErrors.next} hint={PASSWORD_HINT}>
            <Input.Password aria-label="New Password" value={newPassword} onChange={(e) => { setNewPassword(stripSpaces(e.target.value)); setFieldErrors((p) => ({ ...p, next: undefined })) }} status={fieldErrors.next ? 'error' : undefined} placeholder="Enter new password" autoComplete="new-password" />
          </Field>
          <Field label="Confirm New Password" error={fieldErrors.confirm}>
            <Input.Password aria-label="Confirm New Password" value={confirmPassword} onChange={(e) => { setConfirmPassword(stripSpaces(e.target.value)); setFieldErrors((p) => ({ ...p, confirm: undefined })) }} status={fieldErrors.confirm ? 'error' : undefined} placeholder="Re-enter new password" autoComplete="new-password" />
          </Field>
          <div className="d-flex justify-content-end gap-3 pt-2">
            <Button onClick={onClose}>Cancel</Button>
            <Button type="primary" htmlType="submit" loading={saving}>
              {saving ? 'Saving…' : 'Change Password'}
            </Button>
          </div>
        </form>
      )}
    </BrandModal>
  )
}
