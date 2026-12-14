import { buildPath, del, get, post, type Query } from './client'
import type { Announcement, AnnouncementInput, Paged } from './types'

/** Course announcements (announcement.manage). {param} placeholders are filled by buildPath. */
export const announcementPaths = {
  ANNOUNCEMENTS: '/lms/announcements',
  ANNOUNCEMENT: '/lms/announcements/{id}',
} as const
const P = announcementPaths

export const listAnnouncements = (query: Query, signal?: AbortSignal) => get<Paged<Announcement>>(P.ANNOUNCEMENTS, { query, signal })
export const postAnnouncement = (body: AnnouncementInput) => post<Announcement>(P.ANNOUNCEMENTS, { body })
export const withdrawAnnouncement = (id: number) => del(buildPath(P.ANNOUNCEMENT, { id }))
