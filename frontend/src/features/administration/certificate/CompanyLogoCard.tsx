import { useRef, useState } from 'react'
import { Button, Card } from 'antd'
import { ImagePlus, Trash2 } from 'lucide-react'
import { getCertificateDefaultLogo } from '../../../api/admin'
import { removeCertificateLogo, uploadCertificateLogo } from '../../../api/platform'
import { useNotify } from '../../../hooks/useNotify'
import { useQuery } from '../../../hooks/useQuery'
import { pictureUrl } from './certificateForm'

/** The company logo drawn on every certificate template whose logo is "Company Default". */
export function CompanyLogoCard() {
  const { data, refetch } = useQuery(getCertificateDefaultLogo, 'certificate-default-logo')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const notify = useNotify()
  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true)
    try {
      await action()
      notify.success(done)
      refetch()
    } catch (e) {
      notify.error(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Card size="small" style={{ borderRadius: 12, marginBottom: 16 }}>
      <div className="d-flex align-items-center gap-3 flex-wrap">
        {data?.logo && <img src={pictureUrl(data.logo)} alt="Company logo" style={{ height: 40, maxWidth: 200, objectFit: 'contain' }} />}
        <div className="flex-grow-1">
          <strong>Company Certificate Logo</strong>
          <div className="tenant-muted">{data?.logo ? 'Drawn on every "Company Default" certificate.' : 'Not set. "Company Default" certificates draw the built-in logo.'}</div>
        </div>
        <input
          ref={input}
          type="file"
          hidden
          accept=".png,.jpg,.jpeg,.webp"
          aria-label="Company certificate logo file"
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = '' // the same file may be picked again
            if (file) void run(() => uploadCertificateLogo(file), 'Company logo saved.')
          }}
        />
        <Button icon={<ImagePlus size={15} />} loading={busy} onClick={() => input.current?.click()}>{data?.logo ? 'Replace' : 'Upload'}</Button>
        {data?.logo && <Button danger icon={<Trash2 size={15} />} disabled={busy} onClick={() => run(removeCertificateLogo, 'Company logo removed.')}>Remove</Button>}
      </div>
    </Card>
  )
}
