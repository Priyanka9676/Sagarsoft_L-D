import { Tag } from 'lucide-react'
import './courseContent.css'

/** A course's keywords, read only: a tag icon and one chip each. `max` keeps a card to one line ("+2" for the rest). */
export function KeywordTags({ keywords, max }: { keywords?: string[] | null; max?: number }) {
  const all = keywords ?? []
  if (!all.length) return null
  const shown = max ? all.slice(0, max) : all
  return (
    <div className={`kwt${max ? ' is-one-line' : ''}`} aria-label="Course keywords">
      <Tag size={12} aria-hidden="true" />
      {shown.map((k) => <span key={k} className="kwt-chip">{k}</span>)}
      {all.length > shown.length && <span className="kwt-chip is-more" title={all.slice(shown.length).join(', ')}>+{all.length - shown.length}</span>}
    </div>
  )
}
