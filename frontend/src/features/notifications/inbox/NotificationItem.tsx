import { createElement, type ReactNode } from 'react'
import { Tooltip } from 'antd'
import type { InboxItem } from '../../../api/types'
import { typeIcon, typeTone } from './eventLook'
import { timeAgo } from './inboxSync'
import { fmtDateTime } from '../../../utils/dates'
import './notifications.css'

/**
 * One in-app notification: the type's icon, title, message, type and time, and an unread dot. Clicking it (or Enter)
 * opens it; `actions` sit on the right (in the bell's compact list they show on hover). The title and message are plain
 * text from the server and are rendered as text (never as HTML).
 */
export function NotificationItem({
  item, onOpen, actions, compact = false,
}: { item: InboxItem; onOpen: (item: InboxItem) => void; actions?: ReactNode; compact?: boolean }) {
  const cls = ['notif-item', item.isRead ? '' : 'is-unread', compact ? 'is-compact' : '', actions ? 'has-actions' : ''].filter(Boolean).join(' ')
  return (
    <div className={cls}>
      <span className={`notif-avatar tone-${typeTone(item.eventType)}`} aria-hidden="true">
        {createElement(typeIcon(item.eventType), { size: compact ? 17 : 18 })}
      </span>
      <div
        className="notif-body"
        role="button"
        tabIndex={0}
        aria-label={`${item.isRead ? '' : 'Unread: '}${item.title}`}
        onClick={() => onOpen(item)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(item) } }}
      >
        <div className="notif-title">{item.title}</div>
        {item.message && <div className="notif-message">{item.message}</div>}
        <div className="notif-meta">
          <span>{item.eventName}</span>
          <span className="notif-sep" aria-hidden="true" />
          <Tooltip title={fmtDateTime(item.createdAt)}>
            <time dateTime={item.createdAt}>{timeAgo(item.createdAt)}</time>
          </Tooltip>
        </div>
      </div>
      <div className="notif-end">
        {!item.isRead && <span className="notif-dot" aria-hidden="true" />}
        {actions && <div className="notif-actions">{actions}</div>}
      </div>
    </div>
  )
}
