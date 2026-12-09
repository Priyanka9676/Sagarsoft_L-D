/**
 * Keeps the bell and the My Notifications page in step: whoever changes the read state announces the new unread count
 * (or just that it changed), and the other listens. One app-wide EventTarget, no context needed.
 */
const bus = new EventTarget()
const EVENT = 'inbox-changed'

export type InboxSource = 'bell' | 'page'
interface Detail { unreadCount?: number; source?: InboxSource }

/** `unreadCount` when the caller knows it (the API returns it after every change); undefined: ask the server.
 * `source` lets a listener ignore its own announcements. */
export function announceInboxChange(unreadCount?: number, source?: InboxSource) {
  bus.dispatchEvent(new CustomEvent<Detail>(EVENT, { detail: { unreadCount, source } }))
}

/** Listens to changes made by anyone but `self`. Returns the unsubscribe function (an effect's cleanup). */
export function onInboxChange(listener: (unreadCount: number | undefined) => void, self?: InboxSource): () => void {
  const handler = (e: Event) => {
    const d = (e as CustomEvent<Detail>).detail
    if (!self || d.source !== self) listener(d.unreadCount)
  }
  bus.addEventListener(EVENT, handler)
  return () => bus.removeEventListener(EVENT, handler)
}

/** "just now", "5 min ago", "3 h ago", "yesterday", then the date. */
export function timeAgo(iso: string, now = Date.now()): string {
  const then = new Date(iso).getTime()
  const minutes = Math.round((now - then) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  if (days === 1) return 'yesterday'
  if (days < 7) return `${days} days ago`
  return new Date(iso).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })
}
