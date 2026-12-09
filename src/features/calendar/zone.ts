import dayjs, { type Dayjs } from 'dayjs'
import timezone from 'dayjs/plugin/timezone'
import utc from 'dayjs/plugin/utc'
import { useAuth } from '../../auth/AuthContext'

dayjs.extend(utc)
dayjs.extend(timezone)

/**
 * Times in the user's configured time zone. The API speaks UTC; every calendar date, hour and label is worked out in the
 * zone the user chose under their profile (else the organisation's), whatever zone the browser itself is in.
 */
export { dayjs }
export type { Dayjs }

const browserZone = () => {
  try { return new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' }
}

/** The zone the signed-in user sees times in. */
export function useTimeZone(): string {
  const { user } = useAuth()
  return user?.timeZone || user?.tenant.timeZone || browserZone()
}

/** A stored UTC instant in `zone`. */
export const inZone = (iso: string, zone: string): Dayjs => dayjs.utc(iso).tz(zone)

/** Midnight of a calendar day (YYYY-MM-DD) in `zone`. */
export const dayStart = (day: string, zone: string): Dayjs => dayjs.tz(day, zone).startOf('day')

/** Now, in `zone`. */
export const nowIn = (zone: string): Dayjs => dayjs().tz(zone)

/** The Monday of the week holding `d`. */
export const weekStart = (d: Dayjs): Dayjs => d.subtract((d.day() + 6) % 7, 'day').startOf('day')

/** What a form's date and time pickers show (browser-local Dayjs) for an instant seen in `zone`, and back. */
export const toPicker = (iso: string, zone: string): Dayjs => dayjs(inZone(iso, zone).format('YYYY-MM-DDTHH:mm'))
export const fromPicker = (picked: Dayjs, zone: string): string => dayjs.tz(picked.format('YYYY-MM-DDTHH:mm'), zone).toISOString()

/** "GMT+05:30" of a zone now. */
export function zoneOffset(zone: string): string {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' })
      .formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value
    return part === 'GMT' ? 'GMT+00:00' : part ?? ''
  } catch {
    return ''
  }
}

/** "Asia/Kolkata (GMT+05:30)". */
export const zoneLabel = (zone: string) => {
  const off = zoneOffset(zone)
  return off ? `${zone.replace(/_/g, ' ')} (${off})` : zone.replace(/_/g, ' ')
}

const FALLBACK_ZONES = [
  'UTC', 'Asia/Kolkata', 'Asia/Dubai', 'Asia/Singapore', 'Asia/Tokyo', 'Australia/Sydney', 'Europe/London',
  'Europe/Berlin', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles',
]

/** Every IANA zone the browser knows, `extra` (the current choice) included. */
export function allZones(...extra: (string | null | undefined)[]): string[] {
  let zones: string[] = []
  try {
    zones = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? []
  } catch { /* an older browser: the short list */ }
  const all = new Set([...(zones.length ? zones : FALLBACK_ZONES), 'UTC', ...extra.filter((z): z is string => !!z)])
  return [...all].sort()
}
