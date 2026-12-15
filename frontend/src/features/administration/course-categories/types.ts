import type { CourseCategory, MasterKind } from '../../../api/platform'

/** What the category form holds (the API's CategoryInput is built from it in mappers.ts). */
export interface CategoryFormValues {
  name: string
  description?: string
  active: boolean
}

/** The category being edited, 'new' for a new one, null when the form is closed. */
export type CategoryEditing = CourseCategory | 'new' | null

/** One of each master list, as the screens call it. */
export const MASTER_WORDS: Record<MasterKind, string> = { grades: 'Grade', bands: 'Band' }

export interface MasterFormValues {
  name: string
  active: boolean
}
