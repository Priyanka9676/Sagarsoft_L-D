import type { ReactNode } from 'react'
import { Briefcase, Factory, FolderOpen, Globe2, UserCog } from 'lucide-react'

// Same per-category look as the platform's Courses tab: accent colour, icon and a one-line blurb.
export const GROUP_STYLE: Record<string, { color: string; bg: string; icon: ReactNode; blurb: string }> = {
  'Organization-wide': { color: 'var(--shell-primary)', bg: 'var(--shell-tint-200)', icon: <Globe2 size={18} />, blurb: 'Core learning for every employee' },
  'Function-based': { color: 'var(--tone-2563eb)', bg: 'var(--tone-e8f0fe)', icon: <Briefcase size={18} />, blurb: 'Skills for specific business functions' },
  'Role-based': { color: 'var(--tone-d97706)', bg: 'var(--tone-fef3e2)', icon: <UserCog size={18} />, blurb: 'Learning paths tied to job roles' },
  'Industry and sector': { color: 'var(--tone-059669)', bg: 'var(--tone-e3f7ef)', icon: <Factory size={18} />, blurb: 'Domain knowledge for your industry' },
}
export const FALLBACK_STYLES = Object.values(GROUP_STYLE)
export const DEFAULT_GROUP_STYLE = { color: 'var(--shell-primary)', bg: 'var(--shell-tint-200)', icon: <FolderOpen size={18} />, blurb: '' }
