/** Turns a YouTube / Vimeo link into its embeddable player URL, or null for anything else. */
export function toEmbedUrl(raw: string): string | null {
  let url: URL
  try {
    const text = raw.trim()
    // a link typed or copied without "https://" (youtu.be/..., www.youtube.com/...) is still that link
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.replace(/^www\./, '')
  if (host === 'youtu.be') return /^[\w-]{6,}$/.test(url.pathname.slice(1)) ? `https://www.youtube-nocookie.com/embed/${url.pathname.slice(1)}` : null
  if (host === 'youtube.com' || host === 'm.youtube.com') {
    const id = url.searchParams.get('v') ?? url.pathname.match(/^\/(?:embed|shorts|live)\/([\w-]+)/)?.[1]
    return id && /^[\w-]{6,}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    // an unlisted video plays only with its key: vimeo.com/<id>/<key>, or ?h=<key> on a player link
    const m = url.pathname.match(host === 'vimeo.com' ? /^\/(\d+)(?:\/([\da-f]+))?/i : /^\/video\/(\d+)()/)
    if (!m) return null
    const key = m[2] || url.searchParams.get('h')
    return `https://player.vimeo.com/video/${m[1]}${key && /^[\da-f]+$/i.test(key) ? `?h=${key}` : ''}`
  }
  return null
}

/** Is this the address of a YouTube / Vimeo player: the only frames that written content may show. */
export const isPlayerUrl = (src: string | null | undefined) =>
  /^https:\/\/(www\.youtube(-nocookie)?\.com\/embed\/|player\.vimeo\.com\/video\/)[\w-]+/i.test(src ?? '')

/** A direct link to a video file (.mp4 / .webm / .ogg / .mov) that a plain <video> tag can play. */
export const isDirectVideoUrl = (raw: string) => /^https?:\/\/\S+\.(mp4|webm|ogg|mov)(\?\S*)?$/i.test(raw.trim())
