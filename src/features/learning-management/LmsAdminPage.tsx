import { useSearchParams } from 'react-router-dom'
import { ClipboardCheck, Layers, Settings, Users } from 'lucide-react'
import { getBatchSummary, getEnrollmentSummary } from '../../api/learning'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { Tabs } from '../../components/ui/Tabs'
import { useQuery } from '../../hooks/useQuery'
import { ApprovalsTab } from './ApprovalsTab'
import ApprovalSettingsTab from './ApprovalSettingsTab'
import { BatchesTab } from './BatchesTab'
import { ContentLook } from './content/ContentLook'
import { EnrollmentsTab } from './EnrollmentsTab'

const TAB_ICONS = { batches: <Layers size={16} />, approvals: <ClipboardCheck size={16} />, enrollments: <Users size={16} />, settings: <Settings size={16} /> }

export default function LmsAdminPage() {
  const { has } = useAuth()
  const [params, setParams] = useSearchParams()
  const tabs = [
    { key: 'batches', label: 'Batches', show: true },
    // anyone who can manage batches can see the approvals; only batch.approve gets the tick and cross (see ApprovalsTab)
    { key: 'approvals', label: 'Approvals', show: has(P.batchManage) },
    { key: 'enrollments', label: 'Enrollments', show: has(P.enrollmentManage) },
    { key: 'settings', label: 'Settings', show: has(P.settingsManage) },
  ].filter((t) => t.show)
  const active = tabs.find((t) => t.key === params.get('tab'))?.key ?? 'batches'
  // The KPI numbers (stat cards, filter pills) are read here and handed to the tab that shows them. Each tab
  // asks only for its own summary, and only for people who may call it: the batch summary on Batches and Approvals, the
  // enrollment summary on Enrollments, none on Settings. A change in any tab (create, approve, reject, grant) reloads it.
  const batchSummary = useQuery(getBatchSummary, 'batch-summary', has(P.batchManage) && (active === 'batches' || active === 'approvals'))
  const enrollmentSummary = useQuery(getEnrollmentSummary, 'enrollment-summary', has(P.enrollmentManage) && active === 'enrollments')
  const refreshSummaries = () => { batchSummary.refetch(); enrollmentSummary.refetch() }
  const openTab = (k: string) => setParams(k === 'batches' ? {} : { tab: k }, { replace: true })

  // Only the active tab is rendered, so only its own list endpoint is called; switching back reuses the in-flight/cached reference data.
  return (
    <ContentLook>
      <div className="admin-page lms-report">
        <Tabs variant="line" tabs={tabs} active={active} onChange={openTab} icons={TAB_ICONS} />
        {active === 'enrollments' ? <EnrollmentsTab summary={enrollmentSummary.loading ? undefined : enrollmentSummary.data} />
          : active === 'settings' ? <ApprovalSettingsTab />
          : active === 'approvals' ? (
            <ApprovalsTab summary={batchSummary.loading ? undefined : batchSummary.data} onChanged={refreshSummaries} onOpenSettings={has(P.settingsManage) ? () => openTab('settings') : undefined} />
          )
          : <BatchesTab summary={batchSummary.loading ? undefined : batchSummary.data} onChanged={refreshSummaries} />}
      </div>
    </ContentLook>
  )
}
