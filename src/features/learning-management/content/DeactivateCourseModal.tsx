import { useState } from 'react'
import { Button, Input } from 'antd'
import { ArrowRight, Ban, Building2, Check, Lock, RotateCcw, ShieldCheck, X } from 'lucide-react'
import { updateCourse } from '../../../api/authoring'
import type { CourseDetail } from '../../../api/types'
import { BrandModal } from '../../../components/ui/BrandModal'
import { useNotify } from '../../../hooks/useNotify'
import { courseCoverUrl } from './courseCover'
import { isNotFound } from './useContentCourses'

export const REASON_MIN = 3
const REASON_MAX = 300
const QUICK_REASONS = ['Content is outdated', 'Course is being revised', 'No longer needed', 'Quality issue reported']
const STOPS = ['Hidden from learner course lists', 'Learners cannot start or continue it', 'Cannot be used for new batches or enrollments']
const RESTORES = ['It shows in learner course lists again', 'Learners can start and continue it', 'It can be used for new batches and enrollments']
const KEPT = ['Modules and quiz questions', 'Enrollments and progress', 'Issued certificates']

/**
 * Deactivate (an Active course: a reason is required) or Re-activate (an Inactive course) a course the tenant created,
 * laid out like the platform's course status popup: the course on a rail on the left, what changes and the reason on
 * the right. Deactivating hides the course from learners; existing enrollments are not deleted.
 */
export function DeactivateCourseModal({ course, onClose, onDone }: { course: CourseDetail | null; onClose: () => void; onDone: () => void }) {
  const notify = useNotify()
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const [coverFailed, setCoverFailed] = useState<string | null>(null)
  if (!course) return null

  const deactivating = course.status !== 'Inactive'
  const trimmed = reason.trim()
  const reasonError = deactivating && touched && trimmed.length < REASON_MIN ? `Please enter a reason (at least ${REASON_MIN} characters).` : ''
  const action = deactivating ? 'Deactivate course' : 'Re-activate course'
  const cover = courseCoverUrl(course, coverFailed)
  // A course assigned from the Sagarsoft platform can't be deactivated here (the server refuses it): like the platform's
  // "Can't deactivate this course" popup, say why instead of offering the action.
  const blocked = !course.isTenantCreation
  const rail = (
    <aside className="csm-rail">
      <div className="csm-cover-wrap">
        <img className="csm-cover" src={cover} onError={() => setCoverFailed(cover)} alt="" />
        {course.code && <span className="csm-cover-code">{course.code}</span>}
      </div>
      <div className="csm-course-name" title={course.name}>{course.name}</div>
      <div className="csm-meta"><span className="csm-cat">{course.category}</span></div>
      <div className="csm-kept">
        <div className="csm-kept-title"><ShieldCheck size={14} aria-hidden="true" /> Always Kept</div>
        {KEPT.map((k) => <div key={k} className="csm-kept-row"><Check size={12} aria-hidden="true" /> {k}</div>)}
      </div>
    </aside>
  )
  if (blocked) {
    return (
      <BrandModal
        open
        destroyOnHidden
        title="Can't Deactivate This Course"
        subtitle="It is assigned to your organisation from the Sagarsoft platform."
        icon={<Lock size={20} />}
        onCancel={onClose}
        footer={
          <div className="d-flex align-items-center justify-content-end gap-3">
            <Button size="large" type="primary" onClick={onClose}>Got It</Button>
          </div>
        }
      >
        <div className="csm is-blocked" style={{ minHeight: 'min(560px, calc(100vh - 240px))' }}>
          {rail}
          <div className="csm-main">
            <div className="csm-loaded">
              <div className="csm-blocked">
                <span className="csm-blocked-icon"><Lock size={18} aria-hidden="true" /></span>
                <div>
                  <b>Assigned from the platform - it can't be deactivated here</b>
                  <span>Only courses your organisation created can be edited or deactivated. Sagarsoft manages the courses it assigns.</span>
                </div>
              </div>
              <section>
                <div className="csm-section-head"><span>What You Can Do</span></div>
                <div className="csm-empty">
                  <Building2 size={18} aria-hidden="true" />
                  <div>
                    <b>Preview it, schedule batches and enrol learners</b>
                    <span>To stop using it, ask Sagarsoft support to remove it from your organisation.</span>
                  </div>
                </div>
              </section>
            </div>
          </div>
        </div>
      </BrandModal>
    )
  }

  const close = () => { if (!saving) onClose() }
  const confirm = async () => {
    setTouched(true)
    if (deactivating && trimmed.length < REASON_MIN) return
    setSaving(true)
    try {
      await updateCourse(course.id, deactivating ? { status: 'Inactive', reason: trimmed } : { status: 'Active' })
      notify.success(deactivating ? 'Course Deactivated' : 'Course Re-Activated', course.name)
      onDone()
      onClose()
    } catch (e) {
      notify.error(e)
      if (isNotFound(e)) { onDone(); onClose() }
    } finally {
      setSaving(false)
    }
  }

  return (
    <BrandModal
      open
      destroyOnHidden
      title={`${action}?`}
      subtitle={deactivating ? 'Learners lose access to it. Nothing is deleted.' : 'Learners can see and start it again.'}
      icon={deactivating ? <Ban size={20} /> : <RotateCcw size={20} />}
      onCancel={close}
      footer={
        <div className="d-flex align-items-center justify-content-between gap-3">
          <span className="csm-audit">
            <ShieldCheck size={14} aria-hidden="true" /> {deactivating ? 'Logged with your name, the time and your reason' : 'Logged with your name and the time'}
          </span>
          <div className="d-flex gap-2 ms-auto">
            <Button size="large" onClick={close} disabled={saving}>Cancel</Button>
            <Button size="large" type="primary" loading={saving} onClick={() => void confirm()}>
              {saving ? (deactivating ? 'Deactivating…' : 'Re-activating…') : deactivating ? 'Deactivate' : 'Re-Activate'}
            </Button>
          </div>
        </div>
      }
    >
      <div className={`csm ${deactivating ? 'is-off' : 'is-on'}`} style={{ minHeight: 'min(560px, calc(100vh - 240px))' }}>
        <aside className="csm-rail">
          <div className="csm-cover-wrap">
            <img className="csm-cover" src={cover} onError={() => setCoverFailed(cover)} alt="" />
            {course.code && <span className="csm-cover-code">{course.code}</span>}
          </div>
          <div className="csm-course-name" title={course.name}>{course.name}</div>
          <div className="csm-meta"><span className="csm-cat">{course.category}</span></div>

          <div className="csm-transition">
            <span className={`csm-state ${deactivating ? 'is-active' : 'is-inactive'}`}><i /> {deactivating ? 'Active' : 'Inactive'}</span>
            <ArrowRight size={14} className="csm-arrow" aria-hidden="true" />
            <span className={`csm-state ${deactivating ? 'is-inactive' : 'is-active'}`}><i /> {deactivating ? 'Inactive' : 'Active'}</span>
          </div>

          <div className="csm-kept">
            <div className="csm-kept-title"><ShieldCheck size={14} aria-hidden="true" /> Always Kept</div>
            {KEPT.map((k) => <div key={k} className="csm-kept-row"><Check size={12} aria-hidden="true" /> {k}</div>)}
          </div>
        </aside>

        <div className="csm-main">
          <div className="csm-loaded">
            <section className="csm-changes">
              <div className="csm-section-head"><span>{deactivating ? 'What changes for learners' : 'What happens'}</span></div>
              <ul>
                {(deactivating ? STOPS : RESTORES).map((s) => (
                  <li key={s}>
                    <span className="csm-x">{deactivating ? <X size={11} strokeWidth={3} /> : <Check size={11} strokeWidth={3} />}</span>
                    {s}
                  </li>
                ))}
              </ul>
            </section>

            {deactivating && (
              <div>
                <label htmlFor="deactivate-reason" className="fw-semibold mb-2 d-block" style={{ fontSize: 13, color: 'var(--shell-text-900)' }}>
                  Reason for Deactivation <span style={{ color: 'var(--tone-dc2626)' }}>*</span>
                </label>
                <div className="csm-chips">
                  {QUICK_REASONS.map((r) => (
                    <button key={r} type="button" className={`csm-chip${trimmed === r ? ' is-on' : ''}`} onClick={() => setReason(r)}>
                      {trimmed === r && <Check size={12} strokeWidth={3} aria-hidden="true" />}
                      {r}
                    </button>
                  ))}
                </div>
                <Input.TextArea
                  id="deactivate-reason"
                  autoFocus
                  rows={3}
                  maxLength={REASON_MAX}
                  status={reasonError ? 'error' : undefined}
                  placeholder="Pick a reason above or write your own…"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  onBlur={() => setTouched(true)}
                />
                <div className="csm-count">{reason.length} / {REASON_MAX}</div>
                {reasonError
                  ? <div className="mt-1" style={{ fontSize: 12, color: 'var(--tone-dc2626)' }}>{reasonError}</div>
                  : <div className="mt-1" style={{ fontSize: 12, color: 'var(--shell-text-400)' }}>Saved in the audit log with your name and the time.</div>}
              </div>
            )}
          </div>
        </div>
      </div>
    </BrandModal>
  )
}
