import type { ReactNode } from 'react'
import { Building2, CalendarDays, IdCard, LogIn, Mail, MapPin, Phone, UserRound, Users } from 'lucide-react'
import type { EmployeeProfile } from '../../../../api/types'
import { ListCard } from '../../../../components/ui/ListCard'
import { fmtDate } from '../../reportUi'
import { initials } from '../mappers'

/** One fact of the line under the name: an icon, an optional label and the value. A fact nobody filled in is left out. */
function Fact({ icon, label, value }: { icon: ReactNode; label?: string; value?: string | null }) {
  if (!value) return null
  return (
    <span className="erd-fact">
      <span className="erd-fact-icon" aria-hidden="true">{icon}</span>
      {label && <span className="erd-fact-label">{label}</span>}
      <span className="erd-fact-value" title={value}>{value}</span>
    </span>
  )
}

/** Who the record belongs to, in one compact row: avatar, name and status, the known facts under the name, and the
 *  period filter and export on the right. */
export function EmployeeProfileCard({ employee: e, actions }: { employee: EmployeeProfile; actions?: ReactNode }) {
  const role = [...new Set([e.designation, e.role].filter(Boolean))].join(' · ')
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
              <Fact icon={<IdCard size={14} />} value={e.employeeCode || 'No employee code'} />
              <Fact icon={<UserRound size={14} />} value={role} />
              <Fact icon={<Mail size={14} />} value={e.email} />
              <Fact icon={<Building2 size={14} />} label="Department" value={e.department} />
              <Fact icon={<MapPin size={14} />} label="Location" value={e.location} />
              <Fact icon={<Users size={14} />} label="Reports to" value={e.reportingTo} />
              <Fact icon={<Phone size={14} />} label="Mobile" value={e.mobileNumber} />
              <Fact icon={<CalendarDays size={14} />} label="Joined LMS" value={e.joinedAt ? fmtDate(e.joinedAt) : null} />
              <Fact icon={<LogIn size={14} />} label="Last sign-in" value={e.lastLogin ? fmtDate(e.lastLogin) : null} />
            </div>
          </div>
        </div>
        {actions && <div className="employee-record-actions">{actions}</div>}
      </div>
    </ListCard>
  )
}
