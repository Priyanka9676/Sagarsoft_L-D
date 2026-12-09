/** The API sends durations as text ("5 min"); a bare number means minutes. */
export function durationLabel(d: string | number | null | undefined): string {
  if (d == null || d === '') return ''
  return /^\d+(\.\d+)?$/.test(String(d)) ? `${d} min` : String(d)
}
