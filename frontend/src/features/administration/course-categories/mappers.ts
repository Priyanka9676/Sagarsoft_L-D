import type { CategoryInput, CourseCategory } from '../../../api/platform'
import type { CategoryFormValues } from './types'

/** The form's starting values: the category's, or the defaults of a new one. */
export function toFormValues(category: CourseCategory | null): Partial<CategoryFormValues> {
  if (!category) return { active: true }
  return {
    name: category.name,
    type: category.type,
    code: category.code ?? '',
    description: category.description ?? '',
    active: category.status === 'Active',
  }
}

/** What the API takes: texts trimmed, an empty optional text sent as null (which clears it). */
export function toCategoryInput(values: CategoryFormValues): CategoryInput {
  return {
    name: values.name.trim(),
    type: values.type,
    code: values.code?.trim() || null,
    description: values.description?.trim() || null,
  }
}

export function toCategoryStatus(values: CategoryFormValues): CourseCategory['status'] {
  return values.active ? 'Active' : 'Inactive'
}
