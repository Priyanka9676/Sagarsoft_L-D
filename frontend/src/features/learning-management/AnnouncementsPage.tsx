import { useState } from 'react'
import { Button, Drawer, Switch, Tag, Tooltip } from 'antd'
import { Select } from '../../components/ui/Select'
import { Flag, Megaphone, Undo2 } from 'lucide-react'
import { listAnnouncements, withdrawAnnouncement } from '../../api/announcements'
import type { Announcement, AnnouncementAudienceType } from '../../api/types'
import { ConfirmModal } from '../../components/ui/ConfirmModal'
import { ListCard } from '../../components/ui/ListCard'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { PillToolbar } from '../../components/ui/Toolbar'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { PAGE_SIZES, useUrlFilters } from '../../hooks/useUrlFilters'
import { ContentTable } from './content/ContentTable'
import { AUDIENCE_KINDS, audienceKind, peopleText } from './announcements/audience'
import { ComposeAnnouncementModal } from './announcements/ComposeAnnouncementModal'
import { fmtDateTime } from '../../utils/dates'
import './announcements/announcements.css'

const AUDIENCE_FILTERS = AUDIENCE_KINDS.map((k) => ({ value: k.type, label: k.title }))

/**
 * Announcements: post one to everyone, to some roles (narrowed by department and location), to the learners of a course
 * or one of its batches, or to chosen people. They get it as an Announcement notification (in-app and / or e-mail, as set
 * in Notification Settings). Withdrawing one takes it out of their inboxes; e-mails already sent stay sent.
 */
export default function AnnouncementsPage() {
  const { values, set, page, pageSize } = useUrlFilters({ courseId: '', audience: '', withdrawn: '' })
  const query = {
    courseId: values.courseId, audienceType: values.audience, includeWithdrawn: values.withdrawn === '1' || undefined, page, pageSize,
  }
  const { data, loading, error, refetch } = useQuery((signal) => listAnnouncements(query, signal), JSON.stringify(query))
  const [composing, setComposing] = useState(false)
  const [viewing, setViewing] = useState<Announcement | null>(null)
  const [withdrawing, setWithdrawing] = useState<Announcement | null>(null)
  const notify = useNotify()

  const withdraw = async () => {
    if (!withdrawing) return
    try {
      await withdrawAnnouncement(withdrawing.id)
      notify.success('Announcement withdrawn', 'It has been removed from the recipients’ notifications.')
      setWithdrawing(null)
      setViewing(null)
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
            <Select<string>
              aria-label="Audience"
              allowClear
              placeholder="All audiences"
              style={{ width: 200 }}
              value={values.audience || undefined}
              options={AUDIENCE_FILTERS}
              onChange={(audience) => set({ audience: audience ?? '' })}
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
          locale={{ emptyText: 'No announcements yet. Post one to tell people something.' }}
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
            { title: 'Posted', width: 150, dataIndex: 'createdAt', render: (v: string) => <span className="text-nowrap tenant-muted">{fmtDateTime(v)}</span> },
            {
              title: 'Announcement', dataIndex: 'title',
              render: (v: string, r) => (
                <div className="min-w-0">
                  <div className="ann-title-row">
                    <button type="button" className="ann-title-btn" onClick={() => setViewing(r)} aria-label={`View ${r.title}`}>{v}</button>
                    {r.priority === 'important' && <ImportantFlag />}
                  </div>
                  <div className="tenant-muted" style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
                    {r.message.length > 140 ? `${r.message.slice(0, 140)}…` : r.message}
                  </div>
                </div>
              ),
            },
            { title: 'Audience', width: 205, dataIndex: 'audienceLabel', render: (_: string, r) => <AudienceCell a={r} /> },
            { title: 'Recipients', width: 95, dataIndex: 'recipientCount', align: 'right' },
            { title: 'Posted By', width: 125, dataIndex: 'postedByName', render: (v?: string | null) => v ?? '—' },
            {
              title: '', width: 140, key: 'actions',
              render: (_: unknown, r) =>
                r.isActive ? (
                  <Tooltip title="Remove it from the recipients’ notifications">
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
        <ComposeAnnouncementModal
          defaultCourse={values.courseId}
          onClose={() => setComposing(false)}
          onPosted={(a) => {
            setComposing(false)
            notify.success('Announcement posted', a.recipientCount === 1 ? 'Sent to 1 person.' : `Sent to ${a.recipientCount} people.`)
            refetch()
          }}
        />
      )}
      <AnnouncementDetail announcement={viewing} onClose={() => setViewing(null)} onWithdraw={setWithdrawing} />
      <ConfirmModal
        open={!!withdrawing}
        title="Withdraw this announcement?"
        okText="Withdraw"
        danger
        onConfirm={withdraw}
        onCancel={() => setWithdrawing(null)}
      >
        “{withdrawing?.title}” will be removed from the recipients’ notifications. E-mails already sent cannot be taken back.
      </ConfirmModal>
    </ListCard>
  )
}

const ImportantFlag = () => <span className="ann-flag"><Flag size={10} strokeWidth={3} />Important</span>

/** The audience of a row: the icon of its kind, who it is, and what kind of audience that is (the batch, for a course). */
function AudienceCell({ a }: { a: Announcement }) {
  const kind = audienceKind(a.audienceType)
  const Icon = kind.icon
  return (
    <div className="ann-aud">
      <span className="ann-aud-icon" aria-hidden="true"><Icon size={16} /></span>
      <div className="ann-aud-text">
        <div>{a.audienceLabel || a.courseName}</div>
        <small className="tenant-muted">{a.audienceType === 'course' ? a.batchName ?? 'Every batch' : kind.title}</small>
      </div>
    </div>
  )
}

const KIND_NAME: Record<AnnouncementAudienceType, string> = { all: 'Everyone', roles: 'By role', course: 'A course', people: 'Specific people' }

/** The whole announcement: the full message and who it went to. */
function AnnouncementDetail({ announcement: a, onClose, onWithdraw }: {
  announcement: Announcement | null
  onClose: () => void
  onWithdraw: (a: Announcement) => void
}) {
  return (
    <Drawer open={!!a} onClose={onClose} width={480} destroyOnHidden title="Announcement">
      {a && (
        <>
          <div className="ann-title-row mb-1">
            <h3 className="mb-0" style={{ fontSize: 18, fontWeight: 700, overflowWrap: 'anywhere' }}>{a.title}</h3>
            {a.priority === 'important' && <ImportantFlag />}
            {!a.isActive && <Tag>Withdrawn</Tag>}
          </div>
          <p className="ann-detail-message">{a.message}</p>
          <dl className="ann-detail-grid">
            <dt>Audience</dt>
            <dd><AudienceCell a={a} /></dd>
            <dt>Type</dt>
            <dd>{KIND_NAME[a.audienceType]}</dd>
            <dt>Recipients</dt>
            <dd>{peopleText(a.recipientCount)}</dd>
            <dt>Posted by</dt>
            <dd>{a.postedByName ?? '—'}</dd>
            <dt>Posted on</dt>
            <dd>{fmtDateTime(a.createdAt)}</dd>
          </dl>
          {a.isActive && (
            <div className="mt-4">
              <Button icon={<Undo2 size={14} />} onClick={() => onWithdraw(a)}>Withdraw</Button>
            </div>
          )}
        </>
      )}
    </Drawer>
  )
}
