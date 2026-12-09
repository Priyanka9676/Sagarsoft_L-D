import { Link } from 'react-router-dom'
import { Building2, CircleCheck, Eye, FileCheck2, History, Hourglass, ListChecks, ShieldAlert } from 'lucide-react'
import { policyDashboard } from '../../api/hrPolicies'
import { ErrorBlock } from '../../components/ui/State'
import { useQuery } from '../../hooks/useQuery'
import { ContentLook } from '../learning-management/content/ContentLook'
import { ReportPage, StatTiles } from '../reports/reportUi'
import { REPORT_BASE } from './reportRoutes'

const CARDS = [
  { to: 'employee-status', title: 'Policy-wise Employee Status', sub: 'Viewed / Acknowledged / Pending per Policy', icon: <ListChecks size={20} />, tone: 'is-green' },
  { to: 'viewed', title: 'Viewed Employees', sub: 'Who has opened a policy, and when', icon: <Eye size={20} />, tone: 'is-blue' },
  { to: 'pending', title: 'Pending Employees', sub: 'Who still needs to acknowledge', icon: <Hourglass size={20} />, tone: 'is-amber' },
  { to: 'departments', title: 'Department-wise Compliance', sub: 'Compliance rate broken down by department', icon: <Building2 size={20} />, tone: 'is-slate' },
  { to: 'version-history', title: 'Policy Version History', sub: 'Upload, approval and publish timeline', icon: <History size={20} />, tone: 'is-green' },
]

/** The General Policy Dashboard, as the previous LMS's: the four figures, then the reports as Quick Access cards. */
export default function PolicyDashboardPage() {
  const { data, error, refetch } = useQuery((signal) => policyDashboard(signal), 'policy-dashboard')

  return (
    <ContentLook>
      <ReportPage>
        {error && !data ? <ErrorBlock error={error} onRetry={refetch} /> : (
          <StatTiles
            cols="row-cols-1 row-cols-sm-2 row-cols-xl-4"
            tiles={[
              { label: 'Published Policies', value: data?.totalPublished, hint: 'Current published policies', icon: <FileCheck2 size={20} />, tone: 'purple' },
              { label: 'Mandatory Policies', value: data?.mandatoryPublished, hint: 'Require acknowledgement', icon: <ShieldAlert size={20} />, tone: 'red' },
              { label: 'Pending Review', value: data?.pendingReview, hint: 'Awaiting policy review', icon: <Hourglass size={20} />, tone: 'amber' },
              { label: 'Total Acknowledgements', value: data?.totalAcknowledgements, hint: 'Across published policies', icon: <CircleCheck size={20} />, tone: 'green' },
            ]}
          />
        )}
      </ReportPage>
      <div className="lms-dashboard">
        <div className="section-title-mini">Quick Access</div>
        {/* five in a row from 1200px, as the previous LMS's cards */}
        <div className="row row-cols-1 row-cols-sm-2 row-cols-lg-3 row-cols-xl-5 g-3">
          {CARDS.map((c) => (
            <div className="col" key={c.to}>
              <Link to={`${REPORT_BASE}/${c.to}`} className="qa-link">
                <div className={`rp-card qa-card is-stacked ${c.tone}`}>
                  <div className="qa-icon" aria-hidden="true">{c.icon}</div>
                  <div className="qa-title">{c.title}</div>
                  <div className="qa-sub">{c.sub}</div>
                </div>
              </Link>
            </div>
          ))}
        </div>
      </div>
    </ContentLook>
  )
}
