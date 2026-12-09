import type { CourseCategory } from '../../../api/platform'
import { CATEGORY_TYPES } from '../../../api/platform'

/** What the category form holds (the API's CategoryInput is built from it in mappers.ts). */
export interface CategoryFormValues {
  name: string
  type: CourseCategory['type']
  code?: string
  description?: string
  active: boolean
}

/** The type filter above the table. */
export const CATEGORY_FILTERS = ['All', ...CATEGORY_TYPES] as const
export type CategoryFilter = (typeof CATEGORY_FILTERS)[number]

/** The category being edited, 'new' for a new one, null when the form is closed. */
export type CategoryEditing = CourseCategory | 'new' | null
