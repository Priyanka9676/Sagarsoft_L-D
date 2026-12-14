import { createElement, useEffect, useRef, useState, type ReactNode } from 'react'
import { Button, Checkbox, Form, Switch, Tabs, Tag, Tooltip, type FormInstance } from 'antd'
import type { LucideIcon } from 'lucide-react'
import { ArrowRight, Bell, Info, Mail, MessageSquareText, RotateCcw, Send, SlidersHorizontal, TriangleAlert, Users, Zap } from 'lucide-react'
import { resetNotificationType, testNotificationType, updateNotificationType } from '../../../api/notifications'
import type { NotificationConfig, NotificationType, RecipientGroup } from '../../../api/types'
import { ConfirmModal } from '../../../components/ui/ConfirmModal'
import { useNotify } from '../../../hooks/useNotify'
import { MessageEditor } from './MessageEditor'
import { GROUP_ICONS, TRIGGER_GROUPS, dayLabel, reminderTarget, typeIcon } from './meta'
import { ReminderEditor } from './ReminderEditor'

/** What the form edits; on / off is not in it: that switch saves straight away (see the page). With e-mail notifications
 * off (config.emailNotifications) the channel choice and the e-mail texts are not shown, and so not sent on save. */
export interface Values {
  emailEnabled: boolean
  inappEnabled: boolean
  recipientGroups: RecipientGroup[]
  reminderDays: number[]
  subject: string
  bodyHtml: string
  inappTitle: string
  inappBody: string
}
const FIELDS: (keyof Values)[] = ['emailEnabled', 'inappEnabled', 'recipientGroups', 'reminderDays', 'subject', 'bodyHtml', 'inappTitle', 'inappBody']
const valuesOf = (t: NotificationType): Values => Object.fromEntries(FIELDS.map((f) => [f, t[f]])) as unknown as Values
const same = (a: Values, b: Values) => FIELDS.every((f) => JSON.stringify(a[f]) === JSON.stringify(b[f]))

interface Props {
  type: NotificationType
  config: NotificationConfig
  toggling: boolean
  onToggle: (next: boolean) => void
  onSaved: (t: NotificationType) => void
  onDirtyChange: (dirty: boolean) => void
}

/** One notification type: its header with the on / off switch, the Delivery and Message tabs, and the action bar. */
export function TypeEditor({ type, config, toggling, onToggle, onSaved, onDirtyChange }: Props) {
  const [form] = Form.useForm<Values>()
  const notify = useNotify()
  const [tab, setTab] = useState('delivery')
  const [busy, setBusy] = useState<'save' | 'test' | null>(null)
  const [dirty, setDirtyState] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [initial] = useState(() => valuesOf(type))
  const baseline = useRef<Values>(initial) // the saved values; what "unsaved changes" compares against
  const trigger = TRIGGER_GROUPS.find((g) => g.trigger === type.trigger)
  const email = config.emailNotifications

  const setDirty = (d: boolean) => { setDirtyState(d); onDirtyChange(d) }
  const recheck = () => setDirty(!same({ ...baseline.current, ...form.getFieldsValue(FIELDS) }, baseline.current))

  // leaving the page with unsaved changes asks first
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const save = async () => {
    let v: Values
    try {
      v = await form.validateFields()
    } catch {
      // a problem on the tab that is not shown: go to it
      const errs = form.getFieldsError().filter((f) => f.errors.length).map((f) => String(f.name[0]))
      if (errs.some((n) => ['subject', 'bodyHtml', 'inappTitle', 'inappBody'].includes(n))) setTab('message')
      else if (errs.length) setTab('delivery')
      return
    }
    setBusy('save')
    try {
      const reminderDays = type.supportsReminders ? v.reminderDays : undefined
      // without e-mail, in-app is the one channel: saving keeps it on
      const body = email ? { ...v, reminderDays } : { ...v, inappEnabled: true, reminderDays }
      const saved = await updateNotificationType(type.eventType, body)
      baseline.current = valuesOf(saved)
      form.setFieldsValue(baseline.current)
      setDirty(false)
      onSaved(saved)
      notify.success(`${type.name} saved.`)
    } catch (e) {
      if (!notify.fieldErrors(form, e)) notify.error(e, 'Could not save')
    } finally {
      setBusy(null)
    }
  }

  const discard = () => {
    form.setFieldsValue(baseline.current)
    form.setFields(FIELDS.map((name) => ({ name, errors: [] })))
    setDirty(false)
  }

  const runTest = async () => {
    setBusy('test')
    try {
      const r = await testNotificationType(type.eventType)
      const mail =
        r.emailStatus === 'disabled' ? '' :
        r.emailStatus === 'sent' ? `, and an e-mail went to ${r.toAddr}` :
        r.emailStatus === 'skipped_no_recipient' ? ', but you have no e-mail address, so no e-mail was sent' :
        r.emailStatus === 'skipped_not_configured' ? ', but no mail account is connected yet, so no e-mail was sent' :
        `, but the e-mail failed (${r.emailError ?? 'unknown error'})`
      notify.success('Test sent', `A test notification is under your bell${mail}. It uses the saved texts.`)
    } catch (e) {
      notify.error(e, 'Could not send the test')
    } finally {
      setBusy(null)
    }
  }

  const reset = async () => {
    try {
      const t = await resetNotificationType(type.eventType)
      baseline.current = valuesOf(t)
      form.setFieldsValue(baseline.current)
      setDirty(false)
      onSaved(t)
      setConfirmReset(false)
      notify.success(`${type.name} is back to its defaults.`)
    } catch (e) {
      notify.error(e, 'Could not reset')
    }
  }

  const groups = Object.fromEntries(config.recipientGroups.map((g) => [g.code, g]))
  let step = 0 // the Delivery sections are numbered in the order they show

  return (
    <div className="ns-editor">
      <header className="ns-editor-head">
        <span className="ns-type-icon is-large" aria-hidden="true">{createElement(typeIcon(type.eventType), { size: 22 })}</span>
        <div className="ns-editor-title">
          <div className="d-flex align-items-center flex-wrap gap-2">
            <h2>{type.name}</h2>
            {trigger && <Tooltip title={trigger.hint}><Tag className="ns-tag">{trigger.label}</Tag></Tooltip>}
            {type.isCustomized && <Tag className="ns-tag is-custom">Customised</Tag>}
          </div>
          <p>{type.description}</p>
        </div>
        <label className="ns-master">
          <span>{type.isEnabled ? 'On' : 'Off'}</span>
          <Switch checked={type.isEnabled} loading={toggling} onChange={onToggle} aria-label={`Send ${type.name}`} />
        </label>
      </header>

      {!type.isEnabled && (
        <div className="ns-banner" role="status">
          <Info size={16} aria-hidden="true" /> This notification is off, so nothing is sent. You can still prepare it below.
        </div>
      )}

      <Form<Values> form={form} layout="vertical" initialValues={initial} onValuesChange={recheck} className="ns-form" requiredMark={false}>
        <Tabs
          className="ns-tabs"
          activeKey={tab}
          onChange={setTab}
          items={[
            {
              key: 'delivery',
              label: <span className="ns-tab-label"><SlidersHorizontal size={15} aria-hidden="true" />Delivery</span>,
              forceRender: true,
              children: (
                <div className="ns-pane ns-delivery">
                <div className="ns-sections">
                  {email && (
                    <Section step={++step} title="Channels" hint="Where the notification appears.">
                      <div className="ns-tiles is-channels">
                        <Form.Item name="inappEnabled" valuePropName="checked" noStyle>
                          <ChoiceTile icon={<Bell size={18} />} title="In-app" description="Under the bell in the top bar." />
                        </Form.Item>
                        <Form.Item name="emailEnabled" valuePropName="checked" noStyle>
                          <ChoiceTile
                            icon={<Mail size={18} />}
                            title="E-mail"
                            description="To the person’s e-mail address."
                            warning={config.emailConfigured ? undefined : 'Not sent yet: no mail account is connected on the server.'}
                          />
                        </Form.Item>
                      </div>
                    </Section>
                  )}

                  <Section step={++step} title="Recipients" hint="Anyone other than the learner gets a copy that says whose it is.">
                    <Form.Item name="recipientGroups" rules={[{ required: true, type: 'array', min: 1, message: 'Choose at least one recipient group' }]}>
                      <GroupTiles allowed={type.allowedRecipientGroups} groups={groups} />
                    </Form.Item>
                  </Section>

                  {type.supportsReminders && (
                    <Section step={++step} title="Reminder schedule" hint="When the reminders go out.">
                      <Form.Item name="reminderDays" rules={[{ required: true, type: 'array', min: 1, message: 'Choose at least one reminder day' }]}>
                        <ReminderEditor max={config.maxReminders} maxDays={config.maxReminderDays} target={reminderTarget(type.eventType)} />
                      </Form.Item>
                    </Section>
                  )}
                </div>
                <DeliverySummary type={type} config={config} form={form} onEditMessage={() => setTab('message')} />
                </div>
              ),
            },
            {
              key: 'message',
              label: <span className="ns-tab-label"><MessageSquareText size={15} aria-hidden="true" />Message</span>,
              forceRender: true,
              children: <div className="ns-pane"><MessageEditor type={type} form={form} active={tab === 'message'} email={email} /></div>,
            },
          ]}
        />
      </Form>

      <footer className="ns-actionbar">
        <div className="ns-status" aria-live="polite">
          {dirty ? (
            <><span className="ns-status-dot" /> Unsaved changes</>
          ) : type.isCustomized ? 'All changes saved' : 'Using the default settings'}
        </div>
        <div className="d-flex flex-wrap gap-2 ms-auto">
          {type.isCustomized && (
            <Button type="text" icon={<RotateCcw size={15} />} onClick={() => setConfirmReset(true)}>Reset to defaults</Button>
          )}
          <Tooltip title={dirty ? 'Uses the saved texts: save first to test your changes' : email ? 'Sends it with sample values to your bell and e-mail' : 'Sends it with sample values to your own bell'}>
            <Button icon={<Send size={15} />} loading={busy === 'test'} onClick={runTest}>Send test to me</Button>
          </Tooltip>
          {dirty && <Button onClick={discard}>Discard</Button>}
          <Button type="primary" disabled={!dirty} loading={busy === 'save'} onClick={save}>Save changes</Button>
        </div>
      </footer>

      <ConfirmModal open={confirmReset} title={`Reset ${type.name}?`} okText="Reset" danger onConfirm={reset} onCancel={() => setConfirmReset(false)}>
        Its texts, {email ? 'channels, ' : ''}recipients and reminder days go back to the defaults.
      </ConfirmModal>
    </div>
  )
}

function Section({ step, title, hint, children }: { step: number; title: string; hint: string; children: ReactNode }) {
  return (
    <section className="ns-section" aria-label={title}>
      <div className="ns-section-head">
        <span className="ns-step" aria-hidden="true">{step}</span>
        <div>
          <h3>{title}</h3>
          <p>{hint}</p>
        </div>
      </div>
      {children}
    </section>
  )
}

/** A big selectable card around a checkbox: a form control (`checked` / `onChange` from Form.Item). The checkbox is the
 * control (keyboard, screen readers); clicking anywhere on the card toggles it too. */
function ChoiceTile({
  icon, title, description, badge, warning, checked, onChange,
}: {
  icon: ReactNode; title: string; description: string; badge?: string; warning?: string; checked?: boolean
  onChange?: (e: { target: { checked: boolean } }) => void
}) {
  return (
    <div className={`ns-tile${checked ? ' is-on' : ''}`} onClick={() => onChange?.({ target: { checked: !checked } })}>
      <span className="ns-tile-icon" aria-hidden="true">{icon}</span>
      <span className="ns-tile-text">
        <span className="ns-tile-title">
          {title}
          {badge && <span className="ns-tile-badge">{badge}</span>}
        </span>
        <span className="ns-tile-desc">{description}</span>
      </span>
      {/* its own clicks stay here: the card's click handler would toggle it a second time */}
      <span className="ns-tile-check" onClick={(e) => e.stopPropagation()}>
        <Checkbox checked={!!checked} onChange={(e) => onChange?.({ target: { checked: e.target.checked } })}>
          <span className="visually-hidden">{title}</span>
        </Checkbox>
      </span>
      {warning && (
        <span className="ns-tile-warning">
          <TriangleAlert size={13} aria-hidden="true" /> {warning}
        </span>
      )}
    </div>
  )
}

/** The recipient groups this type can go to, as tiles; the others are named in one line under them. Value: the chosen codes. */
function GroupTiles({
  value = [], onChange, allowed, groups,
}: {
  value?: RecipientGroup[]; onChange?: (v: RecipientGroup[]) => void; allowed: RecipientGroup[]
  groups: Record<string, { name: string; description: string }>
}) {
  const all = Object.keys(GROUP_ICONS) as RecipientGroup[]
  const usable = all.filter((g) => allowed.includes(g))
  const unavailable = all.filter((g) => !allowed.includes(g))
  const toggle = (g: RecipientGroup, on: boolean) => onChange?.(usable.filter((x) => (x === g ? on : value.includes(x))))
  return (
    <>
      <div className="ns-tiles is-groups">
        {usable.map((g) => {
          const Icon = GROUP_ICONS[g]
          return (
            <ChoiceTile
              key={g}
              icon={<Icon size={18} />}
              title={groups[g]?.name ?? g}
              description={groups[g]?.description ?? ''}
              badge={g === 'learner' ? undefined : 'Copy'}
              checked={value.includes(g)}
              onChange={(e) => toggle(g, e.target.checked)}
            />
          )
        })}
      </div>
      {unavailable.length > 0 && (
        <p className="ns-unavailable">
          <Info size={13} aria-hidden="true" />
          Not available for this notification: {unavailable.map((g) => groups[g]?.name ?? g).join(', ')}
        </p>
      )}
    </>
  )
}

/** What the Delivery tab adds up to, read live from the form: when it goes out, to whom and how, and what is missing. */
function DeliverySummary({
  type, config, form, onEditMessage,
}: {
  type: NotificationType; config: NotificationConfig; form: FormInstance<Values>; onEditMessage: () => void
}) {
  const inapp = Form.useWatch('inappEnabled', form)
  const mail = Form.useWatch('emailEnabled', form)
  const chosen: RecipientGroup[] = Form.useWatch('recipientGroups', form) ?? []
  const days: number[] = Form.useWatch('reminderDays', form) ?? []
  const email = config.emailNotifications
  const trigger = TRIGGER_GROUPS.find((g) => g.trigger === type.trigger)
  const names = Object.fromEntries(config.recipientGroups.map((g) => [g.code, g.name]))
  const order = Object.keys(GROUP_ICONS) as RecipientGroup[]
  const who = order.filter((g) => chosen.includes(g))

  const sortedDays = [...days].sort((a, b) => b - a).map(dayLabel)
  const when = type.supportsReminders
    ? (sortedDays.length ? `Sent ${sortedDays.join(', ')}` : null)
    : type.trigger === 'manual' ? 'When someone on your team sends it' : type.trigger === 'scheduled' ? 'On its schedule' : 'The moment it happens'
  const channels = email ? [inapp && 'In-app', mail && 'E-mail'].filter(Boolean) as string[] : ['In-app']

  const issues: string[] = []
  if (!who.length) issues.push('No recipients chosen yet.')
  if (email && !channels.length) issues.push('No channel chosen, so nobody would see it.')
  if (type.supportsReminders && !days.length) issues.push('No reminder days set.')
  if (email && mail && !config.emailConfigured) issues.push('E-mails wait until a mail account is connected.')

  return (
    <aside className="ns-summary" aria-label="At a glance">
      <div className="ns-summary-head">
        <span>At a glance</span>
        <span className={`ns-summary-state${type.isEnabled ? ' is-on' : ' is-off'}`}>{type.isEnabled ? 'Sending' : 'Paused'}</span>
      </div>
      <div className="ns-summary-list">
        <SummaryRow icon={trigger?.icon ?? Zap} label="When">
          {when ?? <span className="ns-warn-text">Pick reminder days</span>}
          {type.supportsReminders && <small>Counting down to: {reminderTarget(type.eventType).toLowerCase()}</small>}
        </SummaryRow>
        <SummaryRow icon={Users} label="Who">
          {who.length ? (
            <span className="ns-pills">
              {who.map((g) => (
                <span key={g} className="ns-pill">{names[g] ?? g}{g !== 'learner' && <small> · copy</small>}</span>
              ))}
            </span>
          ) : <span className="ns-warn-text">Nobody yet</span>}
        </SummaryRow>
        <SummaryRow icon={Bell} label="How">
          {channels.length ? (
            <span className="ns-pills">{channels.map((c) => <span key={c} className="ns-pill">{c === 'E-mail' ? 'By e-mail' : 'Under the bell'}</span>)}</span>
          ) : <span className="ns-warn-text">No channel</span>}
        </SummaryRow>
      </div>
      {issues.length > 0 && (
        <ul className="ns-summary-issues">
          {issues.map((i) => <li key={i}><TriangleAlert size={13} aria-hidden="true" />{i}</li>)}
        </ul>
      )}
      <button type="button" className="ns-summary-link" onClick={onEditMessage}>
        Edit what it says <ArrowRight size={14} aria-hidden="true" />
      </button>
    </aside>
  )
}

function SummaryRow({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }) {
  return (
    <div className="ns-summary-row">
      <span className="ns-summary-icon" aria-hidden="true"><Icon size={15} /></span>
      <div>
        <span className="ns-summary-label">{label}</span>
        <div className="ns-summary-value">{children}</div>
      </div>
    </div>
  )
}
