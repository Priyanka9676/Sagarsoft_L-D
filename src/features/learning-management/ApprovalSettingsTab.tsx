import { useState } from 'react'
import { Button, Switch } from 'antd'
import { ClipboardCheck } from 'lucide-react'
import { getSettings, saveSettings } from '../../api/admin'
import { Sk } from '../../components/ui/Skeleton'
import { ErrorBlock } from '../../components/ui/State'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'

/** The three steps a batch goes through; the middle one is skipped while approval is off. */
function BatchFlow({ approval }: { approval: boolean }) {
  return (
    <div className="admin-card">
      <h3 className="admin-flow-title">How Batches Flow</h3>
      <ol className="admin-flow">
        <li>
          <span className="admin-flow-dot is-on">1</span>
          <div><strong>Create Batch</strong><span>Pick a course, dates and learners</span></div>
        </li>
        <li className={approval ? '' : 'is-skipped'}>
          <span className={`admin-flow-dot${approval ? ' is-on' : ' is-off'}`}>2</span>
          <div>
            <strong>Admin Approval{!approval && <em> · skipped while off</em>}</strong>
            <span>Review in the Approvals tab</span>
          </div>
        </li>
        <li>
          <span className="admin-flow-dot is-done">3</span>
          <div><strong>Learners Enrolled</strong><span>Batch appears under Enrollments</span></div>
        </li>
      </ol>
    </div>
  )
}

/** The two settings cards as grey blocks, laid out exactly like the loaded tab. */
function SettingsSkeleton() {
  return (
    <div className="admin-settings" aria-busy="true">
      <div className="admin-card admin-settings-main">
        <div className="admin-settings-head">
          <Sk w={44} h={44} r={12} />
          <div style={{ flex: 1 }}>
            <Sk w={180} h={18} />
            <Sk w={320} h={14} style={{ marginTop: 8 }} />
          </div>
        </div>
        <div className="admin-settings-body">
          <div className="admin-settings-row">
            <div style={{ flex: 1 }}>
              <Sk w={260} h={16} />
              <Sk w="90%" h={14} style={{ marginTop: 12 }} />
              <Sk w="60%" h={14} style={{ marginTop: 8 }} />
              <Sk w={250} h={26} r={999} style={{ marginTop: 16 }} />
            </div>
            <Sk w={44} h={22} r={999} />
          </div>
        </div>
        <div className="admin-settings-foot">
          <Sk w={130} h={14} />
          <div className="d-flex gap-2"><Sk w={78} h={32} r={8} /><Sk w={122} h={32} r={8} /></div>
        </div>
      </div>
      <div className="admin-card">
        <div className="admin-flow-title"><Sk w={150} h={16} /></div>
        <div className="admin-flow" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="d-flex align-items-center gap-3">
              <Sk w={32} h={32} r="50%" />
              <div style={{ flex: 1 }}><Sk w={140} h={16} /><Sk w="80%" h={12} style={{ marginTop: 6 }} /></div>
            </div>
          ))}
        </div>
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
  /** the switch as the admin left it; null while it still shows the saved value */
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
    <div className="admin-settings">
      <div className="admin-card admin-settings-main">
        <div className="admin-settings-head">
          <span className="admin-settings-icon"><ClipboardCheck size={20} aria-hidden="true" /></span>
          <div>
            <h2>Approval Settings</h2>
            <p>Choose whether batches require approval before learners can join.</p>
          </div>
        </div>
        <div className="admin-settings-body">
          <div className="admin-settings-row">
            <div>
              <h3>Require Approval for New Batches</h3>
              <p>When enabled, all new batches require approval before learners can be enrolled.</p>
              <span className={`admin-settings-chip${value ? ' is-on' : ''}`}>
                <span className="dot" aria-hidden="true" />
                {value ? 'On — new batches wait for approval' : 'Off — batches are approved automatically'}
              </span>
            </div>
            <Switch aria-label="Batch Approval Required" checked={value} onChange={setDraft} />
          </div>
        </div>
        <div className="admin-settings-foot">
          <span className={`admin-save-state${dirty ? ' is-dirty' : ''}`}><span className="dot" aria-hidden="true" />{dirty ? 'Unsaved changes' : 'All changes saved'}</span>
          <div className="d-flex gap-2">
            <Button disabled={!dirty || busy} onClick={() => setDraft(null)}>Cancel</Button>
            <Button type="primary" loading={busy} disabled={!dirty} onClick={save}>Save Settings</Button>
          </div>
        </div>
      </div>
      <BatchFlow approval={value} />
    </div>
  )
}
