import { useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { setNotificationRead } from '../../../api/notifications'
import type { InboxItem } from '../../../api/types'
import { announceInboxChange, type InboxSource } from './inboxSync'

/**
 * Opening a notification marks it read (without waiting: a failure only leaves it unread) and goes where it leads.
 * `onRead` lets the caller update its own list straight away.
 */
export function useOpenNotification(source: InboxSource, onRead?: (item: InboxItem) => void) {
  const navigate = useNavigate()
  return useCallback(
    (item: InboxItem) => {
      if (!item.isRead) {
        onRead?.(item)
        setNotificationRead(item.id, true).then(() => announceInboxChange(undefined, source), () => undefined)
      }
      // only paths of this app: a link is never followed off-site
      if (item.link && item.link.startsWith('/') && !item.link.startsWith('//')) navigate(item.link)
    },
    [navigate, onRead, source],
  )
}
