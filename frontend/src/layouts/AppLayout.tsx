import { Suspense } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { Tooltip } from 'antd'
import { Building2 } from 'lucide-react'
import { useAuth } from '../auth/AuthContext'
import { P } from '../auth/privileges'
import { useWorkspaceColorMode } from '../brand/colorMode'
import { LoadingBlock } from '../components/ui/State'
import { TruncatedText } from '../components/ui/TruncatedText'
import { NotificationBell } from '../features/notifications/inbox/NotificationBell'
import { ProfileMenu } from './ProfileMenu'
import { Sidebar } from './Sidebar'
import { SidebarToggle } from './SidebarToggle'
import { ThemeMenu } from './ThemeMenu'
import { TopNav } from './TopNav'
import { titleFor } from './navConfig'
import { SidebarCollapseProvider, useSidebarCollapse } from './useSidebarCollapse'

const MAX_NAME_LENGTH = 25

export function AppLayout() {
  useWorkspaceColorMode() // the workspace is light or dark, as the person picked (the sign-in page stays light)
  return (
    <SidebarCollapseProvider>
      <Shell />
    </SidebarCollapseProvider>
  )
}

/** Shell: sidebar in the brand's primary colour, a card-coloured header + scrollable content (src/styles/shell/).
 * Employees get a top bar instead of the sidebar (TopNav); on a phone they keep the header and menu drawer. */
function Shell() {
  const { pathname } = useLocation()
  const { user, has } = useAuth()
  const { mobile } = useSidebarCollapse()
  const page = titleFor(pathname)
  // The dashboard greets the user by name, as the source LMS's "Welcome, <name>" page title.
  const fullName = user?.name ?? ''
  const nameTooLong = fullName.length > MAX_NAME_LENGTH
  const shownName = nameTooLong ? `${fullName.slice(0, MAX_NAME_LENGTH)}...` : fullName
  const isWelcome = pathname === '/' && !!fullName
  const title = isWelcome ? `Welcome, ${shownName}` : page.title
  const subtitle = page.subtitle
  const PageIcon = page.icon
  const companyName = user?.tenant.name?.trim()
  const heading = (
    <>
      {PageIcon && (
        <span className="lms-topbar-icon" aria-hidden="true">
          <PageIcon size={20} />
        </span>
      )}
      <div className="min-w-0">
        <Tooltip title={isWelcome && nameTooLong ? `Welcome, ${fullName}` : undefined}>
          <h1 className="lms-topbar-title mb-0 text-truncate">{title}</h1>
        </Tooltip>
        {subtitle && <div className="lms-topbar-sub text-truncate">{subtitle}</div>}
      </div>
    </>
  )
  const actions = (
    <>
      <ThemeMenu />
      <NotificationBell />
      <ProfileMenu />
    </>
  )
  const content = (
    <Suspense fallback={<LoadingBlock />}>
      <Outlet />
    </Suspense>
  )

  if (user?.role === 'employee' && !mobile) {
    return (
      <div className="d-flex flex-column" style={{ height: '100vh', background: 'var(--shell-page)' }}>
        <TopNav>{actions}</TopNav>
        <main className="lms-content scrollbar-thin">
          <div className="lms-topnav-page">
            {/* the employee's home page opens with its own welcome banner */}
            <div className={pathname === '/' && has(P.dashboard) ? 'visually-hidden' : 'lms-pagehead'}>{heading}</div>
            {content}
          </div>
        </main>
      </div>
    )
  }
  return (
    <div className="d-flex" style={{ height: '100vh', background: 'var(--shell-page)' }}>
      <Sidebar />
      <div className="lms-main">
        <header className="lms-topbar">
          <div className="d-flex align-items-center gap-3 min-w-0">
            <SidebarToggle />
            {heading}
          </div>
          <div className="d-flex align-items-center gap-2 gap-md-3 flex-shrink-0">
            {companyName && (
              <div className="lms-topbar-company d-none d-sm-flex">
                <Building2 size={15} aria-hidden="true" />
                <TruncatedText>{companyName}</TruncatedText>
              </div>
            )}
            {actions}
          </div>
        </header>
        <main className="lms-content scrollbar-thin">{content}</main>
      </div>
    </div>
  )
}
