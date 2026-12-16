import { useState } from 'react'
import { Alert, Button, Modal } from 'antd'
import { RefreshCw } from 'lucide-react'
import { syncAzureUsers } from '../../api/admin'
import { getSsoConfig } from '../../api/auth'
import type { AzureSyncResult } from '../../api/types'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'

const listStyle = { maxHeight: 180, overflowY: 'auto' as const }

function NameList({ title, lines }: { title: string; lines: string[] }) {
  if (!lines.length) return null
  return (
    <>
      <div className="fw-semibold mt-3 mb-1">{title}</div>
      <ul className="small mb-0" style={listStyle}>{lines.map((line) => <li key={line}>{line}</li>)}</ul>
    </>
  )
}

/** Admin Panel > Users: employees from Microsoft. It previews first; nothing is saved until "Sync Now". */
export function AzureSyncButton({ onSynced }: { onSynced: () => void }) {
  const config = useQuery(getSsoConfig, 'sso-config')
  const notify = useNotify()
  const [preview, setPreview] = useState<AzureSyncResult | null>(null)
  const [busy, setBusy] = useState(false)

  if (!config.data?.enabled) return null

  const run = async (dryRun: boolean) => {
    setBusy(true)
    try {
      const result = await syncAzureUsers(dryRun)
      setPreview(result)
      if (!dryRun) onSynced()
    } catch (e) {
      notify.error(e)
    } finally {
      setBusy(false)
    }
  }

  const changes = preview ? preview.created + preview.updated + preview.deactivated : 0
  return (
    <>
      <Button icon={<RefreshCw size={14} />} loading={busy && !preview} onClick={() => run(true)}>Sync from Microsoft</Button>
      <Modal
        centered
        open={!!preview}
        title={preview?.dryRun ? 'Sync from Microsoft: Preview' : 'Sync from Microsoft: Done'}
        onCancel={() => { if (!busy) setPreview(null) }}
        footer={preview?.dryRun
          ? [
              <Button key="cancel" disabled={busy} onClick={() => setPreview(null)}>Cancel</Button>,
              <Button key="sync" type="primary" loading={busy} disabled={!changes} onClick={() => run(false)}>Sync Now</Button>,
            ]
          : <Button type="primary" onClick={() => setPreview(null)}>Done</Button>}
      >
        {preview && (
          <>
            {preview.dryRun && <Alert type="info" showIcon message="Nothing has been saved yet." className="mb-3" />}
            <p className="mb-1">{preview.accounts} Microsoft accounts read.</p>
            <p className="mb-0">
              {preview.created} new, {preview.updated} updated, {preview.deactivated} deactivated, {preview.unchanged} unchanged,
              {' '}{preview.ignored} ignored (guests, disabled or no email).
            </p>
            <NameList title="New employees" lines={preview.newUsers.map((u) => `${u.name} (${u.email})`)} />
            <NameList title="To be deactivated" lines={preview.deactivatedUsers.map((u) => `${u.name} (${u.email})`)} />
            <NameList title="Needs a look" lines={preview.skipped} />
          </>
        )}
      </Modal>
    </>
  )
}
