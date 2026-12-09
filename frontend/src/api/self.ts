import { buildPath, downloadFile, get, post, put, sendKeepalive } from './client'
import { absoluteUrl } from '../config/env'
import type { CertificateDetail, FeedbackInput, LaunchResponse, ModuleContent, ModuleProgressResult, MyLearning, ProgressData, Quiz, QuizResult } from './types'

/** API paths used by this module (relative to VITE_API_BASE_URL). {param} placeholders are filled by buildPath. */
export const selfPaths = {
  MY_LEARNING: '/lms/my/learning',
  MY_LEARNING_EXPORT: '/lms/my/learning/export',
  CONTENT_LAUNCH: '/lms/content/{courseId}/launch',
  ENROLLMENT_PROGRESS: '/lms/enrollments/{id}/progress',
  MODULE_PROGRESS: '/lms/enrollments/{id}/modules/{moduleId}/progress',
  MODULE_CONTENT: '/lms/enrollments/{id}/modules/{moduleId}',
  ENROLLMENT_QUIZ: '/lms/enrollments/{id}/quiz',
  ENROLLMENT_QUIZ_SUBMIT: '/lms/enrollments/{id}/quiz/submit',
  CERTIFICATE_DETAIL: '/lms/certificates/{id}',
  ENROLLMENT_FEEDBACK: '/lms/enrollments/{id}/feedback',
} as const

/** `assigned` is every course assigned to the learner; the rest are the status buckets (a course is in exactly one). */
export type LearningTab = 'assigned' | 'not_started' | 'in_progress' | 'completed' | 'expired'

export const getMyLearning = (tab: LearningTab, signal?: AbortSignal) => get<MyLearning>(selfPaths.MY_LEARNING, { query: { tab }, signal })
export const exportMyLearning = () => downloadFile(selfPaths.MY_LEARNING_EXPORT, undefined, 'my-learning.xlsx')

export const launchCourse = (courseId: number, body: { enrollmentId: number; moduleId?: number }) =>
  post<LaunchResponse>(buildPath(selfPaths.CONTENT_LAUNCH, { courseId }), { body })
export const getProgress = (id: number, signal?: AbortSignal) => get<ProgressData>(buildPath(selfPaths.ENROLLMENT_PROGRESS, { id }), { signal })

export interface ModuleProgressBody { action: 'start' | 'save' | 'complete'; videoPositionSeconds?: number }
export const saveModuleProgress = (enrollmentId: number, moduleId: number, body: ModuleProgressBody) =>
  put<ModuleProgressResult>(buildPath(selfPaths.MODULE_PROGRESS, { id: enrollmentId, moduleId }), { body })
/** Video position save that survives tab close / hide (no response is read). */
export const saveModulePositionOnExit = (enrollmentId: number, moduleId: number, videoPositionSeconds: number) =>
  sendKeepalive('PUT', buildPath(selfPaths.MODULE_PROGRESS, { id: enrollmentId, moduleId }), { action: 'save', videoPositionSeconds })
export const getModuleContent = (enrollmentId: number, moduleId: number, signal?: AbortSignal) =>
  get<ModuleContent>(buildPath(selfPaths.MODULE_CONTENT, { id: enrollmentId, moduleId }), { signal })

export const getQuiz = (id: number, signal?: AbortSignal) => get<Quiz>(buildPath(selfPaths.ENROLLMENT_QUIZ, { id }), { signal })
export const submitQuiz = (id: number, answers: Record<string, number | number[]>) =>
  post<QuizResult>(buildPath(selfPaths.ENROLLMENT_QUIZ_SUBMIT, { id }), { body: { answers } })

export const certificateDetail = (id: number) => get<CertificateDetail>(buildPath(selfPaths.CERTIFICATE_DETAIL, { id }))
/**
 * A template's picture (logo, tenant logo, background, signature) as the API gives it:
 * `/certificate-templates/<certificateId>/images/<file>`, or `/certificate-templates/uploads/<file>` for an upload the
 * template isn't saved with yet. Public on the API host, as plain <img> tags can't send a token.
 */
export const isTemplatePicture = (value: string) => value.startsWith('/certificate-templates/')
/** A template's logo / background picture; a bare file name is the company default logo (stored like a course cover). */
export const certificateImageUrl = (value: string) => absoluteUrl(isTemplatePicture(value) ? value : `/courses/covers/${value}`) ?? ''
/** A template's signature; a bare file name is one uploaded before templates had folders. */
export const certificateSignatureUrl = (value: string) =>
  absoluteUrl(isTemplatePicture(value) ? value : `/certificate-templates/signatures/${value}`) ?? ''
export const submitFeedback = (enrollmentId: number, body: FeedbackInput) => post(buildPath(selfPaths.ENROLLMENT_FEEDBACK, { id: enrollmentId }), { body })
