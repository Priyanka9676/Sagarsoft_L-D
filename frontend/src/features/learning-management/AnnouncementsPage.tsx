import { useState } from 'react'
import { Button, Form, Input, Modal, Switch, Tag, Tooltip } from 'antd'
import { Select } from '../../components/ui/Select'
import { Megaphone, Undo2 } from 'lucide-react'
import { listBatches, listCourses } from '../../api/learning'
import { listAnnouncements, postAnnouncement, withdrawAnnouncement } from '../../api/announcements'
import type { Announcement, AnnouncementInput, Course } from '../../api/types'
import { ConfirmModal } from '../../components/ui/ConfirmModal'
import { ListCard } from '../../components/ui/ListCard'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { PillToolbar } from '../../components/ui/Toolbar'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { PAGE_SIZES, useUrlFilters } from '../../hooks/useUrlFilters'
import { ContentTable } from './content/ContentTable'
import { fmtDateTime } from '../../utils/dates'

const TITLE_MAX = 200
const MESSAGE_MAX = 5000

const courseList = (r: Course[] | { items: Course[] } | undefined): Course[] => (Array.isArray(r) ? r : r?.items ?? [])

/**
 * Course announcements: post one to the learners of a course, or of one of its batches. They get it as a Course
 * Announcement notification (in-app and / or e-mail, as set in Notification Settings). Withdrawing one takes it out of
 * their inboxes; e-mails already sent stay sent.
 */
export default function AnnouncementsPage() {
  const { values, set, page, pageSize } = useUrlFilters({ courseId: '', withdrawn: '' })
  const query = { courseId: values.courseId, includeWithdrawn: values.withdrawn === '1' || undefined, page, pageSize }
  const { data, loading, error, refetch } = useQuery((signal) => listAnnouncements(query, signal), JSON.stringify(query))
  const courses = useQuery(listCourses, 'courses')
  const [composing, setComposing] = useState(false)
  const [withdrawing, setWithdrawing] = useState<Announcement | null>(null)
  const notify = useNotify()
  const options = courseList(courses.data).map((c) => ({ value: String(c.id), label: c.name }))

  const withdraw = async () => {
    if (!withdrawing) return
    try {
      await withdrawAnnouncement(withdrawing.id)
      notify.success('Announcement withdrawn', 'It has been removed from the learners’ notifications.')
      setWithdrawing(null)
      refetch()
    } catch (e) {
      notify.error(e, 'Could not withdraw')
    }
  }

  return (
    <ListCard>
      <PillToolbar
        newLabel="New Announcement"
        newIcon={<Megaphone size={16} />}
        onNew={() => setComposing(true)}
        extra={
          <div className="d-flex align-items-center gap-3 flex-wrap">
            <Select
              aria-label="Course"
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="All courses"
              style={{ width: 260 }}
              loading={courses.loading}
              value={values.courseId || undefined}
              options={options}
              onChange={(courseId) => set({ courseId: courseId ?? '' })}
            />
            <label className="d-flex align-items-center gap-2 mb-0">
              <Switch size="small" checked={values.withdrawn === '1'} onChange={(on) => set({ withdrawn: on ? '1' : '' })} aria-label="Show withdrawn" />
              Show withdrawn
            </label>
          </div>
        }
      />
      {loading && !data ? (
        <LoadingBlock />
      ) : error && !data ? (
        <ErrorBlock error={error} onRetry={refetch} />
      ) : (
        <ContentTable<Announcement>
          rowKey="id"
          dataSource={data?.items ?? []}
          loading={loading}
          locale={{ emptyText: 'No announcements yet. Post one to tell a course’s learners something.' }}
          pagination={{
            current: data?.page ?? page,
            pageSize: data?.pageSize ?? pageSize,
            total: data?.total ?? 0,
            showSizeChanger: true,
            pageSizeOptions: PAGE_SIZES.map(String),
            onChange: (p, s) => set({ page: String(p), pageSize: String(s) }),
            showTotal: (total, [from, to]) => (total === 0 ? '0 items' : `Showing ${from}–${to} of ${total} ${total === 1 ? 'item' : 'items'}`),
          }}
          columns={[
            { title: 'Posted', width: 180, dataIndex: 'createdAt', render: (v: string) => <span className="text-nowrap tenant-muted">{fmtDateTime(v)}</span> },
            {
              title: 'Announcement', dataIndex: 'title',
              render: (v: string, r) => (
                <div className="min-w-0">
                  <div className="fw-semibold">{v}</div>
                  <div className="tenant-muted" style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
                    {r.message.length > 160 ? `${r.message.slice(0, 160)}…` : r.message}
                  </div>
                </div>
              ),
            },
            {
              title: 'Course', width: 240, dataIndex: 'courseName',
              render: (v: string, r) => (<div><div>{v}</div><small className="tenant-muted">{r.batchName ?? 'Every batch'}</small></div>),
            },
            { title: 'Recipients', width: 110, dataIndex: 'recipientCount', align: 'right' },
            { title: 'Posted By', width: 160, dataIndex: 'postedByName', render: (v?: string | null) => v ?? '—' },
            {
              title: '', width: 120, key: 'actions',
              render: (_: unknown, r) =>
                r.isActive ? (
                  <Tooltip title="Remove it from the learners’ notifications">
                    <Button size="small" icon={<Undo2 size={14} />} onClick={() => setWithdrawing(r)} aria-label={`Withdraw ${r.title}`}>Withdraw</Button>
                  </Tooltip>
                ) : (
                  <Tag>Withdrawn</Tag>
                ),
            },
          ]}
        />
      )}

      {composing && (
        <ComposeModal
          courses={options}
          defaultCourse={values.courseId}
          onClose={() => setComposing(false)}
          onPosted={(a) => {
            setComposing(false)
            notify.success('Announcement posted', a.recipientCount === 1 ? 'Sent to 1 person.' : `Sent to ${a.recipientCount} people.`)
            refetch()
          }}
        />
      )}
      <ConfirmModal
        open={!!withdrawing}
        title="Withdraw this announcement?"
        okText="Withdraw"
        danger
        onConfirm={withdraw}
        onCancel={() => setWithdrawing(null)}
      >
        “{withdrawing?.title}” will be removed from the learners’ notifications. E-mails already sent cannot be taken back.
      </ConfirmModal>
    </ListCard>
  )
}

interface FormValues { courseId?: string; batchId?: string; title: string; message: string }

function ComposeModal({
  courses, defaultCourse, onClose, onPosted,
}: { courses: { value: string; label: string }[]; defaultCourse: string; onClose: () => void; onPosted: (a: Announcement) => void }) {
  const [form] = Form.useForm<FormValues>()
  const [busy, setBusy] = useState(false)
  const notify = useNotify()
  const courseId = Form.useWatch('courseId', form) ?? (defaultCourse || undefined)
  const batches = useQuery(
    (signal) => listBatches({ courseId, status: 'scheduled', page: 1, pageSize: 30 }, signal),
    `announce-batches-${courseId}`,
    !!courseId,
  )

  const submit = async (v: FormValues) => {
    setBusy(true)
    try {
      const body: AnnouncementInput = { courseId: Number(v.courseId), batchId: v.batchId || null, title: v.title.trim(), message: v.message.trim() }
      onPosted(await postAnnouncement(body))
    } catch (e) {
      if (!notify.fieldErrors(form, e)) notify.error(e, 'Could not post the announcement')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      centered
      width={620}
      title="New Announcement"
      okText="Post Announcement"
      okButtonProps={{ loading: busy }}
      onOk={() => form.submit()}
      onCancel={busy ? undefined : onClose}
      destroyOnHidden
    >
      <Form<FormValues> form={form} layout="vertical" onFinish={submit} initialValues={{ courseId: defaultCourse || undefined }}>
        <Form.Item name="courseId" label="Course" rules={[{ required: true, message: 'Choose a course' }]}>
          <Select showSearch optionFilterProp="label" placeholder="Choose a course" options={courses}
            onChange={() => form.setFieldValue('batchId', undefined)} />
        </Form.Item>
        <Form.Item name="batchId" label="Batch" extra="Leave empty to reach every learner of the course.">
          <Select
            allowClear
            placeholder={courseId ? 'Every batch' : 'Choose a course first'}
            disabled={!courseId}
            loading={batches.loading}
            options={(batches.data?.items ?? []).map((b) => ({ value: b.batchId, label: `${b.name} (${b.memberCount} learners)` }))}
          />
        </Form.Item>
        <Form.Item name="title" label="Title" rules={[{ required: true, whitespace: true, min: 3, message: 'Enter a title of 3 characters or more' }]}>
          <Input maxLength={TITLE_MAX} showCount placeholder="e.g. Live session moved to Friday" />
        </Form.Item>
        <Form.Item name="message" label="Message" rules={[{ required: true, whitespace: true, message: 'Enter the message' }]}>
          <Input.TextArea rows={6} maxLength={MESSAGE_MAX} showCount placeholder="What do the learners need to know?" />
        </Form.Item>
      </Form>
    </Modal>
  )
}
