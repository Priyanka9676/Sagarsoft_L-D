import { useState } from 'react'
import { Button, Input } from 'antd'
import { cancelEnrollmentRequest, requestEnrollment } from '../../../api/learning'
import type { CourseSearchItem, RequestStatus } from '../../../api/types'
import { useAuth } from '../../../auth/AuthContext'
import { P } from '../../../auth/privileges'
import { ConfirmModal } from '../../../components/ui/ConfirmModal'
import { useMutation } from '../../../hooks/useMutation'
import { NOTE_MAX } from '../validation'

const WAITING: Partial<Record<RequestStatus, string>> = {
  waiting_manager: 'Requested: waiting for your manager',
  waiting_batch: 'Approved: waiting for a batch',
}

/** The employee's side of a catalog card: ask for the course, or see where the request stands. */
export function CatalogRequestActions({ item, onChanged }: { item: CourseSearchItem; onChanged: () => void }) {
  const { has } = useAuth()
  const [asking, setAsking] = useState(false)
  const [note, setNote] = useState('')
  const ask = useMutation(() => requestEnrollment(item.id, note.trim() || undefined).finally(onChanged), { success: 'Request sent.' })
  const cancel = useMutation(() => cancelEnrollmentRequest(item.myRequestId!).finally(onChanged), { success: 'Request cancelled.' })

  // whoever schedules batches does not ask for courses (the batch numbers come only to them)
  if (!has(P.requestEnroll) || item.myEnrollmentId != null || item.batchCount != null) return null
  const waiting = item.myRequestStatus ? WAITING[item.myRequestStatus] : undefined
  if (waiting) {
    return (
      <div className="catalog-request catalog-request-note">
        <span>{waiting}</span>
        <Button size="small" type="link" loading={cancel.busy} onClick={() => cancel.run()} aria-label={`Cancel request for ${item.name}`}>Cancel</Button>
      </div>
    )
  }
  // scheduled: in a batch that is still waiting for approval
  if (item.myRequestStatus === 'scheduled') return <div className="catalog-request catalog-request-note">In a batch that is waiting for approval</div>
  if (item.enrollmentOpen === false) return null
  const rejected = item.myRequestStatus === 'rejected'
  return (
    <div className="catalog-request">
      {rejected && <div className="catalog-request-rejected">Not approved{item.myRequestReason ? `: ${item.myRequestReason}` : ''}</div>}
      <Button type="primary" block onClick={() => setAsking(true)} aria-label={`Request to enroll in ${item.name}`}>
        {rejected ? 'Request Again' : 'Request to Enroll'}
      </Button>
      <ConfirmModal
        open={asking}
        title="Request to Enroll"
        okText="Send Request"
        onCancel={() => { setAsking(false); setNote('') }}
        onConfirm={async () => { await ask.run(); setAsking(false); setNote('') }}
      >
        <p>Ask to be enrolled in {item.name}.</p>
        <Input.TextArea aria-label="Why do you want this course?" rows={3} maxLength={NOTE_MAX} placeholder="Why do you want this course? (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      </ConfirmModal>
    </div>
  )
}
