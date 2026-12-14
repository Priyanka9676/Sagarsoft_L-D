import { useEffect, useState, type CSSProperties } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button, Checkbox } from 'antd'
import { ArrowLeft, Check, CircleCheck, Eye, Maximize2, Minimize2, ZoomIn, ZoomOut } from 'lucide-react'
import { acknowledgePolicy, downloadPublished, downloadPublishedVideo, openPolicy, publishedFile, publishedVideo, saveVideoProgress } from '../../api/hrPolicies'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { ContentLook } from '../learning-management/content/ContentLook'
import { dayTime, isPreviewable, MediaSwitch, PolicyContent, PolicyDocument, PolicyExternalVideo, PolicyVideo, type PolicyMediaKind } from './policyParts'

const ZOOM_STEPS = [50, 60, 75, 90, 100, 125, 150]
/** Pages fitted to a very wide screen are so large that little of one shows at a time, so they open smaller there. */
const startZoom = (fileName: string) => (window.innerWidth >= 1600 && !/\.xlsx$/i.test(fileName) ? 75 : 100)

/** Reading a published policy and acknowledging it. Opening the page records the view. */
export default function PolicyViewerPage() {
  const versionId = Number(useParams().versionId)
  const navigate = useNavigate()
  const notify = useNotify()
  const { data, error, refetch } = useQuery(() => openPolicy(versionId), `policy-view-${versionId}`)
  const [agreed, setAgreed] = useState(false)
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [chosenZoom, setChosenZoom] = useState<number | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [chosenKind, setChosenKind] = useState<PolicyMediaKind | null>(null)
  const [videoDone, setVideoDone] = useState(false)
  const [stoppedAt, setStoppedAt] = useState<number | null>(null) // newer than what the page was opened with

  useEffect(() => {
    if (!expanded) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setExpanded(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [expanded])

  if (error && !data) return <ErrorBlock error={error} onRetry={refetch} />
  if (!data || data.versionId !== versionId) return <LoadingBlock />

  const acknowledge = async () => {
    if (!agreed) { setMissing(true); return }
    setBusy(true)
    try {
      const done = await acknowledgePolicy(versionId)
      notify.success(done.message)
      navigate('/hr-policies')
    } catch (e) {
      notify.error(e)
      refetch()
    } finally {
      setBusy(false)
    }
  }

  // A version has a document, written (hybrid) content, a video, or some of them: the switch lists what it has, Document
  // on the left, and the reader picks.
  const { fileName, videoName, videoUrl, content } = data
  const hasVideo = !!videoName || !!videoUrl // a file, or a link
  const kinds = (['document', 'content', 'video'] as const).filter((k) => (k === 'document' ? !!fileName : k === 'content' ? !!content : hasVideo))
  // A video comes first: until it has played to the end, nothing else opens and Acknowledge stays off.
  // (Whoever has already acknowledged this version is not made to watch it again.)
  const seen = videoDone || data.videoWatched // to the end, now or on an earlier visit
  const mustWatch = hasVideo && !seen && !data.acknowledgedAt
  // Someone who has finished the video before starts on the document.
  const opening: PolicyMediaKind = content ? 'content' : hasVideo && !(data.videoWatched && fileName) ? 'video' : 'document'
  const kind: PolicyMediaKind = mustWatch ? 'video' : chosenKind && kinds.includes(chosenKind) ? chosenKind : opening
  // A failed save only means the video starts earlier next time, so it is not shown to the reader.
  const keep = (seconds: number, leaving: boolean, end = false) => {
    setStoppedAt(seconds) // switching to the document and back carries on from here too
    saveVideoProgress(versionId, seconds, end, leaving).catch(() => undefined)
  }
  const watched = () => {
    keep(0, false, true) // finished: the next play starts from the beginning
    setVideoDone(true)
    setChosenKind(fileName ? 'document' : content ? 'content' : null) // then the rest opens
  }
  const previewable = kind === 'document' && !!fileName && isPreviewable(fileName)
  const zoom = chosenZoom ?? startZoom(fileName ?? '')
  const step = (by: 1 | -1) => setChosenZoom(ZOOM_STEPS[ZOOM_STEPS.indexOf(zoom) + by] ?? zoom)
  // No Download button in the reader. A file the browser cannot draw (.doc / .xls / .ppt) still has one on its card,
  // or it could not be read at all.
  const download = () => (kind === 'video' ? downloadPublishedVideo(versionId, videoName!) : downloadPublished(versionId, fileName!))

  return (
    <ContentLook>
      {/* A reader that fills the screen: one slim bar, the document, and the acknowledgement pinned under it. */}
      <div className={`policy-reader${expanded ? ' is-expanded' : ''}`}>
        <div className="policy-reader-bar">
          <Link to="/hr-policies" className="policy-reader-back" aria-label="Go Back" title="Go Back"><ArrowLeft size={18} aria-hidden="true" /></Link>
          <div className="policy-reader-heading">
            <h2 className="policy-reader-title text-truncate">{data.policyName}</h2>
            <div className="policy-reader-meta text-truncate">
              v{data.versionNumber} · {data.policyNumber}{data.isMandatory ? ' · Mandatory' : ''} · {kind === 'video' ? videoName ?? 'Video' : kind === 'content' ? 'Written content' : fileName}
            </div>
          </div>
          {(previewable || kinds.length > 1 || kind !== 'document') && (
            <div className="policy-reader-tools">
              {kinds.length > 1 && <MediaSwitch kinds={kinds} value={kind} onChange={setChosenKind} lockedExcept={mustWatch ? 'video' : undefined} />}
              {previewable && <div className="policy-reader-zoom" role="group" aria-label="Zoom">
                <Button type="text" aria-label="Zoom Out" icon={<ZoomOut size={16} />} disabled={zoom === ZOOM_STEPS[0]} onClick={() => step(-1)} />
                <span>{zoom}%</span>
                <Button type="text" aria-label="Zoom In" icon={<ZoomIn size={16} />} disabled={zoom === ZOOM_STEPS[ZOOM_STEPS.length - 1]} onClick={() => step(1)} />
              </div>}
              <Button icon={expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />} onClick={() => setExpanded(!expanded)}>
                {expanded ? 'Exit Full Screen' : 'Full Screen'}
              </Button>
            </div>
          )}
        </div>
        <div className="policy-reader-body" style={{ '--doc-zoom': zoom / 100 } as CSSProperties}>
          {kind === 'content' ? (
            <PolicyContent html={content!} />
          ) : kind === 'video' && !videoName ? (
            <PolicyExternalVideo bare url={videoUrl!} title={data.policyName} onEnded={watched} />
          ) : kind === 'video' ? (
            <PolicyVideo
              bare
              loadKey={`policy-video-${versionId}`}
              load={(signal) => publishedVideo(versionId, signal)}
              fileName={videoName!}
              onDownload={download}
              onEnded={watched}
              noSkip={mustWatch}
              startAt={stoppedAt ?? data.videoPosition}
              onProgress={keep}
            />
          ) : (
            <PolicyDocument
              bare
              loadKey={`policy-file-${versionId}`}
              load={(signal) => publishedFile(versionId, signal)}
              fileName={fileName!}
              onDownload={download}
            />
          )}
        </div>
        <div className="policy-reader-foot">
          <span className="policy-viewed"><Eye size={13} aria-hidden="true" /> Viewed</span>
          {data.acknowledgedAt ? (
            <span className="policy-acknowledged"><CircleCheck size={16} aria-hidden="true" /> {`Acknowledged on ${dayTime(data.acknowledgedAt)}`}</span>
          ) : (
            <div className="policy-ack-confirm">
              {missing && <span className="policy-error" role="alert">Please confirm you have read and understood the policy.</span>}
              {mustWatch && <span className="policy-help">Watch the video to the end to acknowledge.</span>}
              <Checkbox checked={agreed} disabled={mustWatch} onChange={(e) => { setAgreed(e.target.checked); setMissing(false) }}>
                I Have Read and Understood This General Policy Document.
              </Checkbox>
              <Button type="primary" icon={<Check size={14} />} loading={busy} disabled={mustWatch} onClick={acknowledge}>Acknowledge</Button>
            </div>
          )}
        </div>
      </div>
    </ContentLook>
  )
}
