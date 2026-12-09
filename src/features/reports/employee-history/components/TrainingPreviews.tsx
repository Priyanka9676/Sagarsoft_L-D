import { Button } from 'antd'
import { ClipboardList } from 'lucide-react'
import { BrandModal } from '../../../../components/ui/BrandModal'
import { CertificateModal } from '../../../self-service/CertificateModal'
import { ScoreReportView } from '../../ScoreReportView'
import type { TrainingPreview } from '../types'

/** The certificate popup and the score report popup of a training row (the same ones as the Learning Progress report). */
export function TrainingPreviews({ preview, onClose }: { preview: TrainingPreview; onClose: () => void }) {
  return (
    <>
      <CertificateModal
        certificateId={preview?.kind === 'certificate' ? preview.training.certificateId ?? null : null}
        title={preview?.training.courseName}
        onClose={onClose}
      />
      <BrandModal
        open={preview?.kind === 'score'}
        onCancel={onClose}
        footer={<Button onClick={onClose}>Close</Button>}
        destroyOnHidden
        title={preview?.training.courseName ?? 'Score Report'}
        subtitle="Score report"
        icon={<ClipboardList size={20} />}
      >
        {preview?.kind === 'score' && <ScoreReportView enrollmentId={preview.training.enrollmentId} />}
      </BrandModal>
    </>
  )
}
