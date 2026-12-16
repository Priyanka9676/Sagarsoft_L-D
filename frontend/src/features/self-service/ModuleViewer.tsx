import { lazy, Suspense, useMemo, type CSSProperties, type RefObject } from 'react'
import { isDirectVideoUrl, toEmbedUrl } from '../../components/ui/embedUrl'
import { sanitizeContent } from '../../components/ui/sanitizeContent'
import { env } from '../../config/env'
import type { ModuleContent } from '../../api/types'
import { TenantLoader } from '../../components/ui/TenantLoader'
import { parseDisplaySize, parseVideoUrl } from '../learning-management/content/displaySize'
import type { OfficeFormat } from './OfficeDocumentViewer'

// Code-split: the pptx/docx renderers are large and only needed for office modules.
const OfficeDocumentViewer = lazy(() => import('./OfficeDocumentViewer'))

const VIDEO_EXT = /\.(mp4|webm|ogg|mov|m4v)(\?|#|$)/i
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|bmp)(\?|#|$)/i
const OFFICE_EXT = /\.(docx|pptx)(\?|#|$)/i

/** Only the OOXML formats render in the browser; legacy .doc/.ppt keep the plain download link. */
export function officeFormat(url: string): OfficeFormat | null {
  const m = OFFICE_EXT.exec(url)
  return m ? (m[1].toLowerCase() as OfficeFormat) : null
}

/** Media paths come back relative to the API origin (public `/course-modules/media/<file>` route). */
export function absoluteMediaUrl(url: string | null | undefined): string | null {
  if (!url) return null
  return url.startsWith('/') ? `${env.apiBaseUrl}${url}` : url
}

type MediaKind = 'video' | 'image' | 'document'
export function mediaKind(type: string, url: string): MediaKind {
  if (type === 'video' || VIDEO_EXT.test(url)) return 'video'
  if (type === 'image' || IMAGE_EXT.test(url)) return 'image'
  return 'document'
}

interface Props {
  content: ModuleContent
  videoRef: RefObject<HTMLVideoElement | null>
  /** called once the video metadata is loaded (the page seeks to the saved position there) */
  onVideoReady: (video: HTMLVideoElement) => void
  onVideoPause: () => void
  /** the course player: the media takes the whole width and the height that is left, centred; no fixed sizes */
  fill?: boolean
}

/** Learner view of one non-SCORM module: sanitised admin HTML plus its media. Presentational only. */
export function ModuleViewer({ content, videoRef, onVideoReady, onVideoPause, fill = false }: Props) {
  const html = useMemo(() => sanitizeContent(content.content ?? ''), [content.content])
  const uploaded = absoluteMediaUrl(content.mediaUrl)
  // The author's External Video URL, used only when no file is uploaded: a direct file plays here like an upload, YouTube / Vimeo in their own player.
  const link = content.type === 'video' && !uploaded ? parseVideoUrl(content.content) : ''
  const embed = link ? toEmbedUrl(link) : null
  const media = uploaded ?? (link && isDirectVideoUrl(link) ? link : null)
  const kind = media ? mediaKind(content.type, media) : null
  const office = media ? officeFormat(media) : null
  // The author's Display Size. Smaller than full width, the media keeps its own proportions instead of taking the height that is left.
  const size = parseDisplaySize(content.content)
  const sized: CSSProperties = size < 100 ? { width: `${size}%`, flex: '0 0 auto', height: 'auto', minHeight: 0 } : {}

  return (
    <div className={`module-viewer${fill ? ' fill' : ''}`}>
      {embed && (
        // YouTube / Vimeo players need scripts and their own origin; the frame is theirs, never ours.
        // eslint-disable-next-line react/iframe-missing-sandbox
        <iframe
          key={embed}
          src={embed}
          title={content.title}
          allowFullScreen
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
          className={fill ? 'module-media' : 'w-100 mb-3'}
          style={{ border: 0, borderRadius: 8, ...(fill && size === 100 ? {} : { aspectRatio: '16 / 9' }), ...sized }}
        />
      )}
      {kind === 'video' && media && (
        <video
          ref={videoRef}
          key={media}
          className={fill ? 'module-media w-100' : 'w-100 mb-3'}
          style={{ ...(fill ? { background: '#000', borderRadius: 8 } : { maxHeight: 520, background: '#000', borderRadius: 8 }), ...sized }}
          controls
          preload="metadata"
          src={media}
          aria-label={content.title}
          onLoadedMetadata={(ev) => onVideoReady(ev.currentTarget)}
          onPause={onVideoPause}
          onEnded={onVideoPause}
        />
      )}
      {kind === 'image' && media && <img src={media} alt={content.title} className={fill ? 'module-media' : 'img-fluid mb-3'} style={{ borderRadius: 8, ...sized }} />}
      {kind === 'document' && media && (
        <div className={fill ? 'module-media module-doc' : 'mb-3'}>
          {office ? (
            <Suspense fallback={<TenantLoader />}>
              <OfficeDocumentViewer key={media} url={media} format={office} title={content.title} fill={fill} />
            </Suspense>
          ) : (
            // eslint-disable-next-line react/iframe-missing-sandbox -- PDF viewers do not render inside a sandboxed frame; the file comes from our own API origin
            <iframe title={content.title} src={media} className={fill ? 'module-doc-frame' : undefined} style={fill ? { border: '1px solid var(--shell-line-100)', borderRadius: 8 } : { width: '100%', height: 520, border: '1px solid var(--shell-line-100)', borderRadius: 8 }} />
          )}
          {/* no "open in a new tab" and no download link: every document stays in the viewer */}
        </div>
      )}
      {html && <div className="module-html light-scope" dangerouslySetInnerHTML={{ __html: html }} />}
    </div>
  )
}
