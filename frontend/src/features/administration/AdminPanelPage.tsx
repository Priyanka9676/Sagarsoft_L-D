import type { ReactNode } from 'react'
import { Tabs } from 'antd'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import BrandingTab from './BrandingTab'
import BulkUploadTab from './BulkUploadTab'
import CertificateTab from './CertificateTab'
import EmailSettingsTab from './EmailSettingsTab'
import UsersTab from './UsersTab'

/**
 * Admin Panel: user management, bulk upload of users, the e-mail provider, the login branding and the certificate
 * templates. Other LMS
 * settings live in LMS Admin > Settings.
 */
export default function AdminPanelPage() {
  const { has } = useAuth()
  const [params, setParams] = useSearchParams()
  const tabs: { key: string; label: string; show: boolean; render: () => ReactNode }[] = [
    { key: 'users', label: 'Users', show: true, render: () => <UsersTab /> },
    { key: 'bulk', label: 'Bulk Upload', show: has(P.userManage), render: () => <BulkUploadTab /> },
    { key: 'email', label: 'Email Settings', show: has(P.settingsManage), render: () => <EmailSettingsTab /> },
    { key: 'branding', label: 'Branding', show: has(P.settingsManage), render: () => <BrandingTab /> },
    { key: 'certificate', label: 'Certificate', show: has(P.settingsManage), render: () => <CertificateTab /> },
  ].filter((t) => t.show)
  const active = tabs.find((t) => t.key === params.get('tab'))?.key ?? 'users'
  if (tabs.length === 1) return <UsersTab />

  // Only the active tab is rendered, so only its endpoint is called.
  return (
    <Tabs
      activeKey={active}
      onChange={(k) => setParams(k === 'users' ? {} : { tab: k }, { replace: true })}
      items={tabs.map((t) => ({ key: t.key, label: t.label, children: t.key === active ? t.render() : null }))}
    />
  )
}
