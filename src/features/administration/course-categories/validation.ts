import type { FormRule } from 'antd'
import { rules } from '../../../utils/formRules'
import type { CategoryFormValues } from './types'

/** The API's limits (backend app/lms/schemas/platform.py: CategoryName / CategoryCode / CategoryText). Keep them equal. */
export const CATEGORY_LIMITS = { name: 200, code: 10, description: 500 } as const

/** The rules of each form field. The inputs also take CATEGORY_LIMITS as maxLength, so the limits rarely show. */
export const categoryRules: Partial<Record<keyof CategoryFormValues, FormRule[]>> = {
  name: [rules.required('Name'), rules.maxLength('Name', CATEGORY_LIMITS.name)],
  type: [rules.choose('a type')],
  code: [rules.maxLength('Code', CATEGORY_LIMITS.code)],
  description: [rules.maxLength('Description', CATEGORY_LIMITS.description)],
}
