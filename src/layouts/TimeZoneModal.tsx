import { useMemo, useState } from 'react'
import { Modal, Select } from 'antd'
import { setTimeZone } from '../api/auth'
import { useAuth } from '../auth/AuthContext'
import { allZones, zoneLabel } from '../features/calendar/zone'
import { useNotify } from '../hooks/useNotify'

const ORGANISATION = ''

/** The time zone the user sees times in: the calendar, and the times written in their notifications. */
export function TimeZoneModal({ onClose }: { onClose: () => void }) {
  const { user, reloadMe } = useAuth()
  const notify = useNotify()
  const organisation = user?.tenant.timeZone ?? 'UTC'
  const [value, setValue] = useState(user?.timeZone ?? ORGANISATION)
  const [busy, setBusy] = useState(false)
  const browser = new Intl.DateTimeFormat().resolvedOptions().timeZone
  const options = useMemo(
    () => [
      { value: ORGANISATION, label: `Organisation’s time zone: ${zoneLabel(organisation)}` },
      ...allZones(user?.timeZone, browser).map((z) => ({ value: z, label: zoneLabel(z) })),
    ],
    [organisation, user?.timeZone, browser],
  )

  const save = async () => {
    setBusy(true)
    try {
      await setTimeZone(value || null)
      await reloadMe()
      notify.success('Time zone saved', `Times are now shown in ${zoneLabel(value || organisation)}.`)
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
        The calendar and the times in your notifications use this time zone.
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
      {browser && browser !== (value || organisation) && (
        <button type="button" className="btn btn-link btn-sm px-0 mt-2" onClick={() => setValue(browser)}>
          Use this device’s time zone ({zoneLabel(browser)})
        </button>
      )}
    </Modal>
  )
}
