import type { ReactNode } from 'react'
import type { EmployeeProfile } from '../../../../api/types'
import { ListCard } from '../../../../components/ui/ListCard'
import { fmtDate } from '../../reportUi'
import { initials } from '../mappers'

/** One detail of the strip: a small label over its value; a missing value is a quiet dash, not "Not set" in bold. */
function Detail({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="erd-detail">
      <dt>{label}</dt>
      <dd className={value ? undefined : 'is-empty'} title={value ?? undefined}>{value || '—'}</dd>
    </div>
  )
}

/** Who the record belongs to: avatar, name and status, the key facts in one line, then the details in a compact grid.
 *  The period filter and the export sit on the right of the name. */
export function EmployeeProfileCard({ employee: e, actions }: { employee: EmployeeProfile; actions?: ReactNode }) {
  const facts = [e.employeeCode, e.designation, e.role].filter(Boolean)
  return (
    <ListCard className="audit-list employee-record-head">
      <div className="employee-record-title">
        <div className="erd-identity">
          <span className={`erd-avatar${e.isActive ? '' : ' is-former'}`} aria-hidden="true">{initials(e.name)}</span>
          <div className="min-w-0">
            <h2 className="employee-record-name">
              <span className="text-truncate">{e.name}</span>
              <span className={`tenant-status is-${e.isActive ? 'green' : 'slate'}`}><span className="dot" />{e.isActive ? 'Active' : 'Former Employee'}</span>
            </h2>
            <div className="erd-facts">
              {facts.length ? facts.map((f) => <span key={f}>{f}</span>) : <span>No employee code</span>}
              {e.email && <span className="text-truncate">{e.email}</span>}
            </div>
          </div>
        </div>
        {actions && <div className="employee-record-actions">{actions}</div>}
      </div>
      <dl className="erd-details">
        <Detail label="Department" value={e.department} />
        <Detail label="Location" value={e.location} />
        <Detail label="Reporting To" value={e.reportingTo} />
        <Detail label="Mobile" value={e.mobileNumber} />
        <Detail label="In the LMS Since" value={e.joinedAt ? fmtDate(e.joinedAt) : null} />
        <Detail label="Last Sign-In" value={e.lastLogin ? fmtDate(e.lastLogin) : null} />
      </dl>
    </ListCard>
  )
}
