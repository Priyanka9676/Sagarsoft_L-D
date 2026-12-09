import { useState } from 'react'
import { Input } from 'antd'
import { approveBatch, rejectBatch } from '../../api/learning'
import { ConfirmModal } from '../../components/ui/ConfirmModal'
import { useNotify } from '../../hooks/useNotify'

export type BatchDecision = 'approve' | 'reject'

/**
 * Confirms and records an approve / reject of a pending batch. Shared by the batch drawer and the Approvals list, so both
 * behave the same: approving enrolls the learners; rejecting needs a reason for the requester. `onDone` runs after the
 * server accepted the decision (the caller reloads its data).
 */
export function BatchDecisionModal({ batchId, action, onClose, onDone }: {
  batchId: string | null
  action: BatchDecision | null
  onClose: () => void
  onDone: () => void
}) {
  const notify = useNotify()
  const [reason, setReason] = useState('')

  const close = () => { setReason(''); onClose() }

  const run = async () => {
    if (!batchId || !action) return
    if (action === 'reject' && !reason.trim()) { notify.error(new Error('Enter a reason for rejecting.')); return }
    try {
      if (action === 'approve') await approveBatch(batchId)
      else await rejectBatch(batchId, reason.trim())
      notify.success(action === 'approve' ? 'Batch approved. Learners are enrolled.' : 'Batch rejected.')
      close()
      onDone()
    } catch (e) { notify.error(e) }
  }

  return (
    <ConfirmModal
      open={batchId !== null && action !== null}
      title={action === 'approve' ? 'Approve Batch' : 'Reject Batch'}
      okText={action === 'approve' ? 'Approve' : 'Reject'}
      danger={action === 'reject'}
      onCancel={close}
      onConfirm={run}
    >
      {action === 'approve' ? 'Approving enrolls every learner in this batch.' : (
        <>
          <p>Tell the requester why this batch is rejected.</p>
          <Input.TextArea aria-label="Rejection Reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </>
      )}
    </ConfirmModal>
  )
}
