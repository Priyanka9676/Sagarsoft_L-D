import dayjs from 'dayjs'

/** A moment in the viewer's own time, written like the app's other dates: 10 Dec 2026, 19:21 */
export const fmtDateTime = (iso?: string | null) => (iso ? dayjs(iso).format('DD MMM YYYY, HH:mm') : '-')
