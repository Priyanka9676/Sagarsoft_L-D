import { useRef, useState } from 'react'
import { App } from 'antd'
import { downloadCertificatePdf } from './certificatePdf'

/**
 * The PDF download of a certificate drawn by `CertificatePaper`: give it `pageRef`, then `download(filename)` saves
 * that same drawing. `downloading` is true while the PDF is being made.
 */
export function useCertificateDownload() {
  const { message } = App.useApp()
  const pageRef = useRef<HTMLDivElement>(null)
  const [downloading, setDownloading] = useState(false)

  const download = async (filename: string) => {
    const node = pageRef.current
    if (!node || downloading) return
    setDownloading(true)
    try {
      await downloadCertificatePdf(node, filename)
    } catch {
      void message.error('The certificate PDF could not be made. Please try again.')
    } finally {
      setDownloading(false)
    }
  }

  return { pageRef, downloading, download }
}
