/** The server's limit on a rejection reason. */
export const REASON_MAX = 500

export const rejectionError = (reason: string): string | null =>
  reason.trim() ? null : 'Enter a reason for rejecting.'
