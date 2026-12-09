import { useState, type ReactNode } from 'react'
import { Modal } from 'antd'

interface Props {
  open: boolean
  title: string
  children?: ReactNode
  okText?: string
  danger?: boolean
  /** keeps the confirm button disabled (for example until a required reason is typed) */
  okDisabled?: boolean
  onConfirm: () => Promise<void> | void
  onCancel: () => void
}

/** Destructive and bulk actions always go through this confirmation. */
export function ConfirmModal({ open, title, children, okText = 'Confirm', danger, okDisabled, onConfirm, onCancel }: Props) {
  const [busy, setBusy] = useState(false)
  return (
    <Modal
      centered
      className="lms-confirm"
      width={480}
      open={open}
      title={title}
      okText={okText}
      okButtonProps={{ danger, loading: busy, disabled: okDisabled }}
      onCancel={busy ? undefined : onCancel}
      onOk={async () => {
        setBusy(true)
        try { await onConfirm() } finally { setBusy(false) }
      }}
      destroyOnHidden
    >
      {children}
    </Modal>
  )
}
