import { BookOpen, UserCog, UserSearch, Users } from 'lucide-react'
import type { ComponentType } from 'react'
import type { AnnouncementAudienceType, AudienceInput, AudiencePerson } from '../../../api/types'

/** What the compose popup knows about who the announcement is for, while it is being chosen. */
export interface AudienceDraft {
  type: AnnouncementAudienceType
  roles: string[]
  departments: string[]
  locations: string[]
  courseId?: string
  batchId?: string
  people: AudiencePerson[]
}

export const emptyAudience = (courseId?: string): AudienceDraft => ({
  type: courseId ? 'course' : 'all', roles: [], departments: [], locations: [], courseId: courseId || undefined, batchId: undefined, people: [],
})

export interface AudienceKind {
  type: AnnouncementAudienceType
  title: string
  note: string
  icon: ComponentType<{ size?: number }>
}

export const AUDIENCE_KINDS: AudienceKind[] = [
  { type: 'all', title: 'Everyone', note: 'All active employees', icon: Users },
  { type: 'roles', title: 'By role', note: 'Managers, HR, employees…', icon: UserCog },
  { type: 'course', title: 'A course', note: 'Its learners or one batch', icon: BookOpen },
  { type: 'people', title: 'Specific people', note: 'Pick the names yourself', icon: UserSearch },
]

export const audienceKind = (type: AnnouncementAudienceType) => AUDIENCE_KINDS.find((k) => k.type === type) ?? AUDIENCE_KINDS[0]

/** The request for the audience, or null while it is not complete (no course, no role, nobody picked). */
export function audienceInput(d: AudienceDraft): AudienceInput | null {
  switch (d.type) {
    case 'all':
      return { audienceType: 'all', departments: d.departments, locations: d.locations }
    case 'roles':
      return d.roles.length ? { audienceType: 'roles', roles: d.roles, departments: d.departments, locations: d.locations } : null
    case 'course':
      return d.courseId ? { audienceType: 'course', courseId: Number(d.courseId), batchId: d.batchId || null } : null
    case 'people':
      return d.people.length ? { audienceType: 'people', userIds: d.people.map((p) => p.id) } : null
  }
}

/** What is still to choose, as a short hint under the picker; empty when the audience is complete. */
export function audienceMissing(d: AudienceDraft): string {
  if (d.type === 'roles' && !d.roles.length) return 'Choose at least one role'
  if (d.type === 'course' && !d.courseId) return 'Choose a course'
  if (d.type === 'people' && !d.people.length) return 'Add at least one person'
  return ''
}

export const peopleText = (n: number) => (n === 1 ? '1 person' : `${n} people`)
