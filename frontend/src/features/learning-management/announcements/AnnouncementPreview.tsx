import { Bell, Eye, Flag, Mail, Megaphone, TriangleAlert } from 'lucide-react'
import type { AnnouncementPriority, AudiencePreview } from '../../../api/types'
import './announcements.css'

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('')

interface Props {
  /** null while the audience is not complete */
  preview: AudiencePreview | null
  loading: boolean
  title: string
  message: string
  priority: AnnouncementPriority
}

/** Beside the compose form: how many people it reaches, how they are told, and the notification as they will see it. */
export function AnnouncementPreview({ preview, loading, title, message, priority }: Props) {
  const count = preview?.count ?? 0
  const more = Math.max(0, count - (preview?.sample.length ?? 0))
  return (
    <aside className="cf-preview ann-preview" aria-label="Live preview">
      <div className="cf-preview-label"><Eye size={13} /> Live preview</div>

      <div className={`ann-reach${loading ? ' is-loading' : ''}`} role="status" aria-live="polite">
        {preview ? (
          <>
            <div className="ann-reach-count">
              <b>{count}</b>
              <span>{count === 1 ? 'person' : 'people'} will get this</span>
            </div>
            <div className="ann-reach-label">{preview.label}</div>
            {count > 0 && (
              <div className="ann-stack" aria-label={`Includes ${preview.sample.join(', ')}`}>
                {preview.sample.slice(0, 5).map((n) => <span key={n} className="ann-avatar" title={n}>{initials(n)}</span>)}
                {more > 0 && <span className="ann-stack-more">+{more} more</span>}
              </div>
            )}
            <div className="ann-channels">
              <span className={`ann-channel${preview.inApp && preview.enabled ? ' is-on' : ''}`}><Bell size={12} /> In-app</span>
              <span className={`ann-channel${preview.email && preview.enabled ? ' is-on' : ''}`}><Mail size={12} /> E-mail</span>
            </div>
            {!preview.enabled && (
              <p className="ann-warn"><TriangleAlert size={14} />Announcements are switched off in Notification Settings, so nobody would get this.</p>
            )}
            {preview.enabled && count === 0 && (
              <p className="ann-warn"><TriangleAlert size={14} />Nobody matches this audience yet.</p>
            )}
            {preview.enabled && count > 0 && !preview.email && (
              <p className="ann-note-line">E-mail is off or not connected, so it goes to the app inbox only.</p>
            )}
          </>
        ) : (
          <p className="ann-reach-empty">Choose who this is for and you will see how many people it reaches.</p>
        )}
      </div>

      <div className="ann-inbox" aria-hidden="true">
        <span className="ann-inbox-icon"><Megaphone size={16} /></span>
        <div className="ann-inbox-body">
          <div className="ann-inbox-title">
            {priority === 'important' && <span className="ann-flag"><Flag size={10} strokeWidth={3} />Important</span>}
            <span className={title.trim() ? '' : 'is-empty'}>{title.trim() || 'Your announcement title'}</span>
          </div>
          <p className={message.trim() ? '' : 'is-empty'}>{message.trim() || 'The message appears here, line breaks included.'}</p>
          <small>Just now</small>
        </div>
      </div>
      <p className="cf-preview-note">How it looks in the notification bell.</p>
    </aside>
  )
}
