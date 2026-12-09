import type { FeedbackInput } from '../../api/types'

/**
 * The Training Feedback form definition, transcribed from the source LMS (lms_feedback.py), which took it
 * verbatim from the approved paper "TRAINING FEEDBACK" form. The API sends and receives only q1..q10 and the
 * overall rating code; the wording and the scale labels are display text.
 */

/** Rating scale, left to right as on the paper form: 5 = Strongly agree ... 1 = Strongly disagree. */
export const FEEDBACK_SCALE: { value: number; label: string }[] = [
  { value: 5, label: 'Strongly Agree' },
  { value: 4, label: 'Agree' },
  { value: 3, label: 'Neutral' },
  { value: 2, label: 'Disagree' },
  { value: 1, label: 'Strongly Disagree' },
]

export const FEEDBACK_STATEMENTS: { key: string; text: string }[] = [
  { key: 'q1', text: 'The training met my expectations' },
  { key: 'q2', text: 'I will be able to apply the knowledge learned' },
  { key: 'q3', text: 'The training objectives for each topic were identified and followed' },
  { key: 'q4', text: 'The content was organized and easy to follow' },
  { key: 'q5', text: 'The materials distributed were pertinent and useful' },
  { key: 'q6', text: 'The trainer was knowledgeable' },
  { key: 'q7', text: 'The quality of instruction was good' },
  { key: 'q8', text: 'The trainer met the training objectives' },
  { key: 'q9', text: 'Class participation and interaction were encouraged' },
  { key: 'q10', text: 'Adequate time was provided for questions and discussion' },
]

export const OVERALL_RATINGS: { value: FeedbackInput['overallRating']; label: string }[] = [
  { value: 'excellent', label: 'Excellent' },
  { value: 'good', label: 'Good' },
  { value: 'average', label: 'Average' },
  { value: 'poor', label: 'Poor' },
  { value: 'very_poor', label: 'Very Poor' },
]
