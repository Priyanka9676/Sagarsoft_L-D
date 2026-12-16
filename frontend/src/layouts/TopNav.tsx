import type { ReactNode } from 'react'
import { ProductName } from '../components/ui/ProductName'
import { isCompanyName } from '../brand/brandIdentity'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Dropdown } from 'antd'
import { ChevronDown } from 'lucide-react'
import { useAuth } from '../auth/AuthContext'
import { useBrandIdentity } from '../brand/BrandContext'
import { firstAllowedPath, matchItem, visibleGroups } from './navConfig'

/** The employee's menu: one bar across the top in the brand's primary colour, in place of the sidebar.
 * Dashboard and Self-Service are plain links; any other group a role privilege opens up is a drop-down, so the
 * bar stays on one line. `children` are the buttons at its right end. Styles: src/styles/shell/topnav.css. */
export function TopNav({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { has } = useAuth()
  const identity = useBrandIdentity()
  const groups = visibleGroups(has)
  const selected = matchItem(pathname)?.path
  const isPlain = (label?: string) => !label || label === 'Self-Service'
  const links = groups.filter((g) => isPlain(g.label)).flatMap((g) => g.items)
  const menus = groups.filter((g) => !isPlain(g.label))

  return (
    <header className="lms-topnav">
      <div className="lms-topnav-inner">
        <Link to={firstAllowedPath(has) ?? '/'} aria-label="Go to Dashboard" className="lms-topnav-brand">
          {identity?.logoUrl ? (
            <img className="lms-topnav-logo" src={identity.logoUrl} alt={identity.name ?? 'Logo'} />
          ) : isCompanyName(identity?.name) ? (
            <>
              <img className="lms-topnav-lockup" src="/sagarsoft-logo-white.png" alt="Sagarsoft" />
              <ProductName />
            </>
          ) : (
            <>
              <img className="lms-topnav-mark" src="/sagarsoft-mark.png" alt="" />
              <span className="lms-topnav-name font-display">
                {identity?.name}
              </span>
            </>
          )}
        </Link>

        <nav aria-label="Main" className="lms-topnav-links">
          {links.map(({ path, label, icon: Icon }) => (
            <Link
              key={path}
              to={path}
              className={`lms-topnav-link${selected === path ? ' active' : ''}`}
              aria-current={selected === path ? 'page' : undefined}
            >
              <Icon size={16} aria-hidden="true" />
              <span>{label}</span>
            </Link>
          ))}
          {menus.map((g) => (
            <Dropdown
              key={g.label}
              trigger={['click']}
              menu={{
                selectedKeys: selected ? [selected] : [],
                items: g.items.map(({ path, label, icon: Icon }) => ({
                  key: path,
                  label,
                  icon: <Icon size={14} />,
                  onClick: () => navigate(path),
                })),
              }}
            >
              <button type="button" className={`lms-topnav-link${g.items.some((i) => i.path === selected) ? ' active' : ''}`}>
                <span>{g.label}</span>
                <ChevronDown size={14} aria-hidden="true" />
              </button>
            </Dropdown>
          ))}
        </nav>

        <div className="lms-topnav-actions">{children}</div>
      </div>
    </header>
  )
}
