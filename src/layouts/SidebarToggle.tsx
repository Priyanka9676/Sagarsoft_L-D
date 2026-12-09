import { Menu } from 'lucide-react'
import { useSidebarCollapse } from './useSidebarCollapse'

/** Phones only: the top bar's menu button that opens the sidebar drawer. On desktop the sidebar folds with
 * the round handle on its own edge (Sidebar.tsx), so the top bar has no button. */
export function SidebarToggle() {
  const { mobile, setDrawerOpen } = useSidebarCollapse()
  if (!mobile) return null
  return (
    <button type="button" className="lms-topbar-menu" aria-label="Open Menu" onClick={() => setDrawerOpen(true)}>
      <Menu size={20} aria-hidden="true" />
    </button>
  )
}
