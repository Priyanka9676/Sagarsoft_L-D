import { Fragment, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Button, Form, Input, Modal } from 'antd'
import { Archive, ArrowLeft, Check, CircleAlert, CloudUpload, Download, Eye, FolderCheck, History, Megaphone, Send, X } from 'lucide-react'
import {
  downloadVersion, downloadVersionVideo, getPolicy, policyFilters, updatePolicy, uploadVersion, versionAction, versionFile,
  versionVideo,
  type PolicyDetail, type PolicyVersion, type VersionAction,
} from '../../api/hrPolicies'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { Badge } from '../../components/ui/Badge'
import { FieldLabel } from '../../components/ui/FieldLabel'
import { IconButton } from '../../components/ui/IconButton'
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { ContentLook } from '../learning-management/content/ContentLook'
import { DetailFields, FileFields, MandatoryField, toFormData, type DetailValues, type FileValues } from './policyForm'
import { day, dayTime, PolicyMedia, PolicyStatusBadge, PreviewModal, records } from './policyParts'

/** A card's header, as the previous LMS's: icon, title and (optionally) the count. */
function CardHead({ icon, title, count }: { icon: ReactNode; title: string; count?: number }) {
  return (
    <h6 className="policy-card-title">
      <span className="policy-list-icon" aria-hidden="true">{icon}</span>
      {title}
      {count !== undefined && <span className="list-card-count">({records(count)})</span>}
    </h6>
  )
}

const DONE: Record<VersionAction, string> = {
  submit: 'Submitted for review.',
  approve: 'Version approved.',
  reject: 'Version rejected and returned to Draft.',
  publish: 'Published.',
  archive: 'Version archived.',
}
const sentence = (action: string) => {
  const words = action.replaceAll('_', ' ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

function Metadata({ policy, onSaved }: { policy: PolicyDetail; onSaved: (p: PolicyDetail) => void }) {
  const { has } = useAuth()
  const notify = useNotify()
  const [form] = Form.useForm<DetailValues>()
  const [busy, setBusy] = useState(false)
  const canManage = has(P.policyAdmin)
  // The drop-down values are only needed by someone who can change them.
  const filters = useQuery((signal) => policyFilters(signal), 'policy-filters', canManage)

  const save = async () => {
    const v = await form.validateFields().catch(() => null)
    if (!v) return
    setBusy(true)
    try {
      onSaved(await updatePolicy(policy.id, {
        policyName: v.policyName, category: v.category ?? '', location: v.location ?? '', department: v.department ?? '',
        description: v.description ?? '', isMandatory: !!v.isMandatory,
      }))
      notify.success('Policy updated.')
    } catch (e) {
      if (!notify.fieldErrors(form, e)) notify.error(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="policy-card">
      <CardHead icon={<FolderCheck size={16} />} title="Policy Metadata" />
      <Form<DetailValues>
        form={form}
        layout="vertical"
        requiredMark={false}
        disabled={!canManage}
        className="policy-form"
        initialValues={{
          policyName: policy.policyName, category: policy.category ?? '', location: policy.location ?? '',
          department: policy.department ?? '', description: policy.description ?? '', isMandatory: policy.isMandatory,
        }}
      >
        <DetailFields
          filters={filters.data}
          location={policy.location ?? undefined}
          department={policy.department ?? undefined}
          number={
            <Form.Item label={<FieldLabel label="Policy Number" hint="Policy Number cannot be changed after creation." />}>
              <Input aria-label="Policy Number" value={policy.policyNumber} disabled />
            </Form.Item>
          }
        />
        <MandatoryField />
        {canManage && <div><Button type="primary" loading={busy} onClick={save}>Save Changes</Button></div>}
      </Form>
    </div>
  )
}

function NewVersion({ policyId, onUploaded }: { policyId: number; onUploaded: (p: PolicyDetail) => void }) {
  const notify = useNotify()
  const [form] = Form.useForm<FileValues>()
  const [busy, setBusy] = useState(false)

  const upload = async () => {
    const v = await form.validateFields().catch(() => null)
    if (!v) return
    setBusy(true)
    try {
      const updated = await uploadVersion(policyId, toFormData(v))
      notify.success(`Version ${updated.versions[0]?.versionNumber} uploaded as Draft.`)
      form.resetFields()
      onUploaded(updated)
    } catch (e) {
      if (!notify.fieldErrors(form, e)) notify.error(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="policy-card">
      <CardHead icon={<CloudUpload size={16} />} title="Upload New Version" />
      <Form<FileValues> form={form} layout="vertical" requiredMark={false} className="policy-form">
        <FileFields documentLabel="Replacement Document" missing="Add a replacement document or a video." />
        <div>
          <Button type="primary" loading={busy} onClick={upload}>Upload as New Version</Button>
          <p className="policy-help">Starts as Draft — it won&apos;t affect the currently published version until it goes through review and is published.</p>
        </div>
      </Form>
    </div>
  )
}

function VersionEntry({ version, live, onAction, onReject, onPreview }: {
  version: PolicyVersion
  live: boolean
  onAction: (v: PolicyVersion, a: VersionAction) => Promise<void>
  onReject: (v: PolicyVersion) => void
  onPreview: (v: PolicyVersion) => void
}) {
  const { has } = useAuth()
  const notify = useNotify()
  const [busy, setBusy] = useState<VersionAction | null>(null)
  const act = async (action: VersionAction) => {
    setBusy(action)
    await onAction(version, action)
    setBusy(null)
  }
  // As the previous LMS: the step forward is the brand button; approving is green, rejecting red, archiving plain.
  const button = (action: VersionAction, label: string, icon: ReactNode, look: 'primary' | 'approve' | 'plain' = 'primary') => (
    <Button
      key={action}
      size="small"
      type={look === 'primary' ? 'primary' : 'default'}
      className={look === 'approve' ? 'policy-btn-approve' : undefined}
      icon={icon}
      loading={busy === action}
      onClick={() => act(action)}
    >
      {label}
    </Button>
  )
  const steps = [
    version.status === 'draft' && has(P.policyAdmin) && button('submit', 'Submit for Review', <Send size={13} />),
    version.status === 'pending_review' && has(P.policyApprove) && (
      <Fragment key="review">
        {button('approve', 'Approve', <Check size={13} />, 'approve')}
        <Button size="small" danger icon={<X size={13} />} onClick={() => onReject(version)}>Reject</Button>
      </Fragment>
    ),
    version.status === 'approved' && has(P.policyAdmin) && button('publish', 'Publish', <Megaphone size={13} />),
    version.status === 'published' && has(P.policyAdmin) && button('archive', 'Archive', <Archive size={13} />, 'plain'),
  ].filter(Boolean)

  return (
    <li className="policy-version">
      <div className="d-flex justify-content-between align-items-start gap-3">
        <div className="min-w-0">
          <div className="d-flex align-items-center gap-2 flex-wrap">
            <strong className="policy-version-number">v{version.versionNumber}</strong>
            <PolicyStatusBadge status={version.status} />
            {live && <Badge tone="purple">Live</Badge>}
          </div>
          <div className="policy-sub">{[version.fileName, version.content && 'Written content', version.videoName ?? (version.videoUrl && 'Video link')].filter(Boolean).join(' · ')} · uploaded {day(version.uploadedAt)}</div>
          {version.rejectionReason && <div className="policy-error"><CircleAlert size={13} aria-hidden="true" /> Rejected: {version.rejectionReason}</div>}
        </div>
        <div className="d-flex gap-1 flex-shrink-0">
          <IconButton icon={<Eye size={14} />} title="Preview" tone="purple" onClick={() => onPreview(version)} />
          {version.fileName && (
            <IconButton icon={<Download size={14} />} title="Download" tone="slate" onClick={() => downloadVersion(version.id, version.fileName!).catch((e) => notify.error(e))} />
          )}
        </div>
      </div>
      {steps.length > 0 && <div className="d-flex gap-2 flex-wrap mt-2">{steps}</div>}
      <ul className="policy-history">
        {version.history.map((h, i) => (
          <li key={i}>
            {sentence(h.action)} by {h.actorName ?? 'system'} — {dayTime(h.at)}{h.comment ? `: ${h.comment}` : ''}
          </li>
        ))}
      </ul>
    </li>
  )
}

function EditPolicy({ initial }: { initial: PolicyDetail }) {
  const { has } = useAuth()
  const notify = useNotify()
  // Every change returns the whole policy, so the page never has to read it again.
  const [policy, setPolicy] = useState(initial)
  const [preview, setPreview] = useState<PolicyVersion | null>(null)
  const [rejecting, setRejecting] = useState<PolicyVersion | null>(null)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)

  const act = async (version: PolicyVersion, action: VersionAction, reason?: string) => {
    try {
      setPolicy(await versionAction(version.id, action, reason))
      notify.success(DONE[action])
      setRejecting(null)
    } catch (e) {
      notify.error(e)
    }
  }

  return (
    <div className="policy-page">
      <Link to="/hr-policy-admin" className="policy-back"><ArrowLeft size={14} aria-hidden="true" /> Back to Policies</Link>
      <h5 className="policy-title">{policy.policyNumber} — {policy.policyName}</h5>
      <div className="row g-3">
        <div className="col-lg-6 d-flex flex-column gap-3">
          <Metadata policy={policy} onSaved={setPolicy} />
          {has(P.policyAdmin) && <NewVersion policyId={policy.id} onUploaded={setPolicy} />}
        </div>
        <div className="col-lg-6">
          <div className="policy-card">
            <CardHead icon={<History size={16} />} title="Versions" count={policy.versions.length} />
            {policy.versions.length === 0 ? (
              <EmptyBlock text="No versions have been uploaded for this policy yet." />
            ) : (
              <ul className="list-unstyled mb-0">
                {policy.versions.map((v) => (
                  <VersionEntry
                    key={v.id}
                    version={v}
                    live={v.id === policy.publishedVersionId}
                    onAction={act}
                    onReject={(version) => { setComment(''); setRejecting(version) }}
                    onPreview={setPreview}
                  />
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {preview && (
        <PreviewModal title={`v${preview.versionNumber}`} onClose={() => setPreview(null)}>
          <PolicyMedia
            loadKey={`policy-preview-${preview.id}`}
            document={preview.fileName ? {
              name: preview.fileName, load: (signal) => versionFile(preview.id, signal),
              onDownload: () => downloadVersion(preview.id, preview.fileName!),
            } : null}
            video={preview.videoName ? {
              name: preview.videoName, load: (signal) => versionVideo(preview.id, signal),
              onDownload: () => downloadVersionVideo(preview.id, preview.videoName!),
            } : null}
            videoUrl={preview.videoUrl}
            content={preview.content}
          />
        </PreviewModal>
      )}
      <Modal
        centered
        open={!!rejecting}
        title={rejecting ? `Reject ${policy.policyName} v${rejecting.versionNumber}` : ''}
        okText="Reject"
        okButtonProps={{ danger: true, disabled: !comment.trim(), loading: busy }}
        onCancel={() => setRejecting(null)}
        onOk={async () => {
          setBusy(true)
          await act(rejecting!, 'reject', comment.trim())
          setBusy(false)
        }}
        destroyOnHidden
      >
        <FieldLabel label="Comment" required />
        <Input.TextArea
          aria-label="Comment"
          rows={4}
          maxLength={2000}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          placeholder="Explain what needs to change before this can be approved."
        />
      </Modal>
    </div>
  )
}

export default function PolicyEditPage() {
  const policyId = Number(useParams().policyId)
  const { data, error, refetch } = useQuery((signal) => getPolicy(policyId, signal), `policy-${policyId}`)
  return (
    <ContentLook>
      {error && !data ? (
        <ErrorBlock error={error} onRetry={refetch} />
      ) : data?.id === policyId ? (
        <EditPolicy key={policyId} initial={data} />
      ) : (
        <LoadingBlock />
      )}
    </ContentLook>
  )
}
