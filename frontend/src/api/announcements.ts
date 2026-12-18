import { buildPath, del, get, post, type Query } from './client'
import type { Announcement, AnnouncementInput, AudienceInput, AudienceOptions, AudiencePerson, AudiencePreview, Paged } from './types'

/** Announcements (announcement.manage). {param} placeholders are filled by buildPath. */
export const announcementPaths = {
  ANNOUNCEMENTS: '/lms/announcements',
  ANNOUNCEMENT: '/lms/announcements/{id}',
  ANNOUNCEMENT_AUDIENCE_OPTIONS: '/lms/announcements/audience-options',
  ANNOUNCEMENT_AUDIENCE_PREVIEW: '/lms/announcements/audience-preview',
  ANNOUNCEMENT_PEOPLE: '/lms/announcements/people',
} as const
const P = announcementPaths

export const listAnnouncements = (query: Query, signal?: AbortSignal) => get<Paged<Announcement>>(P.ANNOUNCEMENTS, { query, signal })
export const postAnnouncement = (body: AnnouncementInput) => post<Announcement>(P.ANNOUNCEMENTS, { body })
export const withdrawAnnouncement = (id: number) => del(buildPath(P.ANNOUNCEMENT, { id }))

/** The roles, departments and locations to pick from, each with how many active people it holds. */
export const getAudienceOptions = (signal?: AbortSignal) => get<AudienceOptions>(P.ANNOUNCEMENT_AUDIENCE_OPTIONS, { signal })
/** How many people the audience holds right now, the first few of them, and how they would be told. */
export const previewAudience = (body: AudienceInput, signal?: AbortSignal) =>
  post<AudiencePreview>(P.ANNOUNCEMENT_AUDIENCE_PREVIEW, { body, signal })
/** Active people whose name, e-mail or employee code contains `q` (at most 20). */
export const searchAudiencePeople = (q: string, signal?: AbortSignal) => get<AudiencePerson[]>(P.ANNOUNCEMENT_PEOPLE, { query: { q }, signal })
