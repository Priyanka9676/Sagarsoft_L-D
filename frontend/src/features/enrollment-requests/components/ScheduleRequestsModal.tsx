import { useState } from 'react'
import { Button, DatePicker, Form, Input } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { Layers } from 'lucide-react'
import { createBatch } from '../../../api/learning'
import type { EnrollmentRequest } from '../../../api/types'
import { BrandModal } from '../../../components/ui/BrandModal'
import { FieldLabel, FormButtons } from '../../../components/ui/FieldLabel'
import { useNotify } from '../../../hooks/useNotify'
import { BATCH_NAME_MAX, BATCH_NAME_PATTERN } from '../validation'

interface Values { name: string; range: [Dayjs, Dayjs]; dueDate?: Dayjs }
const FMT = 'YYYY-MM-DD'

/** One batch for the ticked requests of one course; creating it closes those requests. */
export function ScheduleRequestsModal({ requests, onClose, onCreated }: {
  requests: EnrollmentRequest[]
  onClose: () => void
  onCreated: () => void
}) {
  const [form] = Form.useForm<Values>()
  const [busy, setBusy] = useState(false)
  const notify = useNotify()
  const [course] = requests

  const submit = async (v: Values) => {
    setBusy(true)
    try {
      const r = await createBatch({
        courseId: course.courseId,
        name: v.name.trim(),
        startDate: v.range[0].format(FMT),
        endDate: v.range[1].format(FMT),
        dueDate: v.dueDate?.format(FMT),
        userIds: requests.map((x) => x.userId),
      })
      notify.success(`Batch created with ${r.addedCount} employee${r.addedCount === 1 ? '' : 's'}.`)
      onCreated()
    } catch (e) {
      if (!notify.fieldErrors(form, e)) notify.error(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <BrandModal open title="Create Batch" subtitle={`${course.courseName}: ${requests.map((r) => r.employeeName).join(', ')}`} icon={<Layers size={20} />} footer={null} onCancel={busy ? undefined : onClose}>
      <Form<Values> form={form} layout="vertical" requiredMark={false} onFinish={(v) => void submit(v)} className="d-flex flex-column gap-3">
        <Form.Item name="name" label={<FieldLabel label="Batch Name" required />} rules={[
          { required: true, whitespace: true, message: 'Enter a batch name' },
          { pattern: BATCH_NAME_PATTERN, message: 'Use letters, numbers, - and _ only, with single spaces between words' },
        ]}>
          <Input aria-label="Batch Name" maxLength={BATCH_NAME_MAX} placeholder="Enter a batch name" />
        </Form.Item>
        <div className="row g-3">
          <div className="col-12 col-md-6">
            <Form.Item name="range" label={<FieldLabel label="Start and End Date" required />} rules={[{ required: true, message: 'Choose the dates' }]}>
              <DatePicker.RangePicker style={{ width: '100%' }} disabledDate={(d) => d.isBefore(dayjs().startOf('day'))} />
            </Form.Item>
          </div>
          <div className="col-12 col-md-6">
            <Form.Item name="dueDate" label={<FieldLabel label="Due Date" optional />}><DatePicker style={{ width: '100%' }} /></Form.Item>
          </div>
        </div>
        <FormButtons>
          <Button onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="primary" htmlType="submit" loading={busy}>Create Batch</Button>
        </FormButtons>
      </Form>
    </BrandModal>
  )
}
