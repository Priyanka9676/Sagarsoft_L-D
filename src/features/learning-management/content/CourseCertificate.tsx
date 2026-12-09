import { useState } from 'react'
import { Button } from 'antd'
import { Award, Download, Maximize2 } from 'lucide-react'
import { getContentCertificateSample } from '../../../api/learning'
import type { CertificateDetail, CourseDetail } from '../../../api/types'
import { BrandModal } from '../../../components/ui/BrandModal'
import { useQuery } from '../../../hooks/useQuery'
import { useTemplateName } from './useTemplateName'
import { CertificatePaper } from '../../self-service/CertificatePaper'
import { useCertificateDownload } from '../../self-service/useCertificateDownload'

export const DESIGN_NAME = { classic: 'Classic', modern: 'Modern', elegant: 'Elegant', corporate: 'Corporate', minimal: 'Minimal', sidebar: 'Sidebar' } as const
const designOf = (cert: CertificateDetail | undefined) => DESIGN_NAME[cert?.layout ?? 'classic']

/**
 * The certificate a course issues, beside the course in Course Content: a small sheet of it (a sample learner; nothing
 * is issued) with its template and design. Clicking it opens the certificate full size, with its PDF to download.
 */
export function CourseCertificate({ course }: { course: CourseDetail }) {
  const sample = useQuery<CertificateDetail>((s) => getContentCertificateSample(course.id, s), `content-certificate-sample-${course.id}`)
  const [open, setOpen] = useState(false)
  const template = useTemplateName(course)

  return (
    <div className="crd-cert">
      <h4 className="crd-h">Certificate</h4>
      <button
        type="button"
        className="crd-cert-paper light-scope"
        onClick={() => setOpen(true)}
        disabled={!sample.data}
        aria-label={`View the ${template} certificate`}
      >
        {sample.data ? (
          <>
            <CertificatePaper cert={sample.data} size="thumb" label={`Sample certificate for ${course.name}`} />
            <span className="crd-cert-zoom" aria-hidden="true">
              <Maximize2 size={13} /> View
            </span>
          </>
        ) : (
          <span className="crd-cert-empty">
            <Award size={18} aria-hidden="true" />
            {sample.error ? 'Preview not available' : 'Loading certificate…'}
          </span>
        )}
      </button>
      <div className="crd-cert-meta">
        <strong className="text-truncate">{template}</strong>
        {sample.data && <span className="crd-cert-design">{designOf(sample.data)}</span>}
      </div>
      {sample.data && <CertificateSampleModal course={course} cert={sample.data} open={open} onClose={() => setOpen(false)} />}
    </div>
  )
}

/** The course's certificate full size, in the platform's certificate popup. */
function CertificateSampleModal({ course, cert, open, onClose }: { course: CourseDetail; cert: CertificateDetail; open: boolean; onClose: () => void }) {
  const templateName = useTemplateName(course)
  const { pageRef, downloading, download } = useCertificateDownload()
  return (
    <BrandModal
      open={open}
      title={course.name}
      subtitle={`Certificate · ${designOf(cert)} design · ${templateName}`}
      icon={<Award size={20} />}
      footer={null}
      onCancel={onClose}
      destroyOnHidden
    >
      <div className="cert-desk">
        <CertificatePaper cert={cert} label={`Sample certificate for ${course.name}`} pageRef={pageRef} />
      </div>
      <div className="cp-cert-foot mt-3 pt-3 border-top">
        <span className="cp-cert-note">
          <Award size={15} aria-hidden="true" />
          <span>
            Learners who complete the course get this certificate{course.certValidMonths ? `, valid ${course.certValidMonths} months` : ''}. Shown with a sample learner and score.
          </span>
        </span>
        <span className="d-flex gap-2">
          <Button onClick={onClose}>Close</Button>
          <Button type="primary" icon={<Download size={14} />} loading={downloading} onClick={() => void download(`certificate-sample-${course.code}.pdf`)}>
            Download PDF
          </Button>
        </span>
      </div>
    </BrandModal>
  )
}
