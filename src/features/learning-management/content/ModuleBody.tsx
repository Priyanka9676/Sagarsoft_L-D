import { useMemo } from 'react'
import DOMPurify from 'dompurify'
import { isDirectVideoUrl, toEmbedUrl } from '../../../components/ui/embedUrl'
import { absoluteUrl } from '../../../config/env'
import { parseDisplaySize, parseVideoUrl } from './displaySize'
import { DocumentViewer } from './DocumentViewer'

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp'])
const VIDEO_EXT = new Set(['.mp4', '.webm', '.mov', '.ogg'])
const extOf = (name: string) => {
  const clean = name.split('?')[0]
  return clean.slice(clean.lastIndexOf('.')).toLowerCase()
}

/** Authored HTML (text / hybrid modules). Attached documents, which the editor saves as small file cards, are opened up
 *  here into the real document (PDF / Word pages in the shared viewer); everything else is shown as written. */
function RichContent({ html }: { html: string }) {
  const parts = useMemo(() => {
    const clean = DOMPurify.sanitize(html, { ADD_ATTR: ['target', 'data-name'] })
    const doc = new DOMParser().parseFromString(`<div>${clean}</div>`, 'text/html')
    const out: ({ kind: 'html'; html: string } | { kind: 'doc'; href: string; name: string })[] = []
    let buffer = ''
    const flush = () => {
      if (buffer.trim()) out.push({ kind: 'html', html: buffer })
      buffer = ''
    }
    doc.body.firstElementChild?.childNodes.forEach((node) => {
      if (node instanceof HTMLElement && node.matches('a.rte-doc[href]')) {
        flush()
        out.push({ kind: 'doc', href: node.getAttribute('href') ?? '', name: node.getAttribute('data-name') ?? 'Document' })
      } else buffer += node instanceof HTMLElement ? node.outerHTML : (node.textContent ?? '')
    })
    flush()
    return out
  }, [html])

  return (
    <div className="small module-html light-scope" style={{ color: 'var(--shell-text-700)' }}>
      {parts.map((p, i) =>
        p.kind === 'html' ? (
          // sanitised above with DOMPurify; authored in the content editor, not learner input
          // eslint-disable-next-line react/no-danger
          <div key={i} dangerouslySetInnerHTML={{ __html: p.html }} />
        ) : (
          <div key={i} className="my-3">
            <div className="fw-semibold mb-1" style={{ fontSize: 13, color: 'var(--shell-primary)' }}>{p.name}</div>
            <DocumentViewer key={p.href} url={absoluteUrl(p.href) ?? p.href} fileName={p.name} />
          </div>
        ),
      )}
    </div>
  )
}

/**
 * A (non-SCORM) module's content by type, exactly as the platform's preview shows it: written content, an external
 * video, and the attached image / video / document (PDF, Word and PowerPoint pages drawn in the shared frame).
 */
export function ModuleBody({ module }: { module: { title: string; type: string; content?: string | null; mediaUrl?: string | null } }) {
  const mediaUrl = absoluteUrl(module.mediaUrl)
  const ext = mediaUrl ? extOf(mediaUrl) : ''
  const size = parseDisplaySize(module.content)
  const externalVideo = module.type === 'video' && !mediaUrl ? parseVideoUrl(module.content) : ''
  const fileName = mediaUrl ? decodeURIComponent(mediaUrl.split('?')[0].split('/').pop() ?? '') : ''

  return (
    <>
      {module.type === 'text' || module.type === 'hybrid' ? (
        module.content ? <RichContent html={module.content} /> : <p className="small mb-0" style={{ color: 'var(--shell-text-400)' }}>No content written yet.</p>
      ) : null}

      {externalVideo &&
        (toEmbedUrl(externalVideo) ? (
          // YouTube / Vimeo players need scripts and their own origin; the frame is theirs, never ours.
          // eslint-disable-next-line react/iframe-missing-sandbox
          <iframe src={toEmbedUrl(externalVideo) ?? ''} title={module.title} allowFullScreen sandbox="allow-scripts allow-same-origin allow-presentation allow-popups" className="rounded-2 border" style={{ width: `${size}%`, maxWidth: '100%', aspectRatio: '16 / 9', border: 0 }} />
        ) : isDirectVideoUrl(externalVideo) ? (
          <video src={externalVideo} controls className="rounded-2 border" style={{ width: `${size}%`, maxWidth: '100%' }} />
        ) : (
          <a href={externalVideo} target="_blank" rel="noreferrer" className="small">{externalVideo}</a>
        ))}

      {mediaUrl && (
        <div className={module.type === 'hybrid' ? 'mt-2' : undefined}>
          {module.type === 'image' || IMAGE_EXT.has(ext) ? (
            <img src={mediaUrl} alt="" className="rounded-2 border" style={{ width: `${size}%`, maxWidth: '100%', height: 'auto', objectFit: 'contain' }} />
          ) : module.type === 'video' || VIDEO_EXT.has(ext) ? (
            <video src={mediaUrl} controls className="rounded-2 border" style={{ width: `${size}%`, maxWidth: '100%' }} />
          ) : (
            // PDF, Word (.docx) and PowerPoint (.pptx) are drawn on the page in one shared frame; .doc / .ppt get a file card.
            <DocumentViewer key={mediaUrl} url={mediaUrl} fileName={fileName} />
          )}
        </div>
      )}

      {!module.content && !mediaUrl && !externalVideo && module.type !== 'text' && module.type !== 'hybrid' && (
        <p className="small mb-0" style={{ color: 'var(--shell-text-400)' }}>No file attached yet.</p>
      )}
    </>
  )
}
