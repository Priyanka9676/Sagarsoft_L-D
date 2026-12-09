import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button, Checkbox } from 'antd'
import { ArrowLeft, Check, CircleCheck, Eye } from 'lucide-react'
import { acknowledgePolicy, downloadPublished, openPolicy, publishedFile } from '../../api/hrPolicies'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { ContentLook } from '../learning-management/content/ContentLook'
import { dayTime, PolicyDocument } from './policyParts'

/** Reading a published policy and acknowledging it. Opening the page records the view. */
export default function PolicyViewerPage() {
  const versionId = Number(useParams().versionId)
  const navigate = useNavigate()
  const notify = useNotify()
  const { data, error, refetch } = useQuery(() => openPolicy(versionId), `policy-view-${versionId}`)
  const [agreed, setAgreed] = useState(false)
  const [missing, setMissing] = useState(false)
  const [busy, setBusy] = useState(false)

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

  return (
    <ContentLook>
      {/* As the previous LMS: the title over the document, then the acknowledgement in a card of its own. */}
      <div className="policy-page">
        <Link to="/hr-policies" className="policy-back"><ArrowLeft size={14} aria-hidden="true" /> Go Back</Link>
        <h5 className="policy-viewer-title">{data.policyName}</h5>
        <p className="policy-viewer-sub">
          v{data.versionNumber} · {data.policyNumber}{data.isMandatory ? ' · Mandatory' : ''}
        </p>
        <div className="policy-card policy-document-card">
          <PolicyDocument
            loadKey={`policy-file-${versionId}`}
            load={(signal) => publishedFile(versionId, signal)}
            fileName={data.fileName}
            onDownload={() => downloadPublished(versionId, data.fileName)}
          />
        </div>
        <div className="policy-card policy-ack">
          <span className="policy-viewed"><Eye size={13} aria-hidden="true" /> Viewed</span>
          {data.acknowledgedAt ? (
            <span className="policy-acknowledged"><CircleCheck size={16} aria-hidden="true" /> {`Acknowledged on ${dayTime(data.acknowledgedAt)}`}</span>
          ) : (
            <div className="policy-ack-confirm">
              {missing && <span className="policy-error" role="alert">Please confirm you have read and understood the policy.</span>}
              <Checkbox checked={agreed} onChange={(e) => { setAgreed(e.target.checked); setMissing(false) }}>
                I Have Read and Understood This General Policy Document.
              </Checkbox>
              <Button type="primary" icon={<Check size={14} />} loading={busy} onClick={acknowledge}>Acknowledge</Button>
            </div>
          )}
        </div>
      </div>
    </ContentLook>
  )
}
