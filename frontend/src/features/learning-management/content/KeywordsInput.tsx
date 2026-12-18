import { useState, type KeyboardEvent } from 'react'
import { Button } from 'antd'
import { Plus, Tag, X } from 'lucide-react'
import { KEYWORD_MAX, KEYWORDS_MAX, normalizeTags } from './courseValidation'

/**
 * Keywords typed by hand, one chip each (no suggestion list): Enter, a comma or Add puts the typed word in.
 * A word left in the box is added when the box is left, so it is not lost on save.
 */
export function KeywordsInput({ value = [], onChange }: { value?: string[]; onChange?: (v: string[]) => void }) {
  const [text, setText] = useState('')
  const full = value.length >= KEYWORDS_MAX

  const add = (raw: string) => {
    const next = normalizeTags([...value, ...raw.split(',')]).slice(0, Math.max(KEYWORDS_MAX, value.length))
    if (next.length !== value.length) onChange?.(next)
    setText('')
  }
  const remove = (i: number) => onChange?.(value.filter((_, idx) => idx !== i))
  const type = (v: string) => (v.includes(',') ? add(v) : setText(v))
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); add(text) } // Enter adds the word, it does not save the course
    else if (e.key === 'Backspace' && !text && value.length) remove(value.length - 1)
  }

  return (
    <div>
      <div className="kw-box">
        <Tag size={15} className="kw-icon" aria-hidden="true" />
        {value.map((k, i) => (
          <span className="kw-chip" key={k}>
            {k}
            <button type="button" aria-label={`Remove keyword ${k}`} onClick={() => remove(i)}><X size={12} aria-hidden="true" /></button>
          </span>
        ))}
        <input
          aria-label="Keywords"
          value={text}
          disabled={full}
          maxLength={KEYWORD_MAX}
          placeholder={full ? `Limit of ${KEYWORDS_MAX} reached` : 'Type a keyword, then press Enter'}
          onChange={(e) => type(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => text.trim() && add(text)}
        />
        <Button size="small" icon={<Plus size={12} />} disabled={full || !text.trim()} onMouseDown={(e) => e.preventDefault()} onClick={() => add(text)}>Add</Button>
      </div>
      <div className="kw-foot">
        <span className="kw-dots" aria-hidden="true">
          {Array.from({ length: KEYWORDS_MAX }, (_, i) => <i key={i} className={i < value.length ? 'is-on' : ''} />)}
        </span>
        <span>{Math.min(value.length, KEYWORDS_MAX)} of {KEYWORDS_MAX} keywords</span>
        <span className="kw-how">Enter or comma adds · Backspace removes</span>
      </div>
    </div>
  )
}
