import { adminPaths } from './admin'
import { announcementPaths } from './announcements'
import { authPaths } from './auth'
import { authoringPaths } from './authoring'
import { calendarPaths } from './calendar'
import { hrPolicyPaths } from './hrPolicies'
import { learningPaths } from './learning'
import { notificationPaths } from './notifications'
import { platformPaths } from './platform'
import { reportPaths } from './reports'
import { selfPaths } from './self'

/**
 * Every API path in one lookup, for the mock transport and tests only. Application code uses the paths
 * exported by the api module it lives in (adminPaths, authPaths, ...); do not import this from features.
 */
export const ROUTES = { ...authPaths, ...adminPaths, ...reportPaths, ...learningPaths, ...authoringPaths, ...selfPaths, ...hrPolicyPaths, ...platformPaths, ...notificationPaths, ...announcementPaths, ...calendarPaths } as const
export type RouteKey = keyof typeof ROUTES
