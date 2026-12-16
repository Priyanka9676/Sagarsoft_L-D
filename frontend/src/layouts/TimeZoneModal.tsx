import { useMemo, useState } from 'react'
import { Modal } from 'antd'
import { Select } from '../components/ui/Select'
import { setTimeZone } from '../api/auth'
import { useAuth } from '../auth/AuthContext'
import { allZones, zoneLabel } from '../features/calendar/zone'
import { CALENDAR_ENABLED } from '../features/flags'
import { useNotify } from '../hooks/useNotify'

const COMPANY_ZONE = ''

/** The time zone the user sees times in, including the times written in their notifications. */
export function TimeZoneModal({ onClose }: { onClose: () => void }) {
  const { user, reloadMe } = useAuth()
  const notify = useNotify()
  const companyZone = user?.tenant.timeZone ?? 'UTC'
  const [value, setValue] = useState(user?.timeZone ?? COMPANY_ZONE)
  const [busy, setBusy] = useState(false)
  const browser = new Intl.DateTimeFormat().resolvedOptions().timeZone
  const options = useMemo(
    () => [
      { value: COMPANY_ZONE, label: `Sagarsoft time zone: ${zoneLabel(companyZone)}` },
      ...allZones(user?.timeZone, browser).map((z) => ({ value: z, label: zoneLabel(z) })),
    ],
    [companyZone, user?.timeZone, browser],
  )

  const save = async () => {
    setBusy(true)
    try {
      await setTimeZone(value || null)
      await reloadMe()
      notify.success('Time zone saved', `Times are now shown in ${zoneLabel(value || companyZone)}.`)
      onClose()
    } catch (e) {
      notify.error(e, 'Could not save the time zone')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal open centered title="Time Zone" okText="Save" okButtonProps={{ loading: busy }} onOk={save} onCancel={busy ? undefined : onClose}>
      <p className="tenant-muted">
        {CALENDAR_ENABLED ? 'The calendar and the times in your notifications' : 'The times in your notifications'} use this time zone.
      </p>
      <label htmlFor="tz-select" className="form-label">Time zone</label>
      <Select
        id="tz-select"
        aria-label="Time zone"
        showSearch
        optionFilterProp="label"
        style={{ width: '100%' }}
        value={value}
        options={options}
        onChange={setValue}
      />
      {browser && browser !== (value || companyZone) && (
        <button type="button" className="btn btn-link btn-sm px-0 mt-2" onClick={() => setValue(browser)}>
          Use this device’s time zone ({zoneLabel(browser)})
        </button>
      )}
    </Modal>
  )
}
