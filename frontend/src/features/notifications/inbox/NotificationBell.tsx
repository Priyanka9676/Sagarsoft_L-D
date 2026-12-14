import { useCallback, useEffect, useState } from 'react'
import { Badge, Button, Popover, Tooltip } from 'antd'
import { ArrowRight, Bell, BellOff, Check, CheckCheck, RotateCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { getUnreadCount, listMyNotifications, markAllNotificationsRead, setNotificationRead } from '../../../api/notifications'
import type { InboxItem } from '../../../api/types'
import { useNotify } from '../../../hooks/useNotify'
import { announceInboxChange, onInboxChange } from './inboxSync'
import { NotificationItem } from './NotificationItem'
import { useOpenNotification } from './useOpenNotification'

/** How often the unread count is asked for while the tab is visible (it is also asked for when the tab comes back). */
export const POLL_MS = 60_000
const PANEL_SIZE = 10

type PanelFilter = 'all' | 'unread'

/** "Today", "Yesterday" or "Earlier", by the viewer's own calendar day. */
function dayGroup(iso: string, now = new Date()): string {
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const t = new Date(iso).getTime()
  if (t >= startOfToday) return 'Today'
  if (t >= startOfToday - 86_400_000) return 'Yesterday'
  return 'Earlier'
}

/** Newest first, cut into runs of the same day group. */
function byDay(items: InboxItem[]): { label: string; items: InboxItem[] }[] {
  const groups: { label: string; items: InboxItem[] }[] = []
  for (const n of items) {
    const label = dayGroup(n.createdAt)
    const last = groups[groups.length - 1]
    if (last?.label === label) last.items.push(n)
    else groups.push({ label, items: [n] })
  }
  return groups
}

/**
 * The top bar's bell: the unread count as a badge, and on click the latest notifications (all or unread only), grouped by
 * day, with "Mark all as read", a quick "mark as read" on each, and a link to the full list. Every signed-in user has one
 * (no privilege needed).
 */
export function NotificationBell() {
  const [unread, setUnread] = useState(0)
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState<PanelFilter>('all')
  const [items, setItems] = useState<InboxItem[] | null>(null)
  const [panelError, setPanelError] = useState<string | null>(null)
  const notify = useNotify()

  const refreshCount = useCallback((signal?: AbortSignal) => {
    getUnreadCount(signal).then((r) => setUnread(r.unreadCount), () => undefined) // a missed poll is not worth a toast
  }, [])

  // the first count, then a poll while the tab is visible, and again whenever the tab comes back
  useEffect(() => {
    const ac = new AbortController()
    refreshCount(ac.signal)
    const timer = window.setInterval(() => { if (!document.hidden) refreshCount() }, POLL_MS)
    const onVisible = () => { if (!document.hidden) refreshCount() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { ac.abort(); window.clearInterval(timer); document.removeEventListener('visibilitychange', onVisible) }
  }, [refreshCount])

  // read / unread changes made elsewhere (the My Notifications page)
  useEffect(() => onInboxChange((count) => { if (count === undefined) refreshCount(); else setUnread(count) }, 'bell'), [refreshCount])

  const loadPanel = useCallback((status: PanelFilter, signal?: AbortSignal) => {
    listMyNotifications({ status, page: 1, pageSize: PANEL_SIZE }, signal).then(
      (r) => { setItems(r.items); setUnread(r.unreadCount); setPanelError(null) },
      (e: Error) => { if (e.name !== 'AbortError') { setItems([]); setPanelError('We could not load your notifications.') } },
    )
  }, [])

  // the panel's list, read each time it opens or the tab changes
  useEffect(() => {
    if (!open) return
    const ac = new AbortController()
    loadPanel(filter, ac.signal)
    return () => ac.abort()
  }, [open, filter, loadPanel])

  /** Shows one as read or unread straight away; the unread count moves with it. */
  const setLocalRead = useCallback((item: InboxItem, isRead: boolean) => {
    setItems((list) => list?.map((n) => (n.id === item.id ? { ...n, isRead } : n)) ?? null)
    setUnread((n) => Math.max(0, n + (isRead ? -1 : 1)))
  }, [])
  const openItem = useOpenNotification('bell', useCallback((item: InboxItem) => setLocalRead(item, true), [setLocalRead]))

  const readOne = async (item: InboxItem) => {
    setLocalRead(item, true)
    try {
      await setNotificationRead(item.id, true)
      announceInboxChange(undefined, 'bell')
    } catch (e) {
      setLocalRead(item, false)
      notify.error(e)
    }
  }

  const readAll = async () => {
    try {
      const r = await markAllNotificationsRead()
      setItems((list) => list?.map((n) => ({ ...n, isRead: true })) ?? null)
      setUnread(r.unreadCount)
      announceInboxChange(r.unreadCount, 'bell')
    } catch (e) {
      notify.error(e)
    }
  }

  const showTab = (next: PanelFilter) => {
    if (next === filter) return
    setItems(null)
    setPanelError(null)
    setFilter(next)
  }
  const retry = () => { setItems(null); setPanelError(null); loadPanel(filter) }

  let body
  if (items === null) {
    body = (
      <div className="notif-skeleton" role="status" aria-busy="true" aria-label="Loading notifications">
        {[0, 1, 2].map((i) => (
          <div key={i} className="notif-skeleton-row">
            <span className="notif-skeleton-avatar" />
            <span className="notif-skeleton-lines"><span /><span /><span /></span>
          </div>
        ))}
      </div>
    )
  } else if (panelError) {
    body = (
      <div className="notif-state" role="alert">
        <span className="notif-state-icon is-error"><BellOff size={22} aria-hidden="true" /></span>
        <strong>{panelError}</strong>
        <Button size="small" icon={<RotateCw size={14} />} onClick={retry}>Try again</Button>
      </div>
    )
  } else if (items.length === 0) {
    body = filter === 'unread' ? (
      <div className="notif-state">
        <span className="notif-state-icon is-done"><CheckCheck size={22} aria-hidden="true" /></span>
        <strong>You’re all caught up</strong>
        <span>No unread notifications.</span>
      </div>
    ) : (
      <div className="notif-state">
        <span className="notif-state-icon"><Bell size={22} aria-hidden="true" /></span>
        <strong>No notifications yet</strong>
        <span>You have no notifications.</span>
      </div>
    )
  } else {
    body = byDay(items).map((g) => (
      <section key={g.label} className="notif-day" aria-label={g.label}>
        <div className="notif-day-label">{g.label}</div>
        {g.items.map((n) => (
          <NotificationItem
            key={n.id}
            item={n}
            compact
            onOpen={(item) => { setOpen(false); openItem(item) }}
            actions={!n.isRead && (
              <Tooltip title="Mark as read" placement="left">
                <button type="button" className="notif-quick" aria-label={`Mark as read: ${n.title}`} onClick={() => readOne(n)}>
                  <Check size={14} aria-hidden="true" />
                </button>
              </Tooltip>
            )}
          />
        ))}
      </section>
    ))
  }

  const panel = (
    <div className="notif-panel" role="dialog" aria-label="Notifications">
      <div className="notif-panel-head">
        <strong className="notif-panel-title">Notifications</strong>
        {unread > 0 && (
          <button type="button" className="notif-readall" onClick={readAll}>
            <CheckCheck size={15} aria-hidden="true" /> Mark all as read
          </button>
        )}
      </div>
      <div className="notif-tabs" role="tablist" aria-label="Show">
        {(['all', 'unread'] as const).map((f) => (
          <button
            key={f}
            type="button"
            role="tab"
            aria-selected={filter === f}
            className={`notif-tab${filter === f ? ' is-active' : ''}`}
            onClick={() => showTab(f)}
          >
            {f === 'all' ? 'All' : 'Unread'}
            {f === 'unread' && unread > 0 && <span className="notif-tab-count">{unread > 99 ? '99+' : unread}</span>}
          </button>
        ))}
      </div>
      <div className="notif-panel-list">{body}</div>
      <Link to="/notifications" className="notif-panel-foot" onClick={() => setOpen(false)}>
        View all notifications <ArrowRight size={14} aria-hidden="true" />
      </Link>
    </div>
  )

  const label = unread ? `Notifications, ${unread} unread` : 'Notifications'
  return (
    <Popover
      content={panel}
      trigger="click"
      placement="bottomRight"
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) { setItems(null); setPanelError(null); setFilter('all') }
      }}
      classNames={{ root: 'notif-popover' }}
      arrow={false}
    >
      <Badge count={unread} overflowCount={99} size="small" offset={[-4, 4]}>
        <button type="button" className="lms-icon-btn" aria-label={label} aria-haspopup="dialog" aria-expanded={open}>
          <Bell size={16} />
        </button>
      </Badge>
    </Popover>
  )
}
