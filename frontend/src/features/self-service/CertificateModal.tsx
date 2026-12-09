import { useEffect, useState } from 'react'
import { Button } from 'antd'
import { Award, Download } from 'lucide-react'
import { certificateDetail } from '../../api/self'
import type { CertificateDetail } from '../../api/types'
import { BrandModal } from '../../components/ui/BrandModal'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { CertificatePaper } from './CertificatePaper'
import { useCertificateDownload } from './useCertificateDownload'

interface Loaded { id: number; detail?: CertificateDetail; error?: unknown }

/** An issued certificate in the platform's certificate popup: drawn from its details, and downloaded as that same drawing. */
export function CertificateModal({ certificateId, title = 'Certificate', onClose }: { certificateId: number | null; title?: string; onClose: () => void }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const { pageRef, downloading, download } = useCertificateDownload()

  useEffect(() => {
    if (certificateId == null) return
    let live = true
    certificateDetail(certificateId).then(
      (detail) => { if (live) setLoaded({ id: certificateId, detail }) },
      (error) => { if (live) setLoaded({ id: certificateId, error }) },
    )
    return () => {
      live = false
      setLoaded(null) // reopening the certificate loads it again
    }
  }, [certificateId])

  const current = loaded && loaded.id === certificateId ? loaded : null
  const detail = current?.detail

  return (
    <BrandModal open={certificateId != null} title={title} subtitle="Certificate preview" icon={<Award size={20} />} footer={null} onCancel={onClose} destroyOnHidden>
      {/* Same popup size as the platform's preview; the certificate sits in the middle, the buttons at the bottom. */}
      <div className="d-flex flex-column" style={{ minHeight: 'min(678px, calc(100vh - 240px))' }}>
        <div className="my-auto">
          {current?.error ? <ErrorBlock error={current.error} /> : !detail ? <LoadingBlock /> : (
            <div className="cert-desk"><CertificatePaper cert={detail} pageRef={pageRef} /></div>
          )}
        </div>
        <div className="d-flex justify-content-end gap-3 pt-3 mt-3 border-top">
          <Button onClick={onClose}>Close</Button>
          {detail && (
            <Button type="primary" icon={<Download size={14} />} loading={downloading} onClick={() => void download(`certificate-${detail.number}.pdf`)}>
              Download PDF
            </Button>
          )}
        </div>
      </div>
    </BrandModal>
  )
}
