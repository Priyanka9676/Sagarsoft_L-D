import type { LucideIcon } from 'lucide-react'
import { Clock, GraduationCap, Send, ShieldCheck, UserCog, Users, Zap } from 'lucide-react'
import type { NotificationTrigger, RecipientGroup } from '../../../api/types'

/** The icon of each notification type lives with the notifications, so the bell and this page look alike. */
export { typeIcon } from '../../notifications/eventLook'

/** The overview's groups, in this order. */
export const TRIGGER_GROUPS: { trigger: NotificationTrigger; label: string; hint: string; icon: LucideIcon }[] = [
  { trigger: 'automatic', label: 'When it happens', hint: 'Sent the moment the event happens', icon: Zap },
  { trigger: 'scheduled', label: 'Reminders', hint: 'Sent by the scheduler on the reminder days', icon: Clock },
  { trigger: 'manual', label: 'Sent by your team', hint: 'Sent when someone posts or sends it', icon: Send },
]

export const GROUP_ICONS: Record<RecipientGroup, LucideIcon> = {
  learner: GraduationCap,
  reporting_manager: UserCog,
  admin: ShieldCheck,
  hr: Users,
}

/** What a reminder counts down to, for the timeline's end label. */
export const reminderTarget = (eventType: string) =>
  eventType === 'class_upcoming' ? 'Batch starts' : eventType === 'assessment_deadline' ? 'Due date' : 'The date'

export const dayLabel = (d: number) => (d === 0 ? 'On the day' : d === 1 ? '1 day before' : `${d} days before`)
export const REMINDER_CHOICES = [0, 1, 2, 3, 5, 7, 10, 14, 21, 30, 45, 60, 90]

/** `course_name` -> "Course name": what an admin reads on a placeholder chip. */
export const placeholderLabel = (key: string) => key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())
