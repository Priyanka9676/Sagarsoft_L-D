import { useEffect, useMemo, useRef, useState, type ReactNode, type SyntheticEvent } from 'react'
import DOMPurify from 'dompurify'
import { Button, Segmented } from 'antd'
import dayjs from 'dayjs'
import { BookOpen, Download, FileText, Video } from 'lucide-react'
import type { PolicyStatus } from '../../api/hrPolicies'
import { BrandModal } from '../../components/ui/BrandModal'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { StatusPill, type PillTone } from '../learning-management/adminParts'
import { isDirectVideoUrl, toEmbedUrl } from '../../components/ui/embedUrl'
import { DocumentViewer } from '../learning-management/content/DocumentViewer'

/** File types the picker offers; the API refuses anything else. */
export const ACCEPTED_FILES = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx'
export const ACCEPTED_VIDEOS = '.mp4,.webm,.mov,.m4v,.ogv'
const PREVIEWABLE = /\.(pdf|docx|pptx|xlsx)$/i
export const isPreviewable = (fileName: string) => PREVIEWABLE.test(fileName)

const STATUS: Record<PolicyStatus, { label: string; tone: PillTone }> = {
  draft: { label: 'Draft', tone: 'grey' },
  pending_review: { label: 'Pending Review', tone: 'amber' },
  approved: { label: 'Approved', tone: 'blue' },
  published: { label: 'Published', tone: 'green' },
  archived: { label: 'Archived', tone: 'grey' },
}
/** A version's status as the Course Schedule table shows a batch's: a soft pill with a dot. */
export const PolicyStatusBadge = ({ status }: { status: PolicyStatus | null }) => {
  const s = STATUS[status ?? 'draft']
  return <StatusPill tone={s.tone}>{s.label}</StatusPill>
}
/** "Mandatory" in a table: strong text, not a filled pill on nearly every row (what still needs doing is a column of its own). */
export const MandatoryBadge = () => <span className="policy-mandatory">Mandatory</span>

/** "1 record" / "8 records", as the previous LMS's list headers. */
export const records = (n: number) => `${n} ${n === 1 ? 'record' : 'records'}`

/** The previous LMS's list header: icon, title and (optionally) the count on the left; search and buttons on the right. */
export function ListHead({ icon, title, count, children }: { icon: ReactNode; title: string; count?: number; children?: ReactNode }) {
  return (
    <div className="pill-toolbar policy-list-head">
      <h6 className="policy-list-title">
        <span className="policy-list-icon" aria-hidden="true">{icon}</span>
        {title}
        {count !== undefined && <span className="list-card-count">({records(count)})</span>}
      </h6>
      {children && <div className="policy-list-tools">{children}</div>}
    </div>
  )
}

// "1 Oct 2026", as the Course Schedule table writes dates
export const day = (value?: string | null) => (value ? dayjs(value).format('D MMM YYYY') : '-')
export const dayTime = (value?: string | null) => (value ? dayjs(value).format('D MMM YYYY HH:mm') : '-')
export const dash = (value?: string | number | null) => (value === null || value === undefined || value === '' ? '-' : value)

type Loader = (signal: AbortSignal) => Promise<{ blob: Blob }>

/**
 * A policy file, fetched with the user's token (there is no public address for it) and shown from memory. PDF, .docx,
 * .pptx and .xlsx are drawn in the page; the old formats (.doc, .xls, .ppt) can only be downloaded.
 */
export function PolicyDocument({ loadKey, load, fileName, onDownload, bare = false }: {
  loadKey: string; load: Loader; fileName: string; onDownload: () => Promise<void>
  /** The caller already shows the file's name and its Download button. */
  bare?: boolean
}) {
  const notify = useNotify()
  const previewable = isPreviewable(fileName)
  const { data: url, error, refetch } = useQuery(
    (signal) => load(signal).then(({ blob }) => (signal.aborted ? '' : URL.createObjectURL(blob))),
    loadKey,
    previewable,
  )
  // Frees the file's memory when it is replaced or the viewer closes (nothing is loaded yet at mount).
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  const download = <Button icon={<Download size={14} />} onClick={() => onDownload().catch((e) => notify.error(e))}>Download</Button>

  if (!previewable) {
    return (
      <div className="doc-card">
        <span className="doc-card-badge">{(fileName.split('.').pop() ?? 'FILE').toUpperCase().slice(0, 4)}</span>
        <div className="doc-card-meta">
          <div className="doc-card-name text-truncate">{fileName}</div>
          <div className="doc-card-note">This file type cannot be previewed in the browser. Download it to read it.</div>
        </div>
        {download}
      </div>
    )
  }
  return (
    <div className="policy-document">
      {/* Above the file, so it can be saved even while the preview is loading or has failed. */}
      {!bare && (
        <div className="policy-document-bar">
          <span className="policy-document-name text-truncate">{fileName}</span>
          {download}
        </div>
      )}
      {error ? <ErrorBlock error={error} onRetry={refetch} />
        : !url ? <LoadingBlock label="Loading document..." />
        : <DocumentViewer key={url} url={url} fileName={fileName} />}
    </div>
  )
}

/** A policy video, fetched with the user's token and played from memory with the browser's own controls. */
export function PolicyVideo({ loadKey, load, fileName, onDownload, onEnded, noSkip = false, startAt = 0, onProgress, bare = false }: {
  loadKey: string; load: Loader; fileName: string; onDownload: () => Promise<void>
  /** Called when the video has played to its end, with where that is in seconds. */
  onEnded?: (seconds: number) => void
  /** The video still has to be watched: no jumping ahead of what has played, and no speeding it up. */
  noSkip?: boolean
  /** Where to carry on from, in seconds: where it was stopped. */
  startAt?: number
  /** Told where the video has got to: every few seconds and on pause, and (`leaving`) when the page is left. While it
   *  still has to be watched that is the furthest point reached; afterwards, simply where it is. */
  onProgress?: (seconds: number, leaving: boolean) => void
  /** The caller already shows the file's name and its Download button. */
  bare?: boolean
}) {
  const notify = useNotify()
  const { data: url, error, refetch } = useQuery(
    (signal) => load(signal).then(({ blob }) => (signal.aborted ? '' : URL.createObjectURL(blob))),
    loadKey,
  )
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  const watched = useRef(0) // how far it has played, in seconds
  const at = useRef(0) // where it is now
  const reported = useRef(0)
  const latest = useRef({ report: onProgress, noSkip })
  useEffect(() => { latest.current = { report: onProgress, noSkip } })
  const position = () => (latest.current.noSkip ? watched.current : at.current)
  const save = (leaving = false) => {
    const now = position()
    if (!latest.current.report || Math.abs(now - reported.current) < 0.5) return // nothing new
    reported.current = now
    latest.current.report(now, leaving)
  }
  // Leaving the reader, switching tabs or closing the window saves where it had got to.
  const saveNow = useRef(save)
  useEffect(() => { saveNow.current = save })
  useEffect(() => {
    const leave = () => saveNow.current(true)
    window.addEventListener('pagehide', leave)
    document.addEventListener('visibilitychange', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      document.removeEventListener('visibilitychange', leave)
      leave()
    }
  }, [])
  // The browser's controls cannot switch off only "forward", so a jump ahead is put back where the viewer had got to.
  // Going back to see something again is always allowed.
  const guard = noSkip ? {
    onSeeking: (e: SyntheticEvent<HTMLVideoElement>) => {
      const v = e.currentTarget
      if (v.currentTime > watched.current + 0.5) v.currentTime = watched.current
    },
    onRateChange: (e: SyntheticEvent<HTMLVideoElement>) => {
      if (e.currentTarget.playbackRate > 1) e.currentTarget.playbackRate = 1
    },
    controlsList: 'nodownload noplaybackrate', // replaces the reader's 'nodownload' below
    disablePictureInPicture: true,
  } : {}
  const track = {
    onLoadStart: () => { watched.current = 0; at.current = 0; reported.current = 0 },
    // Carries on where it was stopped (not when that was the very end).
    onLoadedMetadata: (e: SyntheticEvent<HTMLVideoElement>) => {
      const v = e.currentTarget
      if (startAt > 0 && !(startAt > v.duration - 1)) {
        watched.current = at.current = reported.current = startAt
        v.currentTime = startAt
      }
    },
    onTimeUpdate: (e: SyntheticEvent<HTMLVideoElement>) => {
      const v = e.currentTarget
      if (v.seeking) return
      at.current = v.currentTime
      watched.current = Math.max(watched.current, v.currentTime)
      if (Math.abs(position() - reported.current) >= 5) save()
    },
    // The end has its own report (onEnded), so the pause that comes with it is not saved as a stopping place.
    onPause: (e: SyntheticEvent<HTMLVideoElement>) => { if (!e.currentTarget.ended) save() },
  }

  return (
    <div className="policy-document policy-video">
      {!bare && (
        <div className="policy-document-bar">
          <span className="policy-document-name text-truncate">{fileName}</span>
          <Button icon={<Download size={14} />} onClick={() => onDownload().catch((e) => notify.error(e))}>Download</Button>
        </div>
      )}
      {error ? <ErrorBlock error={error} onRetry={refetch} />
        : !url ? <LoadingBlock label="Loading video..." />
        : <video key={url} className="policy-video-player" src={url} controls preload="metadata" aria-label={fileName} onEnded={(e) => onEnded?.(e.currentTarget.currentTime)} controlsList={bare ? 'nodownload' : undefined} {...track} {...guard} />}
    </div>
  )
}

/** A message from a YouTube / Vimeo player that says the video has played to its end. */
function isFinished(raw: unknown): boolean {
  let m: { event?: string; info?: unknown } | null = null
  try { m = typeof raw === 'string' ? JSON.parse(raw) : (raw as typeof m) } catch { return false }
  if (!m || typeof m !== 'object') return false
  const info = m.info as { playerState?: number } | number | undefined
  return m.event === 'finish' // Vimeo
    || (m.event === 'onStateChange' && info === 0) // YouTube
    || (m.event === 'infoDelivery' && typeof info === 'object' && info?.playerState === 0)
}

/**
 * A video that is a link, as on a Course Content video module: YouTube and Vimeo play in their own frame, a direct
 * .mp4 / .webm / .ogg / .mov link in the browser's player; anything else is only a link. The two frames report when
 * they finish, so `onEnded` works for them as it does for a file. If they cannot (a blocker), "I Have Finished Watching" is there.
 */
export function PolicyExternalVideo({ url, title, onEnded, bare = false }: { url: string; title: string; onEnded?: () => void; bare?: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const embed = toEmbedUrl(url)
  const youtube = !!embed && embed.includes('youtube')
  useEffect(() => {
    if (!embed || !onEnded) return
    const listen = (e: MessageEvent) => { if (e.source === frame.current?.contentWindow && isFinished(e.data)) onEnded() }
    window.addEventListener('message', listen)
    return () => window.removeEventListener('message', listen)
  }, [embed, onEnded])
  // Asks the player to report what it does (nothing is sent until the frame has loaded).
  const subscribe = () => {
    const target = frame.current?.contentWindow
    if (!target) return
    if (youtube) {
      target.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*')
      target.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'], id: 1, channel: 'widget' }), '*')
    } else {
      target.postMessage(JSON.stringify({ method: 'addEventListener', value: 'finish' }), '*')
    }
  }
  return (
    <div className="policy-document policy-video">
      {!bare && <div className="policy-document-bar"><span className="policy-document-name text-truncate">{title}</span></div>}
      {embed ? (
        <>
          <iframe
            ref={frame}
            src={youtube ? `${embed}?enablejsapi=1` : embed}
            title={title}
            onLoad={subscribe}
            allowFullScreen
            sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
            className="policy-video-frame"
          />
          {onEnded && <div className="policy-video-done"><Button size="small" onClick={onEnded}>I Have Finished Watching</Button></div>}
        </>
      ) : isDirectVideoUrl(url)
        ? <video className="policy-video-player" src={url} controls preload="metadata" aria-label={title} onEnded={onEnded} />
        : <a href={url} target="_blank" rel="noreferrer" className="small">{url}</a>}
    </div>
  )
}

/** What a version is made of: its document, the content written in the editor (hybrid), its video. */
export type PolicyMediaKind = 'document' | 'content' | 'video'
const KIND_LOOK: Record<PolicyMediaKind, { label: string; icon: ReactNode }> = {
  document: { label: 'Document', icon: <FileText size={14} aria-hidden="true" /> },
  content: { label: 'Content', icon: <BookOpen size={14} aria-hidden="true" /> },
  video: { label: 'Video', icon: <Video size={14} aria-hidden="true" /> },
}

/** Written (hybrid) content, as a Course Content hybrid module shows it: the editor's HTML, cleaned. */
export function PolicyContent({ html }: { html: string }) {
  // sanitised here; authored by a policy administrator in the content editor, never typed by the reader
  const clean = useMemo(() => DOMPurify.sanitize(html, { ADD_ATTR: ['target', 'data-name'] }), [html])
  return (
    <div className="policy-document policy-content">
      {/* eslint-disable-next-line react/no-danger */}
      <div className="module-html light-scope" style={{ color: 'var(--shell-text-700)' }} dangerouslySetInnerHTML={{ __html: clean }} />
    </div>
  )
}

/** Left to right: Document, Content, Video, whichever the version has. The reader picks which one to read. */
export function MediaSwitch({ kinds, value, onChange, lockedExcept }: {
  kinds: PolicyMediaKind[]; value: PolicyMediaKind; onChange: (kind: PolicyMediaKind) => void
  /** Everything but this one is shut (the video that has to be watched first). */
  lockedExcept?: PolicyMediaKind
}) {
  return (
    <Segmented<PolicyMediaKind>
      className="policy-media-switch"
      aria-label="Show"
      value={value}
      onChange={onChange}
      options={kinds.map((kind) => {
        const locked = !!lockedExcept && kind !== lockedExcept
        return {
          value: kind,
          disabled: locked,
          label: (
            <span className="policy-media-option" title={locked ? 'Watch the video to the end to open this' : undefined}>
              {KIND_LOOK[kind].icon} {KIND_LOOK[kind].label}
            </span>
          ),
        }
      })}
    />
  )
}

export interface MediaSource { name: string; load: Loader; onDownload: () => Promise<void> }

/** The version's document, written content and/or video: one alone is shown as it is; with more, the switch chooses. */
export function PolicyMedia({ loadKey, document, video, videoUrl = null, content = null }: {
  loadKey: string; document: MediaSource | null; video: MediaSource | null
  /** the video as a link, when there is no video file */
  videoUrl?: string | null
  /** the content written in the editor */
  content?: string | null
}) {
  const [chosen, setChosen] = useState<PolicyMediaKind | null>(null)
  const hasVideo = !!video || !!videoUrl
  const kinds = (['document', 'content', 'video'] as const).filter((k) => (k === 'document' ? !!document : k === 'content' ? !!content : hasVideo))
  const kind = chosen && kinds.includes(chosen) ? chosen : kinds[0]
  return (
    <>
      {kinds.length > 1 && <div className="policy-media-bar"><MediaSwitch kinds={kinds} value={kind} onChange={setChosen} /></div>}
      {kind === 'content' && content ? <PolicyContent html={content} />
        : kind === 'video' && hasVideo
          ? (video
            ? <PolicyVideo loadKey={`${loadKey}-video`} load={video.load} fileName={video.name} onDownload={video.onDownload} />
            : <PolicyExternalVideo url={videoUrl!} title="Policy video" />)
          : document && <PolicyDocument loadKey={`${loadKey}-document`} load={document.load} fileName={document.name} onDownload={document.onDownload} />}
    </>
  )
}

export function PreviewModal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <BrandModal open title={title} width={900} footer={null} onCancel={onClose} destroyOnHidden>
      {children}
    </BrandModal>
  )
}
