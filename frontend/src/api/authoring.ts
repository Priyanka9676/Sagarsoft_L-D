import { buildPath, del, get, post, put } from './client'
import type {
  AuthoringOptions, ModuleType, ScormUpload, TenantCourse, TenantCourseInput, TenantCourseUpdate, TenantModule, TenantModuleInput,
  TenantModuleUpdate, TenantQuizInput, TenantQuizQuestion,
} from './types'

/** API paths used by this module (relative to VITE_API_BASE_URL). {param} placeholders are filled by buildPath. */
export const authoringPaths = {
  AUTHORING_OPTIONS: '/lms/authoring/options',
  AUTHORING_UPLOAD_COVER: '/lms/authoring/uploads/cover',
  AUTHORING_UPLOAD_MEDIA: '/lms/authoring/uploads/media',
  AUTHORING_UPLOAD_SCORM: '/lms/authoring/uploads/scorm',
  AUTHORING_COURSES: '/lms/authoring/courses',
  AUTHORING_COURSE: '/lms/authoring/courses/{courseId}',
  AUTHORING_MODULES: '/lms/authoring/courses/{courseId}/modules',
  AUTHORING_MODULE: '/lms/authoring/courses/{courseId}/modules/{moduleId}',
  AUTHORING_QUIZ: '/lms/authoring/courses/{courseId}/quiz-questions',
  AUTHORING_QUESTION: '/lms/authoring/courses/{courseId}/quiz-questions/{questionId}',
} as const

export const getAuthoringOptions = (signal?: AbortSignal) => get<AuthoringOptions>(authoringPaths.AUTHORING_OPTIONS, { signal })

const fileForm = (file: File) => {
  const form = new FormData()
  form.append('file', file)
  return form
}

// Uploads store the file at once and return its name; the name goes into the save body (no cleanup needed if abandoned).
export const uploadCover = (file: File) => post<{ coverImage: string }>(authoringPaths.AUTHORING_UPLOAD_COVER, { form: fileForm(file) })
export const uploadModuleMedia = (file: File, kind: ModuleType | string) =>
  post<{ media: string }>(authoringPaths.AUTHORING_UPLOAD_MEDIA, { query: { kind }, form: fileForm(file) })
export const uploadScorm = (file: File) => post<ScormUpload>(authoringPaths.AUTHORING_UPLOAD_SCORM, { form: fileForm(file) })

export const createCourse = (body: TenantCourseInput) => post<TenantCourse>(authoringPaths.AUTHORING_COURSES, { body })
export const updateCourse = (courseId: number, body: TenantCourseUpdate) =>
  put<TenantCourse>(buildPath(authoringPaths.AUTHORING_COURSE, { courseId }), { body })

export const createModule = (courseId: number, body: TenantModuleInput) =>
  post<TenantModule>(buildPath(authoringPaths.AUTHORING_MODULES, { courseId }), { body })
export const updateModule = (courseId: number, moduleId: number, body: TenantModuleUpdate) =>
  put<TenantModule>(buildPath(authoringPaths.AUTHORING_MODULE, { courseId, moduleId }), { body })

export const createQuizQuestion = (courseId: number, body: TenantQuizInput) =>
  post<TenantQuizQuestion>(buildPath(authoringPaths.AUTHORING_QUIZ, { courseId }), { body })
export const updateQuizQuestion = (courseId: number, questionId: number, body: Partial<TenantQuizInput>) =>
  put<TenantQuizQuestion>(buildPath(authoringPaths.AUTHORING_QUESTION, { courseId, questionId }), { body })
export const deleteQuizQuestion = (courseId: number, questionId: number) =>
  del(buildPath(authoringPaths.AUTHORING_QUESTION, { courseId, questionId }))
