import { useEffect, type ReactNode } from 'react'
import { Button } from 'antd'
import dayjs from 'dayjs'
import { Download } from 'lucide-react'
import type { PolicyStatus } from '../../api/hrPolicies'
import { BrandModal } from '../../components/ui/BrandModal'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { StatusPill, type PillTone } from '../learning-management/adminParts'
import { DocumentViewer } from '../learning-management/content/DocumentViewer'

/** File types the picker offers; the API refuses anything else. */
export const ACCEPTED_FILES = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx'
const PREVIEWABLE = /\.(pdf|docx|pptx)$/i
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
 * A policy file, fetched with the user's token (there is no public address for it) and shown from memory. PDF, .docx
 * and .pptx are drawn in the page; other types can only be downloaded.
 */
export function PolicyDocument({ loadKey, load, fileName, onDownload }: { loadKey: string; load: Loader; fileName: string; onDownload: () => Promise<void> }) {
  const notify = useNotify()
  const previewable = isPreviewable(fileName)
  const { data: url, error, refetch } = useQuery(
    (signal) => load(signal).then(({ blob }) => (signal.aborted ? '' : URL.createObjectURL(blob))),
    loadKey,
    previewable,
  )
  // Frees the file's memory when it is replaced or the viewer closes (nothing is loaded yet at mount).
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])

  if (!previewable) {
    return (
      <div className="doc-card">
        <span className="doc-card-badge">{(fileName.split('.').pop() ?? 'FILE').toUpperCase().slice(0, 4)}</span>
        <div className="doc-card-meta">
          <div className="doc-card-name text-truncate">{fileName}</div>
          <div className="doc-card-note">This file type cannot be previewed in the browser. Download it to read it.</div>
        </div>
        <Button icon={<Download size={14} />} onClick={() => onDownload().catch((e) => notify.error(e))}>Download</Button>
      </div>
    )
  }
  if (error) return <ErrorBlock error={error} onRetry={refetch} />
  if (!url) return <LoadingBlock label="Loading document..." />
  return <div className="policy-document"><DocumentViewer key={url} url={url} fileName={fileName} /></div>
}

export function PreviewModal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <BrandModal open title={title} width={900} footer={null} onCancel={onClose} destroyOnHidden>
      {children}
    </BrandModal>
  )
}
