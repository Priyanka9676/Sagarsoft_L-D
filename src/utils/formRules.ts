import type { FormRule } from 'antd'

/**
 * Reusable antd Form rules, so every form words its messages the same way. A feature's validation.ts combines these
 * with its own limits (which must match the API's), e.g.
 *
 *   name: [rules.required('Name'), rules.maxLength('Name', LIMITS.name)]
 */
export const rules = {
  /** a text that must be filled in (spaces alone do not count) */
  required: (label: string): FormRule => ({ required: true, whitespace: true, message: `${label} is required` }),
  /** a choice that must be made: rules.choose('a type') -> "Choose a type" */
  choose: (what: string): FormRule => ({ required: true, message: `Choose ${what}` }),
  maxLength: (label: string, max: number): FormRule => ({ max, message: `${label} must be ${max} characters or fewer` }),
  pattern: (pattern: RegExp, message: string): FormRule => ({ pattern, message }),
  email: (label = 'E-mail'): FormRule => ({ type: 'email', message: `${label} is not a valid e-mail address` }),
}
