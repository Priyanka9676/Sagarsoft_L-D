import { createElement, useState, type ReactNode } from 'react'
import { Button, Input, Switch, Tooltip } from 'antd'
import { ArrowLeft, Bell, ChevronLeft, ChevronRight, Mail, Search, SearchX } from 'lucide-react'
import { getNotificationConfig, updateNotificationType } from '../../../api/notifications'
import type { NotificationType, RecipientGroup } from '../../../api/types'
import { CALENDAR_ENABLED } from '../../flags'
import { confirmDialog } from '../../../components/ui/confirmOptions'
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../../components/ui/State'
import { useNotify } from '../../../hooks/useNotify'
import { useQuery } from '../../../hooks/useQuery'
import { GROUP_ICONS, TRIGGER_GROUPS, dayLabel, typeIcon } from './meta'
import { TypeEditor } from './TypeEditor'
import './notificationSettings.css'

type Filter = 'all' | 'on' | 'paused' | 'custom'
const FILTERS: { key: Filter; label: string; test: (t: NotificationType) => boolean }[] = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'on', label: 'On', test: (t) => t.isEnabled },
  { key: 'paused', label: 'Paused', test: (t) => !t.isEnabled },
  { key: 'custom', label: 'Customised', test: (t) => t.isCustomized },
]

/**
 * Notification Settings. Notifications appear under the bell in the top bar (and by e-mail where it is chosen).
 * The overview is one list per group (how it is sent), a row per type with when, to whom, how and a quick on / off
 * switch; search and filters narrow it. A row opens that type full width (recipients, reminder days and texts).
 */
export default function NotificationSettingsPage() {
  const { data, error, loading, refetch } = useQuery(getNotificationConfig, 'notification-config')
  const [editing, setEditing] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  // a saved or switched type replaces its card here straight away, without reading everything again
  const [saved, setSaved] = useState<Record<string, NotificationType>>({})
  const [seen, setSeen] = useState(data)
  if (seen !== data) { setSeen(data); setSaved({}) }
  const [dirty, setDirty] = useState(false)
  const [toggling, setToggling] = useState<string | null>(null)
  const notify = useNotify()

  if (loading && !data) return <LoadingBlock />
  if (error && !data) return <ErrorBlock error={error} onRetry={refetch} />
  if (!data?.types.length) return <EmptyBlock text="No notification types are configured." />

  // The calendar's messages are hidden with the Calendar screen (features/flags).
  const types = data.types.filter((t) => CALENDAR_ENABLED || !t.eventType.startsWith('calendar_event_')).map((t) => saved[t.eventType] ?? t)
  const grouped = TRIGGER_GROUPS.map((g) => ({ ...g, list: types.filter((t) => t.trigger === g.trigger) })).filter((g) => g.list.length)
  const ordered = grouped.flatMap((g) => g.list)
  const selected = editing ? types.find((t) => t.eventType === editing) ?? null : null
  const groupNames = Object.fromEntries(data.recipientGroups.map((g) => [g.code, g.name]))
  const onSaved = (t: NotificationType) => setSaved((s) => ({ ...s, [t.eventType]: t }))
  const enabledCount = types.filter((t) => t.isEnabled).length
  const customisedCount = types.filter((t) => t.isCustomized).length

  /** Runs `then` straight away, or after confirming that the unsaved changes of the open type are dropped. */
  const leave = (then: () => void) => {
    if (!dirty) { then(); return }
    // the app's own confirmation popup (confirmDialog), so it looks like every other one
    confirmDialog({
      title: 'Discard unsaved changes?',
      content: `Your changes to ${selected?.name ?? 'this notification'} have not been saved.`,
      okText: 'Discard',
      okButtonProps: { danger: true },
      cancelText: 'Keep editing',
      onOk: () => { setDirty(false); then() },
    })
  }
  const openType = (key: string) => { if (key !== editing) leave(() => setEditing(key)) }
  const backToList = () => leave(() => setEditing(null))

  /** On / off saves straight away, from a card or from the editor's header. */
  const toggle = async (t: NotificationType, isEnabled: boolean) => {
    setToggling(t.eventType)
    onSaved({ ...t, isEnabled })
    try {
      const r = await updateNotificationType(t.eventType, { isEnabled })
      onSaved({ ...t, isEnabled: r.isEnabled, isCustomized: r.isCustomized })
      notify.success(`${t.name} ${isEnabled ? 'switched on' : 'switched off'}.`)
    } catch (e) {
      onSaved(t)
      notify.error(e, 'Could not change it')
    } finally {
      setToggling(null)
    }
  }

  if (selected) {
    const at = ordered.findIndex((t) => t.eventType === selected.eventType)
    const prev = ordered[at - 1]
    const next = ordered[at + 1]
    return (
      <div className="ns-page">
        <div className="ns-edit-bar">
          <Button type="text" className="ns-back" icon={<ArrowLeft size={16} />} onClick={backToList}>All notifications</Button>
          <span className="ns-edit-crumb" aria-hidden="true">/ {selected.name}</span>
          <div className="ns-edit-nav">
            <span className="ns-edit-count">{at + 1} of {ordered.length}</span>
            <Tooltip title={prev ? `Previous: ${prev.name}` : undefined}>
              <Button icon={<ChevronLeft size={16} />} disabled={!prev} aria-label="Previous notification" onClick={() => prev && openType(prev.eventType)} />
            </Tooltip>
            <Tooltip title={next ? `Next: ${next.name}` : undefined}>
              <Button icon={<ChevronRight size={16} />} disabled={!next} aria-label="Next notification" onClick={() => next && openType(next.eventType)} />
            </Tooltip>
          </div>
        </div>
        <div className={`ns-editor-card ns-accent-${selected.trigger}`}>
          {/* keyed by type: another type starts a fresh form with its own values */}
          <TypeEditor
            key={selected.eventType}
            type={selected}
            config={data}
            toggling={toggling === selected.eventType}
            onToggle={(on) => toggle(selected, on)}
            onSaved={onSaved}
            onDirtyChange={setDirty}
          />
        </div>
      </div>
    )
  }

  const email = data.emailNotifications
  const q = query.trim().toLowerCase()
  const filterTest = FILTERS.find((f) => f.key === filter)!.test
  const shown = grouped
    .map((g) => ({ ...g, list: g.list.filter((t) => filterTest(t) && (!q || `${t.name} ${t.description}`.toLowerCase().includes(q))) }))
    .filter((g) => g.list.length)
  const resetFilters = () => { setQuery(''); setFilter('all') }

  return (
    <div className="ns-page">
      <header className="ns-hero">
        <ProgressRing value={enabledCount} total={types.length} />
        <div className="ns-hero-text">
          <h2>{enabledCount === types.length ? 'All notifications are on' : `${enabledCount} of ${types.length} notifications are on`}</h2>
          <p>
            <Bell size={14} aria-hidden="true" />
            {email
              ? 'They appear under the bell in the top bar, and by e-mail where it is chosen. '
              : 'They appear under the bell in the top bar. '}
            Open one to choose who gets it, when, and what it says.
          </p>
        </div>
        {email && (
          data.emailConfigured ? (
            <span className="ns-mail-status is-ok"><span className="ns-mail-status-icon"><Mail size={15} aria-hidden="true" /></span>
              <span><strong>E-mail connected</strong><small>Mails go out as chosen</small></span>
            </span>
          ) : (
            <Tooltip title="E-mails are ready. They start going out once a mail account is connected on the server.">
              <span className="ns-mail-status is-warn"><span className="ns-mail-status-icon"><Mail size={15} aria-hidden="true" /></span>
                <span><strong>E-mail not connected yet</strong><small>In-app only for now</small></span>
              </span>
            </Tooltip>
          )
        )}
      </header>

      <div className="ns-toolbar">
        <Input
          className="ns-search"
          allowClear
          prefix={<Search size={15} aria-hidden="true" />}
          placeholder="Search notifications"
          aria-label="Search notifications"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="ns-filters" role="group" aria-label="Show">
          {FILTERS.map((f) => {
            const count = f.key === 'all' ? types.length : f.key === 'on' ? enabledCount : f.key === 'paused' ? types.length - enabledCount : customisedCount
            return (
              <button
                key={f.key}
                type="button"
                className={`ns-filter${filter === f.key ? ' is-active' : ''}${f.key === 'paused' && count ? ' is-warn' : ''}`}
                aria-pressed={filter === f.key}
                onClick={() => setFilter(f.key)}
              >
                {f.label}<span className="ns-filter-count">{count}</span>
              </button>
            )
          })}
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="ns-no-match">
          <SearchX size={28} aria-hidden="true" />
          <strong>No notifications match</strong>
          <span>{q ? `Nothing found for "${query.trim()}".` : 'None are in this view right now.'}</span>
          <Button onClick={resetFilters}>Show all notifications</Button>
        </div>
      ) : (
        <div className="ns-groups">
          {shown.map((g) => (
            <section key={g.trigger} className={`ns-group ns-accent-${g.trigger}${email ? ' has-email' : ''}`} aria-labelledby={`ns-group-${g.trigger}`}>
              <div className="ns-group-head">
                <span className="ns-group-icon" aria-hidden="true">{createElement(g.icon, { size: 16 })}</span>
                <div className="ns-group-title">
                  <h3 id={`ns-group-${g.trigger}`}>{g.label}</h3>
                  <span className="ns-group-hint">{g.hint}</span>
                </div>
                <span className="ns-group-count">{g.list.length} {g.list.length === 1 ? 'type' : 'types'}</span>
              </div>
              <div className="ns-list-head" aria-hidden="true">
                <span>Notification</span>
                <span>When</span>
                <span>Recipients</span>
                {email && <span className="is-center">Channels</span>}
                <span className="is-center">Status</span>
                <span />
                <span className="ns-list-head-on">On</span>
              </div>
              <ul className="ns-list">
                {g.list.map((t) => (
                  <TypeRow
                    key={t.eventType}
                    type={t}
                    groupNames={groupNames}
                    email={email}
                    emailConfigured={data.emailConfigured}
                    toggling={toggling === t.eventType}
                    onOpen={() => openType(t.eventType)}
                    onToggle={(on) => toggle(t, on)}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

/** How many types are on, as a ring. */
function ProgressRing({ value, total }: { value: number; total: number }) {
  const r = 26
  const c = 2 * Math.PI * r
  return (
    <span className="ns-ring" role="img" aria-label={`${value} of ${total} on`}>
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r={r} className="ns-ring-track" />
        <circle cx="32" cy="32" r={r} className="ns-ring-value" strokeDasharray={c} strokeDashoffset={c * (1 - value / Math.max(total, 1))} />
      </svg>
      <span className="ns-ring-label"><strong>{value}</strong>/{total}</span>
    </span>
  )
}

/**
 * One notification type on the overview: a row with the same columns on every row (when, to whom, how, status), so the
 * list reads like a table. The whole row opens the type; the switch saves at once. On narrow screens the columns stack.
 */
function TypeRow({
  type: t, groupNames, email, emailConfigured, toggling, onOpen, onToggle,
}: {
  type: NotificationType; groupNames: Record<string, string>; email: boolean; emailConfigured: boolean; toggling: boolean
  onOpen: () => void; onToggle: (on: boolean) => void
}) {
  const days = [...t.reminderDays].sort((a, b) => b - a).map(dayLabel)

  let when: ReactNode
  if (t.supportsReminders) {
    when = days.length
      ? days.map((d) => <span key={d} className="ns-day">{d}</span>)
      : <span className="ns-warn-text">No reminder days set</span>
  } else {
    when = <span className="ns-when-text">{t.trigger === 'manual' ? 'When someone sends it' : t.trigger === 'scheduled' ? 'On its schedule' : 'Instantly'}</span>
  }

  const channels: ReactNode[] = []
  if (t.inappEnabled) channels.push(<span key="inapp" className="ns-chan"><Bell size={12} aria-hidden="true" /> In-app</span>)
  if (t.emailEnabled) {
    channels.push(
      <Tooltip key="email" title={emailConfigured ? undefined : 'Chosen; sent once a mail account is connected'}>
        <span className={`ns-chan${emailConfigured ? '' : ' is-waiting'}`}>
          <Mail size={12} aria-hidden="true" /> E-mail
        </span>
      </Tooltip>,
    )
  }

  return (
    <li className={`ns-row${t.isEnabled ? '' : ' is-off'}`}>
      <button type="button" className="ns-row-main" aria-label={`Edit ${t.name}`} onClick={onOpen}>
        <span className="ns-cell ns-cell-name">
          <span className="ns-type-icon" aria-hidden="true">{createElement(typeIcon(t.eventType), { size: 18 })}</span>
          <span className="ns-row-text">
            <span className="ns-row-name">{t.name}</span>
            <Tooltip title={t.description} placement="topLeft" mouseEnterDelay={0.3}>
              <span className="ns-row-desc">{t.description}</span>
            </Tooltip>
          </span>
        </span>
        <span className="ns-cell">
          <span className="ns-cell-label">When</span>
          <span className="ns-cell-value">{when}</span>
        </span>
        <span className="ns-cell">
          <span className="ns-cell-label">To</span>
          <span className="ns-cell-value">
            {t.recipientGroups.length
              ? t.recipientGroups.map((g) => (
                <span key={g} className="ns-who">
                  {GROUP_ICONS[g as RecipientGroup] && createElement(GROUP_ICONS[g as RecipientGroup], { size: 13, 'aria-hidden': true })}
                  {groupNames[g] ?? g}
                </span>
              ))
              : <span className="ns-warn-text">Nobody yet</span>}
          </span>
        </span>
        {email && (
          <span className="ns-cell is-center">
            <span className="ns-cell-label">Via</span>
            <span className="ns-cell-value">{channels.length ? channels : <span className="ns-warn-text">No channel</span>}</span>
          </span>
        )}
        <span className="ns-cell ns-cell-status is-center">
          <span className="ns-cell-value">
            {!t.isEnabled && <span className="ns-badge is-paused">Paused</span>}
            {t.isCustomized
              ? <span className="ns-badge is-custom">Customised</span>
              : <span className="ns-badge is-default">Default</span>}
          </span>
        </span>
        <ChevronRight className="ns-row-chevron" size={16} aria-hidden="true" />
      </button>
      <span className="ns-row-switch">
        <Switch checked={t.isEnabled} loading={toggling} aria-label={`Send ${t.name}`} onChange={onToggle} />
      </span>
    </li>
  )
}
