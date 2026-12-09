/** Password rules, the same as the platform app's. */
export const PASSWORD_MIN = 8
export const PASSWORD_MAX = 64

/** At least one lowercase, one uppercase, one digit and one special character, no whitespace, PASSWORD_MIN-PASSWORD_MAX long. */
export const PASSWORD_REGEX = /^(?=.*\p{Ll})(?=.*\p{Lu})(?=.*\p{Nd})(?=.*[^\p{L}\p{N}\s])\S{8,64}$/u
export const PASSWORD_HINT = '8-64 characters with an uppercase letter, a lowercase letter, a number and a special character. No spaces.'

export function stripSpaces(value: string): string {
  return value.replace(/\s/g, '')
}

export function validatePassword(value: string): string | null {
  if (!value) return 'Password is required.'
  if (/\s/.test(value)) return 'Password cannot contain spaces.'
  if (value.length < PASSWORD_MIN) return `Password must be at least ${PASSWORD_MIN} characters.`
  if (value.length > PASSWORD_MAX) return `Password must be ${PASSWORD_MAX} characters or fewer.`
  if (!/\p{Ll}/u.test(value)) return 'Password must include a lowercase letter.'
  if (!/\p{Lu}/u.test(value)) return 'Password must include an uppercase letter.'
  if (!/\p{Nd}/u.test(value)) return 'Password must include a number.'
  if (!PASSWORD_REGEX.test(value)) return 'Password must include a special character (e.g. ! @ # $).'
  return null
}

/** A user's employee code and name, the same rules as the API and the Excel import. */
export const CODE_MAX = 60
export const CODE_REGEX = /^[A-Za-z0-9-]+$/
export const CODE_HINT = `Only letters, digits and hyphens are allowed (up to ${CODE_MAX} characters).`

export const NAME_MAX = 150
export const NAME_REGEX = /^\p{L}+( \p{L}+)*$/u
export const NAME_HINT = 'Letters only, with a single space between words.'

export function validateCode(value: string | null | undefined): string | null {
  const v = (value ?? '').trim()
  if (!v) return null // the "either a code or an email" rule is separate
  return v.length <= CODE_MAX && CODE_REGEX.test(v) ? null : CODE_HINT
}

export function validateName(value: string | null | undefined): string | null {
  const v = (value ?? '').trim()
  if (!v) return 'Required'
  if (v.length > NAME_MAX) return `Must be ${NAME_MAX} characters or fewer.`
  if (!NAME_REGEX.test(v)) return NAME_HINT
  return null
}

/** Location, department and designation of a user, the same rule as the API and the Excel import: letters, numbers and
 *  hyphens, one space between words (leading and trailing spaces are trimmed by the API). */
export const PLACE_MAX = 120
export const PLACE_REGEX = /^[\p{L}\p{N}-]+( [\p{L}\p{N}-]+)*$/u
export const PLACE_HINT = 'Letters, numbers and hyphens only, with a single space between words.'

export function validatePlace(value: string | null | undefined): string | null {
  const v = (value ?? '').trim()
  if (!v) return null // optional
  if (v.length > PLACE_MAX) return `Must be ${PLACE_MAX} characters or fewer.`
  if (!PLACE_REGEX.test(v)) return PLACE_HINT
  return null
}
