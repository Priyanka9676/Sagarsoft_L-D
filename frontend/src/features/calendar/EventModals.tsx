import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Alert, Button, DatePicker, Form, Input, Modal, Tag } from 'antd'
import { Select } from '../../components/ui/Select'
import { Ban, BookOpen, CalendarClock, CalendarPlus, Clock, ExternalLink, Globe, MapPin, Pencil, UserRound, Users } from 'lucide-react'
import { listBatches } from '../../api/learning'
import { cancelCalendarEvent, createCalendarEvent, updateCalendarEvent } from '../../api/calendar'
import type { CalendarEvent, CalendarEventInput, CalendarEventSaved } from '../../api/types'
import { ModalTitle } from '../../components/ui/ModalTitle'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { SCHEDULABLE, TYPE_META, isDeadlineType, isOver, place, timeText } from './calendarModel'
import { dayjs, fromPicker, inZone, toPicker, zoneLabel, type Dayjs } from './zone'

const TITLE_MAX = 200
const DESCRIPTION_MAX = 2000
const LOCATION_MAX = 200
const URL_MAX = 500
const REASON_MAX = 500

/** "Sent to 12 learners." / "Nobody was notified ..." after a save. */
export function notifiedText(n: number) {
  if (n === 0) return 'No learner was notified (nobody is enrolled yet, or the notification is switched off).'
  return n === 1 ? '1 learner was notified.' : `${n} learners were notified.`
}

// ------------------------------------------------------------------------------------------------ details
export function EventDetailsModal({
  ev, zone, canManage, onClose, onEdit, onCancel,
}: {
  ev: CalendarEvent
  zone: string
  canManage: boolean
  onClose: () => void
  onEdit: () => void
  onCancel: () => void
}) {
  const [p] = place([ev], zone)
  const meta = TYPE_META[ev.eventType]
  const Icon = meta.icon
  const cancelled = ev.status === 'cancelled'
  const editable = canManage && ev.source === 'event' && !cancelled && !isOver(ev, zone)
  const when = p ? (p.allDay ? p.start.format('dddd, D MMMM YYYY') : `${p.start.format('dddd, D MMMM YYYY')} · ${timeText(p)}`) : ''

  return (
    <Modal
      open
      centered
      width={560}
      onCancel={onClose}
      title={
        <div className={`cal-type-${ev.eventType}`}>
          <ModalTitle
            icon={<Icon />}
            tone="var(--ev)"
            title={ev.title}
            titleClassName={cancelled ? 'cal-detail-title is-cancelled' : 'cal-detail-title'}
            subtitle={
              <>
                <span className="cal-detail-type">{meta.label}</span>
                {cancelled && <Tag color="red" className="m-0">Cancelled</Tag>}
                {!cancelled && ev.rescheduleCount > 0 && <Tag color="gold" className="m-0">Rescheduled</Tag>}
              </>
            }
          />
        </div>
      }
      footer={
        <div className="d-flex justify-content-between align-items-center gap-2 flex-wrap">
          <div>{editable && <Button danger icon={<Ban size={14} />} onClick={onCancel}>Cancel Event</Button>}</div>
          <div className="d-flex gap-2">
            <Button onClick={onClose}>Close</Button>
            {editable && <Button type="primary" icon={<Pencil size={14} />} onClick={onEdit}>Edit or Reschedule</Button>}
          </div>
        </div>
      }
    >
      {cancelled && (
        <Alert type="error" showIcon className="mb-3" title="This event was cancelled" description={ev.cancelReason || undefined} />
      )}
      <dl className="cal-detail-list">
        <dt><Clock aria-label="When" /></dt>
        <dd>
          <div className="cal-detail-main">{when}</div>
          {!p?.allDay && <div className="cal-detail-sub">{zoneLabel(zone)}</div>}
          {ev.previousStartsAt && !cancelled && (
            <div className="cal-detail-sub">Moved from {inZone(ev.previousStartsAt, zone).format('ddd, D MMM YYYY HH:mm')}</div>
          )}
        </dd>
        <dt><BookOpen aria-label="Course" /></dt>
        <dd>
          <div className="cal-detail-main">{ev.courseName}</div>
          <div className="cal-detail-sub">{ev.batchName ?? (ev.source === 'event' ? 'All batches' : '')}</div>
        </dd>
        {ev.location && (<><dt><MapPin aria-label="Where" /></dt><dd><div className="cal-detail-main">{ev.location}</div></dd></>)}
        {ev.meetingUrl && (
          <>
            <dt><Globe aria-label="Meeting link" /></dt>
            <dd>
              {cancelled ? <span className="cal-detail-sub">{ev.meetingUrl}</span> : (
                <a href={ev.meetingUrl} target="_blank" rel="noopener noreferrer">Join online <ExternalLink size={13} aria-hidden="true" /></a>
              )}
            </dd>
          </>
        )}
        {ev.learnerCount != null && (
          <><dt><Users aria-label="Learners" /></dt><dd><div className="cal-detail-main">{ev.learnerCount} {ev.learnerCount === 1 ? 'learner' : 'learners'}</div></dd></>
        )}
        {ev.createdByName && (
          <><dt><UserRound aria-label="Scheduled by" /></dt><dd><div className="cal-detail-main">Scheduled by {ev.createdByName}</div></dd></>
        )}
      </dl>
      {ev.description && <p className="cal-detail-description">{ev.description}</p>}
      {ev.source === 'batch' && (
        <p className="cal-detail-note">
          The completion deadline is the batch’s due date (else its end date){canManage ? ', set in Course Schedule.' : '.'}
        </p>
      )}
      {ev.enrollmentId && (
        <Link to={`/my-learning/${ev.enrollmentId}`} className="cal-detail-course-link">Open the course</Link>
      )}
    </Modal>
  )
}

// ------------------------------------------------------------------------------------------------ create / edit
interface FormValues {
  courseId?: string
  batchId?: string
  eventType: CalendarEventInput['eventType']
  title: string
  startsAt?: Dayjs
  endsAt?: Dayjs
  location?: string
  meetingUrl?: string
  description?: string
}

/** New event (`ev` absent) or editing one. A different start or end reschedules it. */
export function EventFormModal({
  ev, zone, courses, defaults, onClose, onSaved,
}: {
  ev?: CalendarEvent
  zone: string
  courses: { value: string; label: string }[]
  /** a new event: the course filtered on, and the day / hour clicked */
  defaults?: { courseId?: string; day?: string; hour?: number }
  onClose: () => void
  onSaved: (saved: CalendarEventSaved, kind: 'created' | 'rescheduled' | 'updated') => void
}) {
  const [form] = Form.useForm<FormValues>()
  const [busy, setBusy] = useState(false)
  const notify = useNotify()
  const editing = !!ev
  const courseId = Form.useWatch('courseId', form) ?? defaults?.courseId
  const eventType = Form.useWatch('eventType', form) ?? ev?.eventType ?? 'live_class'
  const startsAt = Form.useWatch('startsAt', form)
  const endsAt = Form.useWatch('endsAt', form)
  const deadline = isDeadlineType(eventType)
  const batches = useQuery(
    (signal) => listBatches({ courseId, status: 'scheduled', page: 1, pageSize: 30 }, signal),
    `calendar-batches-${courseId}`,
    !editing && !!courseId,
  )

  const initial: Partial<FormValues> = ev
    ? {
        eventType: ev.eventType as FormValues['eventType'], title: ev.title, location: ev.location ?? undefined,
        meetingUrl: ev.meetingUrl ?? undefined, description: ev.description ?? undefined,
        startsAt: ev.startsAt ? toPicker(ev.startsAt, zone) : undefined, endsAt: ev.endsAt ? toPicker(ev.endsAt, zone) : undefined,
      }
    : (() => {
        const now = dayjs().tz(zone)
        const day = defaults?.day ?? now.add(1, 'day').format('YYYY-MM-DD')
        // a day picked without an hour starts at 10:00, or at the next full hour when that has passed today
        const hour = defaults?.hour ?? (day === now.format('YYYY-MM-DD') ? Math.min(23, Math.max(10, now.hour() + 1)) : 10)
        const start = dayjs(`${day}T${String(hour).padStart(2, '0')}:00`)
        return { courseId: defaults?.courseId, eventType: 'live_class' as const, startsAt: start, endsAt: start.add(1, 'hour') }
      })()

  const sameTime = (a?: Dayjs, iso?: string | null) => (!a && !iso) || (!!a && !!iso && fromPicker(a, zone) === dayjs.utc(iso).toISOString())
  const rescheduling = editing && (!sameTime(startsAt, ev?.startsAt) || (!deadline && !sameTime(endsAt, ev?.endsAt)))

  const submit = async (v: FormValues) => {
    setBusy(true)
    try {
      const fields = {
        eventType: v.eventType, title: v.title.trim(), description: v.description?.trim() || null,
        location: v.location?.trim() || null, meetingUrl: v.meetingUrl?.trim() || null,
        startsAt: fromPicker(v.startsAt!, zone), endsAt: deadline || !v.endsAt ? null : fromPicker(v.endsAt, zone),
      }
      if (ev?.id) onSaved(await updateCalendarEvent(ev.id, fields), rescheduling ? 'rescheduled' : 'updated')
      else onSaved(await createCalendarEvent({ ...fields, courseId: Number(v.courseId), batchId: v.batchId || null }), 'created')
    } catch (e) {
      if (!notify.fieldErrors(form, e)) notify.error(e, editing ? 'Could not save the event' : 'Could not schedule the event')
    } finally {
      setBusy(false)
    }
  }

  const pastDate = (d: Dayjs) => d.isBefore(dayjs(dayjs().tz(zone).format('YYYY-MM-DD')), 'day')

  return (
    <Modal
      open
      centered
      width={640}
      title={
        <ModalTitle
          icon={editing ? <Pencil /> : <CalendarPlus />}
          title={editing ? 'Edit Event' : 'New Calendar Event'}
          subtitle={editing ? `${ev!.courseName} · ${ev!.batchName ?? 'All batches'}` : 'It shows on the calendars of the course’s learners.'}
        />
      }
      okText={!editing ? 'Schedule Event' : rescheduling ? 'Reschedule' : 'Save Changes'}
      okButtonProps={{ loading: busy }}
      onOk={() => form.submit()}
      onCancel={busy ? undefined : onClose}
      destroyOnHidden
    >
      <Form<FormValues> form={form} layout="vertical" onFinish={submit} initialValues={initial} requiredMark="optional">
        {!editing && (
          <div className="row g-3">
            <Form.Item className="col-md-7 mb-3" name="courseId" label="Course" rules={[{ required: true, message: 'Choose a course' }]}>
              <Select showSearch optionFilterProp="label" placeholder="Choose a course" options={courses}
                onChange={() => form.setFieldValue('batchId', undefined)} />
            </Form.Item>
            <Form.Item className="col-md-5 mb-3" name="batchId" label="Batch" extra="Empty: every batch of the course">
              <Select
                allowClear
                placeholder={courseId ? 'All batches' : 'Choose a course first'}
                disabled={!courseId}
                loading={batches.loading}
                options={(batches.data?.items ?? []).map((b) => ({ value: b.batchId, label: `${b.name} (${b.memberCount})` }))}
              />
            </Form.Item>
          </div>
        )}
        <div className="row g-3">
          <Form.Item className="col-md-5 mb-3" name="eventType" label="Type" rules={[{ required: true }]}>
            <Select
              options={SCHEDULABLE.map((t) => ({ value: t, label: TYPE_META[t].label }))}
              onChange={(t) => { if (isDeadlineType(t)) form.setFieldValue('endsAt', undefined) }}
            />
          </Form.Item>
          <Form.Item className="col-md-7 mb-3" name="title" label="Title" rules={[{ required: true, whitespace: true, min: 3, message: 'Enter a title of 3 characters or more' }]}>
            <Input maxLength={TITLE_MAX} placeholder={deadline ? 'e.g. Case study submission' : 'e.g. Fire drill walkthrough'} />
          </Form.Item>
        </div>
        <div className="row g-3">
          <Form.Item className="col-md-6 mb-3" name="startsAt" label={deadline ? 'Due' : 'Starts'} rules={[{ required: true, message: deadline ? 'Choose when it is due' : 'Choose when it starts' }]}>
            <DatePicker
              showTime={{ format: 'HH:mm', minuteStep: 5 }}
              format="ddd, D MMM YYYY HH:mm"
              style={{ width: '100%' }}
              disabledDate={pastDate}
              onChange={(v) => {
                // keep the length of the event when its start moves (the watched values are still the previous ones here)
                if (v && startsAt && endsAt && !deadline) form.setFieldValue('endsAt', v.add(endsAt.diff(startsAt, 'minute'), 'minute'))
              }}
            />
          </Form.Item>
          {!deadline && (
            <Form.Item
              className="col-md-6 mb-3"
              name="endsAt"
              label="Ends"
              dependencies={['startsAt']}
              rules={[
                { required: true, message: 'Choose when it ends' },
                ({ getFieldValue }) => ({
                  validator: (_, value?: Dayjs) => {
                    const start = getFieldValue('startsAt') as Dayjs | undefined
                    return !value || !start || value.isAfter(start) ? Promise.resolve() : Promise.reject(new Error('The end must be after the start'))
                  },
                }),
              ]}
            >
              <DatePicker showTime={{ format: 'HH:mm', minuteStep: 5 }} format="ddd, D MMM YYYY HH:mm" style={{ width: '100%' }} disabledDate={pastDate} />
            </Form.Item>
          )}
        </div>
        <p className="cal-zone-note"><Globe size={13} aria-hidden="true" /> Times are in your time zone, {zoneLabel(zone)}. Each learner sees them in their own.</p>
        {rescheduling && (
          <Alert type="info" showIcon icon={<CalendarClock size={16} />} className="mb-3"
            title="This reschedules the event" description="Its learners’ calendars move at once, and they are told the new and the old time." />
        )}
        <div className="row g-3">
          <Form.Item className="col-md-6 mb-3" name="location" label="Place">
            <Input maxLength={LOCATION_MAX} placeholder="e.g. Training Room 4" />
          </Form.Item>
          <Form.Item className="col-md-6 mb-3" name="meetingUrl" label="Meeting link"
            rules={[{ type: 'url', message: 'Enter a full web address starting with https://' }]}>
            <Input maxLength={URL_MAX} placeholder="https://" />
          </Form.Item>
        </div>
        <Form.Item name="description" label="Description" className="mb-0">
          <Input.TextArea rows={3} maxLength={DESCRIPTION_MAX} showCount placeholder="What should the learners prepare or bring?" />
        </Form.Item>
      </Form>
    </Modal>
  )
}

// ------------------------------------------------------------------------------------------------ cancel
export function CancelEventModal({ ev, zone, onClose, onCancelled }: {
  ev: CalendarEvent
  zone: string
  onClose: () => void
  onCancelled: (saved: CalendarEventSaved) => void
}) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const notify = useNotify()
  const [p] = place([ev], zone)

  const confirm = async () => {
    if (!ev.id) return
    setBusy(true)
    try {
      onCancelled(await cancelCalendarEvent(ev.id, reason.trim() || null))
    } catch (e) {
      notify.error(e, 'Could not cancel the event')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      centered
      width={520}
      title={
        <ModalTitle
          icon={<Ban />}
          tone="var(--tone-dc2626)"
          title="Cancel this event?"
          subtitle={p ? `${p.start.format('ddd, D MMM YYYY')} · ${timeText(p)}` : undefined}
        />
      }
      okText="Cancel Event"
      cancelText="Keep It"
      okButtonProps={{ danger: true, loading: busy }}
      onOk={confirm}
      onCancel={busy ? undefined : onClose}
    >
      <p className="cal-cancel-lead">
        <b>{ev.title}</b> stays on the calendars, marked as cancelled. Its learners are told.
      </p>
      <label htmlFor="cancel-reason" className="form-label fw-semibold">Reason <span className="tenant-muted fw-normal">(optional, sent to the learners)</span></label>
      <Input.TextArea id="cancel-reason" rows={3} maxLength={REASON_MAX} showCount value={reason} onChange={(e) => setReason(e.target.value)}
        placeholder="e.g. The trainer is unwell. A new date will follow." />
    </Modal>
  )
}
