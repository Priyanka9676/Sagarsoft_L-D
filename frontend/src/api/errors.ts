/**
 * The one error type every API call throws, and how a server response becomes one.
 * FastAPI answers `{ detail: "text" }` or, for a 422, `{ detail: [{ loc: [..., field], msg }] }`.
 */

export class ApiError extends Error {
  status: number
  fieldErrors: Record<string, string>
  /** any other top-level keys of the error body (e.g. `userIds` on a batch 409) */
  extra: Record<string, unknown>
  constructor(message: string, status: number, fieldErrors: Record<string, string> = {}, extra: Record<string, unknown> = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.fieldErrors = fieldErrors
    this.extra = extra
  }
}

export const NETWORK_ERROR_MESSAGE = 'Something went wrong. Please try again.'

const STATUS_MESSAGES: Record<number, string> = {
  401: 'Your session has expired. Please sign in again.',
  403: 'You do not have permission to do this.',
  404: 'The requested item was not found.',
  409: 'This conflicts with existing data.',
  423: 'This account is locked.',
}

/** The ApiError for a failed response. */
export function errorFrom(status: number, data: unknown): ApiError {
  const detail = (data as { detail?: unknown } | null)?.detail
  const fieldErrors: Record<string, string> = {}
  let message = ''
  if (typeof detail === 'string') message = detail
  // an unexpected server error answers { title, message }
  else if (detail && !Array.isArray(detail)) message = String((detail as { message?: unknown }).message ?? '')
  else if (Array.isArray(detail)) {
    for (const d of detail as { loc?: unknown[]; msg?: string }[]) {
      const field = Array.isArray(d.loc) ? String(d.loc[d.loc.length - 1]) : ''
      if (field && d.msg) fieldErrors[field] = d.msg
    }
    message = (detail as { msg?: string }[]).map((d) => d.msg).filter(Boolean).join('; ')
  }
  if (!message) message = STATUS_MESSAGES[status] ?? `Request failed (${status}).`
  const extra: Record<string, unknown> = {}
  if (data && typeof data === 'object' && !Array.isArray(data)) {
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) if (k !== 'detail') extra[k] = v
  }
  return new ApiError(message, status, fieldErrors, extra)
}

/** The text to show for any error. */
export function errorMessage(e: unknown): string {
  return e instanceof ApiError || e instanceof Error ? e.message : 'Something went wrong.'
}

export function abortError(): DOMException {
  return new DOMException('Aborted', 'AbortError')
}
