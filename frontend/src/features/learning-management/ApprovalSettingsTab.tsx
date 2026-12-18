import { useState } from 'react'
import { Button } from 'antd'
import { Check, ChevronRight, ClipboardCheck, ShieldCheck, Zap, type LucideIcon } from 'lucide-react'
import { getSettings, saveSettings } from '../../api/admin'
import { Sk } from '../../components/ui/Skeleton'
import { ErrorBlock } from '../../components/ui/State'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'

interface Mode {
  approval: boolean
  icon: LucideIcon
  title: string
  text: string
  points: string[]
}

/** The setting is a yes/no on the API; here it reads as two ways of working, side by side. */
const MODES: Mode[] = [
  {
    approval: false,
    icon: Zap,
    title: 'Automatic enrollment',
    text: 'New batches are approved as soon as they are created.',
    points: ['Learners are enrolled straight away', 'No one has to review the batch', 'Best for routine training'],
  },
  {
    approval: true,
    icon: ShieldCheck,
    title: 'Admin approval',
    text: 'New batches wait for an approver before anyone can join.',
    points: ['Batch stays pending until reviewed', 'Approver can accept or reject it', 'Best when training needs sign-off'],
  },
]

function ModeChoice({ mode, checked, current, onSelect }: { mode: Mode; checked: boolean; current: boolean; onSelect: () => void }) {
  const Icon = mode.icon
  const id = mode.approval ? 'batch-mode-approval' : 'batch-mode-auto'
  return (
    <label className={`admin-choice${checked ? ' is-selected' : ''}`}>
      <input type="radio" name="batch-mode" checked={checked} onChange={onSelect} aria-labelledby={`${id}-title`} aria-describedby={`${id}-text`} />
      <span className="admin-choice-top">
        <span className="admin-choice-icon"><Icon size={22} aria-hidden="true" /></span>
        {current && <span className="admin-choice-tag">Current</span>}
        <span className="admin-choice-radio" aria-hidden="true">{checked && <Check size={13} strokeWidth={3.5} />}</span>
      </span>
      <strong id={`${id}-title`}>{mode.title}</strong>
      <span className="admin-choice-text" id={`${id}-text`}>{mode.text}</span>
      <span className="admin-choice-points">
        {mode.points.map((point) => (
          <span key={point}><Check size={15} aria-hidden="true" />{point}</span>
        ))}
      </span>
    </label>
  )
}

/** The three steps a batch goes through; the middle one is skipped while approval is off. */
function BatchFlow({ approval }: { approval: boolean }) {
  return (
    <div className="admin-flow-panel">
      <h3 className="admin-flow-title">What happens to a new batch</h3>
      <ol className="admin-flow">
        <li>
          <span className="admin-flow-dot is-on">1</span>
          <div><strong>Create Batch</strong><span>Pick a course, dates and learners</span></div>
          <ChevronRight className="admin-flow-arrow" size={18} aria-hidden="true" />
        </li>
        <li className={approval ? '' : 'is-skipped'}>
          <span className={`admin-flow-dot${approval ? ' is-on' : ' is-off'}`}>2</span>
          <div>
            <strong>Admin Approval{!approval && <em> · skipped while off</em>}</strong>
            <span>Review in the Approvals tab</span>
          </div>
          <ChevronRight className="admin-flow-arrow" size={18} aria-hidden="true" />
        </li>
        <li>
          <span className="admin-flow-dot is-done">3</span>
          <div><strong>Learners Enrolled</strong><span>Batch appears under Enrollments</span></div>
        </li>
      </ol>
    </div>
  )
}

/** The settings card as grey blocks, laid out exactly like the loaded tab. */
function SettingsSkeleton() {
  return (
    <div className="admin-card" aria-busy="true">
      <div className="admin-settings-head">
        <Sk w={44} h={44} r={12} />
        <div style={{ flex: 1 }}>
          <Sk w={180} h={18} />
          <Sk w={320} h={14} style={{ marginTop: 8 }} />
        </div>
      </div>
      <div className="admin-settings-body">
        <div className="admin-choices">
          {[0, 1].map((i) => <Sk key={i} w="100%" h={208} r={14} />)}
        </div>
      </div>
      <div className="admin-flow-panel">
        <div className="admin-flow-title"><Sk w={220} h={16} /></div>
        <div className="admin-flow">
          {[0, 1, 2].map((i) => <Sk key={i} w="100%" h={62} r={12} />)}
        </div>
      </div>
      <div className="admin-settings-foot">
        <Sk w={130} h={14} />
        <div className="d-flex gap-2"><Sk w={78} h={32} r={8} /><Sk w={122} h={32} r={8} /></div>
      </div>
      <span className="visually-hidden" role="status">Loading settings</span>
    </div>
  )
}

/**
 * LMS Admin > Settings. Only the batch-approval setting is exposed for now. The API replaces the whole settings
 * object, so the other values are sent back exactly as loaded.
 */
export default function ApprovalSettingsTab() {
  const { data, error, loading, refetch } = useQuery(getSettings, 'settings')
  /** the choice as the admin left it; null while it still shows the saved value */
  const [draft, setDraft] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const notify = useNotify()

  if (loading && !data) return <SettingsSkeleton />
  if (error && !data) return <ErrorBlock error={error} onRetry={refetch} />
  if (!data) return null

  const saved = data.batchApprovalRequired
  const value = draft ?? saved
  const dirty = value !== saved

  const save = async () => {
    setBusy(true)
    try {
      // the API replaces the whole settings object, so the other values go back exactly as loaded
      await saveSettings({ ...data, batchApprovalRequired: value })
      notify.success('Settings saved.')
      setDraft(null)
      refetch() // the save invalidated the cached settings, so this is the single refresh
    } catch (e) {
      notify.error(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="admin-card">
      <div className="admin-settings-head">
        <span className="admin-settings-icon"><ClipboardCheck size={20} aria-hidden="true" /></span>
        <div>
          <h2>Approval Settings</h2>
          <p>Choose how learners join a new batch. Batches already created keep their status.</p>
        </div>
      </div>
      <div className="admin-settings-body">
        <div className="admin-choices" role="radiogroup" aria-label="Batch approval">
          {MODES.map((mode) => (
            <ModeChoice key={mode.title} mode={mode} checked={value === mode.approval} current={saved === mode.approval} onSelect={() => setDraft(mode.approval)} />
          ))}
        </div>
      </div>
      <BatchFlow approval={value} />
      <div className="admin-settings-foot">
        <span className={`admin-save-state${dirty ? ' is-dirty' : ''}`}><span className="dot" aria-hidden="true" />{dirty ? 'Unsaved changes' : 'All changes saved'}</span>
        <div className="d-flex gap-2">
          <Button disabled={!dirty || busy} onClick={() => setDraft(null)}>Cancel</Button>
          <Button type="primary" loading={busy} disabled={!dirty} onClick={save}>Save Settings</Button>
        </div>
      </div>
    </div>
  )
}
