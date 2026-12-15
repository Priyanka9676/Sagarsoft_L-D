import type { FormRule } from 'antd'
import { rules } from '../../../utils/formRules'
import { TAG_MAX, validateTags } from '../../learning-management/content/courseValidation'
import type { CategoryFormValues } from './types'

/** The API's limits (backend app/lms/schemas/platform.py: CategoryName / CategoryText). Keep them equal. */
export const CATEGORY_LIMITS = { name: 200, description: 500 } as const

/** The rules of each form field. The inputs also take CATEGORY_LIMITS as maxLength, so the limits rarely show. */
export const categoryRules: Partial<Record<keyof CategoryFormValues, FormRule[]>> = {
  name: [rules.required('Name'), rules.maxLength('Name', CATEGORY_LIMITS.name)],
  description: [rules.maxLength('Description', CATEGORY_LIMITS.description)],
}

/** A grade or band name: the same characters a course's grades and bands may use. */
export const masterNameRules: FormRule[] = [
  rules.required('Name'),
  {
    validator: (_, value?: string) => {
      const message = value?.trim() ? validateTags([value.trim()], 'name', TAG_MAX, 1) : null
      return message ? Promise.reject(new Error(message)) : Promise.resolve()
    },
  },
]
