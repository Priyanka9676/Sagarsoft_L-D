import { Link } from 'react-router-dom'
import { FileCheck2 } from 'lucide-react'
import { myPendingPolicies } from '../../api/hrPolicies'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { useQuery } from '../../hooks/useQuery'

/** The home page's list of policies still to be acknowledged; absent when there are none. */
export function PendingPolicies() {
  const { has } = useAuth()
  const { data } = useQuery((signal) => myPendingPolicies(signal), 'dashboard-pending-policies', has(P.policyAck))
  if (!data?.length) return null
  return (
    <div className="rp-card mb-3">
      <div className="pending-head">
        <h6><span className="pending-icon"><FileCheck2 size={16} /></span> Pending Policy Acknowledgements</h6>
      </div>
      <ul className="list-unstyled mb-0">
        {data.map((p) => (
          <li className="pending-row" key={p.versionId}>
            <div className="flex-grow-1 min-w-0">
              <div className="pending-name">{p.policyName}</div>
              <div className="pending-sub">v{p.versionNumber}</div>
            </div>
            <div className="d-flex align-items-center gap-3">
              {/* as in the source LMS, every pending policy carries this label */}
              <span className="badge-mandatory">Mandatory</span>
              <Link to={`/hr-policies/view/${p.versionId}`} className="btn btn-sm btn-brand">Review &amp; Acknowledge</Link>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
