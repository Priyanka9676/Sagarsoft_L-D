import { useCallback, useEffect, useState } from 'react'
import { Button, Pagination, Segmented, Tooltip } from 'antd'
import { CheckCheck, MailCheck, MailOpen, Trash2 } from 'lucide-react'
import { dismissNotification, listMyNotifications, markAllNotificationsRead, setNotificationRead } from '../../../api/notifications'
import type { InboxFilter, InboxItem, InboxPage } from '../../../api/types'
import { ListCard } from '../../../components/ui/ListCard'
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../../components/ui/State'
import { useNotify } from '../../../hooks/useNotify'
import { useQuery } from '../../../hooks/useQuery'
import { PAGE_SIZES, useUrlFilters } from '../../../hooks/useUrlFilters'
import { announceInboxChange, onInboxChange } from './inboxSync'
import { NotificationItem } from './NotificationItem'
import { useOpenNotification } from './useOpenNotification'

const FILTERS: { label: string; value: InboxFilter }[] = [
  { label: 'All', value: 'all' },
  { label: 'Unread', value: 'unread' },
  { label: 'Read', value: 'read' },
]
const EMPTY: Record<InboxFilter, string> = {
  all: 'You have no notifications.',
  unread: 'You are all caught up: no unread notifications.',
  read: 'No read notifications.',
}

/** Every in-app notification of the signed-in user: filter by read state, mark read / unread, dismiss, mark all read. */
export default function MyNotificationsPage() {
  const { values, set, page, pageSize } = useUrlFilters({ status: 'all' })
  const filter = (FILTERS.find((f) => f.value === values.status)?.value ?? 'all') as InboxFilter
  const query = { status: filter, page, pageSize }
  const { data, loading, error, refetch } = useQuery((signal) => listMyNotifications(query, signal), JSON.stringify(query))
  // the server's page, with this page's own changes applied on top until the next read
  const [shown, setShown] = useState<InboxPage | undefined>(data)
  const [seen, setSeen] = useState(data)
  if (seen !== data) { setSeen(data); setShown(data) }
  const notify = useNotify()

  // the bell changed something ("Mark all as read" there): read again
  useEffect(() => onInboxChange(() => refetch(), 'page'), [refetch])

  const patchItem = useCallback((id: number, change: Partial<InboxItem>, unreadDelta: number) => {
    setShown((p) => p && {
      ...p, unreadCount: Math.max(0, p.unreadCount + unreadDelta), items: p.items.map((n) => (n.id === id ? { ...n, ...change } : n)),
    })
  }, [])
  const openItem = useOpenNotification('page', useCallback((item: InboxItem) => patchItem(item.id, { isRead: true }, -1), [patchItem]))

  const toggleRead = async (item: InboxItem) => {
    const isRead = !item.isRead
    patchItem(item.id, { isRead }, isRead ? -1 : 1)
    try {
      await setNotificationRead(item.id, isRead)
      announceInboxChange(undefined, 'page')
    } catch (e) {
      patchItem(item.id, { isRead: item.isRead }, isRead ? 1 : -1)
      notify.error(e)
    }
  }

  const dismiss = async (item: InboxItem) => {
    try {
      await dismissNotification(item.id)
      announceInboxChange(undefined, 'page')
      // the last item of a later page: step back a page rather than show an empty one
      if (shown && shown.items.length === 1 && page > 1) set({ page: String(page - 1) })
      else refetch()
    } catch (e) {
      notify.error(e)
    }
  }

  const readAll = async () => {
    try {
      const r = await markAllNotificationsRead()
      announceInboxChange(r.unreadCount, 'page')
      notify.success(r.updated === 1 ? '1 notification marked as read.' : `${r.updated} notifications marked as read.`)
      refetch()
    } catch (e) {
      notify.error(e)
    }
  }

  const unread = shown?.unreadCount ?? 0
  return (
    <ListCard>
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 p-3 border-bottom">
        <Segmented<InboxFilter>
          aria-label="Show"
          options={FILTERS.map((f) => ({ ...f, label: f.value === 'unread' && unread ? `Unread (${unread})` : f.label }))}
          value={filter}
          onChange={(status) => set({ status })}
        />
        <Button icon={<CheckCheck size={16} />} disabled={!unread} onClick={readAll}>Mark all as read</Button>
      </div>
      {loading && !shown ? (
        <LoadingBlock />
      ) : error && !shown ? (
        <ErrorBlock error={error} onRetry={refetch} />
      ) : !shown?.items.length ? (
        <EmptyBlock text={EMPTY[filter]} />
      ) : (
        <>
          <div aria-busy={loading}>
            {shown.items.map((n) => (
              <NotificationItem
                key={n.id}
                item={n}
                onOpen={openItem}
                actions={
                  <>
                    <Tooltip title={n.isRead ? 'Mark as unread' : 'Mark as read'}>
                      <Button
                        type="text"
                        size="small"
                        aria-label={n.isRead ? `Mark as unread: ${n.title}` : `Mark as read: ${n.title}`}
                        icon={n.isRead ? <MailOpen size={16} /> : <MailCheck size={16} />}
                        onClick={() => toggleRead(n)}
                      />
                    </Tooltip>
                    <Tooltip title="Remove">
                      <Button type="text" size="small" aria-label={`Remove: ${n.title}`} icon={<Trash2 size={16} />} onClick={() => dismiss(n)} />
                    </Tooltip>
                  </>
                }
              />
            ))}
          </div>
          <div className="d-flex justify-content-end p-3 border-top">
            <Pagination
              current={shown.page}
              pageSize={shown.pageSize}
              total={shown.total}
              showSizeChanger
              pageSizeOptions={PAGE_SIZES.map(String)}
              onChange={(p, s) => set({ page: String(p), pageSize: String(s) })}
              showTotal={(total, [from, to]) => `Showing ${from}–${to} of ${total}`}
            />
          </div>
        </>
      )}
    </ListCard>
  )
}
