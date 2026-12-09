import { useLayoutEffect, useRef, useState, type Ref } from 'react'
import type { CertificateDetail } from '../../api/types'
import { CertificateSheet, SHEET } from './CertificateSheet'

/**
 * The certificate as a sheet of paper: drawn on the PDF's page (A4 landscape) and scaled to the width it is given, so
 * it keeps the downloaded PDF's proportions in a popup, beside a course or as a small thumbnail. `pageRef` is the
 * unscaled page, which is what `downloadCertificatePdf` saves.
 */
export function CertificatePaper({ cert, size = 'full', label, pageRef }: { cert: CertificateDetail; size?: 'full' | 'thumb'; label?: string; pageRef?: Ref<HTMLDivElement> }) {
  const ref = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => setScale(el.clientWidth / SHEET.width)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return (
    <div className={`cert-paper light-scope is-${size}`} role="img" aria-label={label ?? `Certificate of ${cert.learnerName} for ${cert.courseName}`}>
      <div ref={ref} className="cert-paper-scaler" style={{ height: SHEET.height * scale }}>
        <div ref={pageRef} className="cert-paper-page" style={{ width: SHEET.width, height: SHEET.height, transform: `scale(${scale})` }}>
          <CertificateSheet cert={cert} />
        </div>
      </div>
    </div>
  )
}
