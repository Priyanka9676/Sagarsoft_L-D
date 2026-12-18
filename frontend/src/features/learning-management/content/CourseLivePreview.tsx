import { useState } from 'react'
import { Check, Eye, ImagePlus } from 'lucide-react'
import { KeywordTags } from './KeywordTags'
import { normalizeTags } from './courseValidation'
import './courseForm.css'

interface Props {
  name: string
  code: string
  category?: string
  level?: string
  deliveryMode?: string
  description: string
  outcomes: string[]
  keywords: string[]
  durationHours: string
  cover: string | null
}

/** Beside the course form: the course card as it is being filled in. Display only. */
export function CourseLivePreview({ name, code, category, level, deliveryMode, description, outcomes, keywords, durationHours, cover }: Props) {
  const [failed, setFailed] = useState<string | null>(null)
  const listed = outcomes.map((o) => o.trim()).filter(Boolean)
  const kicker = [category, level].filter(Boolean).join(' · ')
  return (
    <aside className="cf-preview" aria-hidden="true">
      <div className="cf-preview-label"><Eye size={13} /> Live preview</div>
      <div className="cf-card">
        <div className="cf-card-cover">
          {cover && cover !== failed ? <img src={cover} alt="" onError={() => setFailed(cover)} /> : <ImagePlus size={30} />}
        </div>
        <div className="cf-card-body">
          {kicker && <div className="cf-card-kicker">{kicker}</div>}
          <p className={`cf-card-name${name.trim() ? '' : ' is-empty'}`}>{name.trim() || 'Your course title'}</p>
          <div className="cf-card-meta">
            {code && <span className="code">{code}</span>}
            {deliveryMode && <span>{deliveryMode}</span>}
            {durationHours.trim() && <span>{durationHours.trim()}h</span>}
          </div>
          {description.trim() && <p className="cf-card-desc">{description.trim()}</p>}
          {listed.length > 0 && (
            <ul>
              {listed.slice(0, 3).map((o, i) => <li key={i}><Check size={12} strokeWidth={3} /><span>{o}</span></li>)}
            </ul>
          )}
          <KeywordTags keywords={normalizeTags(keywords)} />
        </div>
      </div>
      <p className="cf-preview-note">How the course will look to learners.</p>
    </aside>
  )
}
