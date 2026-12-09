/** Public build-time settings. No secrets live here (see .env.example). */
export const env = {
  apiBaseUrl: String(import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, ''),
  useMock: String(import.meta.env.VITE_USE_MOCK ?? 'false') === 'true',
}

/** A path the API returned (e.g. a logo or cover image) as a URL an <img> can load; absolute URLs pass through. */
export const absoluteUrl = (url?: string | null): string | null =>
  url ? (url.startsWith('/') ? `${env.apiBaseUrl}${url}` : url) : null
