import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Dropdown, Tooltip } from 'antd'
import { ChevronDown, Globe, Lock, LogOut } from 'lucide-react'
import { ROLE_NAMES } from '../auth/accountRank'
import { useAuth } from '../auth/AuthContext'
import { ChangePasswordModal } from './ChangePasswordModal'
import { TimeZoneModal } from './TimeZoneModal'

const MAX_NAME_LENGTH = 25

export function ProfileMenu() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [pwOpen, setPwOpen] = useState(false)
  const [tzOpen, setTzOpen] = useState(false)
  if (!user) return null
  const initials = user.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()
  const isLongName = user.name.length > MAX_NAME_LENGTH
  const displayName = isLongName ? `${user.name.slice(0, MAX_NAME_LENGTH)}...` : user.name
  const signOut = async () => { await logout(); navigate('/login', { replace: true }) }

  return (
    <>
      <Dropdown
        trigger={['click']}
        placement="bottomRight"
        menu={{
          items: [
            { key: 'pw', icon: <Lock size={14} />, label: 'Change Password', onClick: () => setPwOpen(true) },
            { key: 'tz', icon: <Globe size={14} />, label: 'Time Zone', onClick: () => setTzOpen(true) },
            { type: 'divider' },
            { key: 'out', icon: <LogOut size={14} />, label: 'Logout', danger: true, onClick: signOut },
          ],
        }}
      >
        <button type="button" aria-label="Account Menu" className="lms-user-pill">
          <span className="lms-user-avatar" aria-hidden="true">{initials}</span>
          <span className="text-start d-none d-md-block">
            <Tooltip title={isLongName ? user.name : undefined}>
              <span className="lms-user-name d-block">{displayName}</span>
            </Tooltip>
            <span className="lms-user-role d-block">{ROLE_NAMES[user.role] ?? user.role}</span>
          </span>
          <ChevronDown size={14} className="lms-user-caret" aria-hidden="true" />
        </button>
      </Dropdown>
      {/* The session is already over after a password change, so a failed logout call still ends at the login page. */}
      {tzOpen && <TimeZoneModal onClose={() => setTzOpen(false)} />}
      {pwOpen && <ChangePasswordModal onClose={() => setPwOpen(false)} onSignOut={() => { signOut().catch(() => navigate('/login', { replace: true })) }} />}
    </>
  )
}
