import { useState } from 'react'
import { Check, MapPin, Building2, Search, X } from 'lucide-react'
import { Select } from '../../../components/ui/Select'
import { FieldLabel } from '../../../components/ui/FieldLabel'
import { listBatches, listCourses } from '../../../api/learning'
import { searchAudiencePeople } from '../../../api/announcements'
import type { AudienceOptions, AudiencePerson, Course } from '../../../api/types'
import { useDebounced } from '../../../hooks/useUrlFilters'
import { useQuery } from '../../../hooks/useQuery'
import { AUDIENCE_KINDS, audienceMissing, type AudienceDraft } from './audience'
import './announcements.css'

const courseList = (r: Course[] | { items: Course[] } | undefined): Course[] => (Array.isArray(r) ? r : r?.items ?? [])
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('')

interface Props {
  value: AudienceDraft
  onChange: (next: AudienceDraft) => void
  options?: AudienceOptions
}

/**
 * "Who is this for?": four cards (everyone, by role, a course, specific people) and, under the chosen one, what it needs.
 * Everyone and By role can be narrowed to some departments and locations.
 */
export function AudiencePicker({ value, onChange, options }: Props) {
  const set = (patch: Partial<AudienceDraft>) => onChange({ ...value, ...patch })
  const missing = audienceMissing(value)
  return (
    <div className="ann-audience">
      <div className="ann-kinds" role="radiogroup" aria-label="Who is this for">
        {AUDIENCE_KINDS.map(({ type, title, note, icon: Icon }) => {
          const on = value.type === type
          return (
            <button
              key={type}
              type="button"
              role="radio"
              aria-checked={on}
              className={`ann-kind${on ? ' is-on' : ''}`}
              onClick={() => !on && set({ type })}
            >
              <span className="ann-kind-icon" aria-hidden="true"><Icon size={18} /></span>
              <span className="ann-kind-text">
                <b>{title}</b>
                <small>{type === 'all' && options ? `${options.everyone} active people` : note}</small>
              </span>
              {on && <Check size={15} strokeWidth={3} className="ann-kind-tick" aria-hidden="true" />}
            </button>
          )
        })}
      </div>

      {value.type === 'roles' && <RolePicker value={value} options={options} onChange={(roles) => set({ roles })} />}
      {value.type === 'course' && <CoursePicker value={value} onChange={set} />}
      {value.type === 'people' && <PeoplePicker value={value.people} onChange={(people) => set({ people })} />}
      {(value.type === 'all' || value.type === 'roles') && <Narrowing value={value} options={options} onChange={set} />}

      {missing && <p className="ann-hint" role="status">{missing}</p>}
    </div>
  )
}

function RolePicker({ value, options, onChange }: { value: AudienceDraft; options?: AudienceOptions; onChange: (roles: string[]) => void }) {
  const roles = options?.roles ?? []
  const toggle = (code: string) => onChange(value.roles.includes(code) ? value.roles.filter((r) => r !== code) : [...value.roles, code])
  return (
    <div>
      <div className="ann-field-label"><FieldLabel label="Roles" required hint="Everyone with one of the chosen roles gets it." /></div>
      <div className="ann-chips" role="group" aria-label="Roles">
        {roles.length === 0 && <span className="ann-muted">Loading roles…</span>}
        {roles.map((r) => {
          const on = value.roles.includes(r.code)
          return (
            <button key={r.code} type="button" className={`ann-chip${on ? ' is-on' : ''}`} aria-pressed={on} onClick={() => toggle(r.code)}>
              {on && <Check size={13} strokeWidth={3} aria-hidden="true" />}
              <span>{r.name}</span>
              <i>{r.count}</i>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function Narrowing({ value, options, onChange }: { value: AudienceDraft; options?: AudienceOptions; onChange: (patch: Partial<AudienceDraft>) => void }) {
  const choices = (list: { name: string; count: number }[] | undefined) => (list ?? []).map((o) => ({ value: o.name, label: `${o.name} (${o.count})`, text: o.name }))
  const departments = choices(options?.departments)
  const locations = choices(options?.locations)
  if (!departments.length && !locations.length) return null
  return (
    <div className="ann-narrow">
      <div className="ann-narrow-head">Narrow it down <span>(Optional)</span></div>
      <div className="row g-3">
        {departments.length > 0 && (
          <div className="col-md-6">
            <div className="ann-field-label"><Building2 size={13} aria-hidden="true" /> Department</div>
            <Select<string[]> mode="multiple" aria-label="Departments" placeholder="All departments" style={{ width: '100%' }}
              value={value.departments} options={departments} onChange={(departmentsPicked) => onChange({ departments: departmentsPicked })} />
          </div>
        )}
        {locations.length > 0 && (
          <div className="col-md-6">
            <div className="ann-field-label"><MapPin size={13} aria-hidden="true" /> Location</div>
            <Select<string[]> mode="multiple" aria-label="Locations" placeholder="All locations" style={{ width: '100%' }}
              value={value.locations} options={locations} onChange={(locationsPicked) => onChange({ locations: locationsPicked })} />
          </div>
        )}
      </div>
    </div>
  )
}

function CoursePicker({ value, onChange }: { value: AudienceDraft; onChange: (patch: Partial<AudienceDraft>) => void }) {
  const courses = useQuery(listCourses, 'courses')
  const batches = useQuery(
    (signal) => listBatches({ courseId: value.courseId, status: 'scheduled', page: 1, pageSize: 30 }, signal),
    `announce-batches-${value.courseId}`,
    !!value.courseId,
  )
  return (
    <div className="row g-3">
      <div className="col-md-6">
        <div className="ann-field-label"><FieldLabel label="Course" required /></div>
        <Select aria-label="Course" showSearch optionFilterProp="label" placeholder="Choose a course" style={{ width: '100%' }}
          loading={courses.loading} value={value.courseId}
          options={courseList(courses.data).map((c) => ({ value: String(c.id), label: c.name }))}
          onChange={(courseId) => onChange({ courseId, batchId: undefined })} />
      </div>
      <div className="col-md-6">
        <div className="ann-field-label"><FieldLabel label="Batch" optional hint="Leave empty to reach every learner of the course." /></div>
        <Select aria-label="Batch" allowClear disabled={!value.courseId} loading={batches.loading}
          placeholder={value.courseId ? 'Every batch' : 'Choose a course first'} style={{ width: '100%' }} value={value.batchId}
          options={(batches.data?.items ?? []).map((b) => ({ value: b.batchId, label: `${b.name} (${b.memberCount} learners)` }))}
          onChange={(batchId) => onChange({ batchId: batchId ?? undefined })} />
      </div>
    </div>
  )
}

function PeoplePicker({ value, onChange }: { value: AudiencePerson[]; onChange: (people: AudiencePerson[]) => void }) {
  const [text, setText] = useState('')
  const q = useDebounced(text.trim(), 250)
  const found = useQuery((signal) => searchAudiencePeople(q, signal), `announce-people-${q}`)
  const chosen = new Set(value.map((p) => p.id))
  const results = (found.data ?? []).filter((p) => !chosen.has(p.id))
  const add = (id: number) => {
    const person = (found.data ?? []).find((p) => p.id === id)
    if (person) onChange([...value, person])
    setText('')
  }
  return (
    <div>
      <div className="ann-field-label"><FieldLabel label="People" required hint="Search by name, e-mail or employee code." /></div>
      <Select<number | null>
        aria-label="Add a person"
        placeholder="Search a name or e-mail to add"
        suffixIcon={<Search size={14} />}
        style={{ width: '100%' }}
        value={null} // always empty: a pick goes to the list below, the box is ready for the next
        loading={found.loading}
        search={{ value: text, onChange: setText, placeholder: 'Type a name or e-mail' }}
        options={results.map((p) => ({
          value: p.id, text: `${p.name} ${p.email ?? ''}`,
          label: <span className="ann-person-option"><b>{p.name}</b><small>{[p.roleName, p.department, p.email].filter(Boolean).join(' · ')}</small></span>,
        }))}
        notFoundContent={<div className="app-select-empty">{found.loading ? 'Searching…' : 'Nobody found'}</div>}
        onChange={(id) => id != null && add(id)}
      />
      {value.length > 0 && (
        <ul className="ann-people" aria-label="Chosen people">
          {value.map((p) => (
            <li key={p.id}>
              <span className="ann-avatar" aria-hidden="true">{initials(p.name)}</span>
              <span className="ann-person-name">{p.name}{p.department && <small>{p.department}</small>}</span>
              <button type="button" aria-label={`Remove ${p.name}`} onClick={() => onChange(value.filter((x) => x.id !== p.id))}><X size={14} /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
