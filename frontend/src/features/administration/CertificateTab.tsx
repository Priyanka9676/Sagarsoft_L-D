import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { listCertificateTemplates } from '../../api/admin'
import type { TenantCertificateTemplate } from '../../api/types'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { useQuery } from '../../hooks/useQuery'
import { CertificateEditor } from './certificate/CertificateEditor'
import { CertificateTemplateList } from './certificate/CertificateTemplateList'
import { CompanyLogoCard } from './certificate/CompanyLogoCard'
import './certificate/kanvasEditor.css'

/*
 * Admin Panel > Certificate: the certificate templates made in this LMS and the default one, and the company logo the
 * "Company Default" ones draw. `?template=new` opens a new template, `?template=<certificateId>`
 * edits one (by the certificate id all its versions share, so the address survives a save, which makes a new version).
 */
export default function CertificateTab() {
  const [params, setParams] = useSearchParams()
  const { data, error, loading, refetch } = useQuery(listCertificateTemplates, 'certificate-templates')
  // a template just created is opened before the list has been read again
  const [justSaved, setJustSaved] = useState<TenantCertificateTemplate | null>(null)
  const selected = params.get('template')

  const go = (template: string | null) =>
    setParams(
      (p) => {
        const next = new URLSearchParams(p)
        if (template) next.set('template', template)
        else next.delete('template')
        return next
      },
      { replace: !template },
    )

  if (loading && !data) return <LoadingBlock label="Loading certificate templates..." />
  if (error && !data) return <ErrorBlock error={error} onRetry={refetch} />
  const templates = data ?? []
  const find = (certificateId: string) => templates.find((t) => t.certificateId === certificateId) ?? (justSaved?.certificateId === certificateId ? justSaved : undefined)
  const editing = selected && selected !== 'new' ? find(selected) : undefined

  if (selected === 'new' || editing) {
    const current = editing ?? null
    return (
      <CertificateEditor
        key={current ? `edit-${current.certificateId}` : 'new'}
        initial={current}
        takenNames={templates.filter((t) => t.certificateId !== current?.certificateId).map((t) => t.name)}
        onBack={() => go(null)}
        onSaved={(t) => {
          setJustSaved(t)
          refetch()
          if (!current) go(t.certificateId)
        }}
      />
    )
  }

  return (
    <div className="kce">
      <CompanyLogoCard />
      <CertificateTemplateList templates={templates} onOpen={(t) => go(t.certificateId)} onNew={() => go('new')} onChanged={refetch} />
    </div>
  )
}
