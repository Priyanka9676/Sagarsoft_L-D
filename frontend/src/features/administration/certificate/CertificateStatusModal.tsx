import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Input } from 'antd'
import { ArrowRight, Ban, BookOpen, Check, Lock, RotateCcw, ShieldCheck, X } from 'lucide-react'
import type { TenantCertificateTemplate } from '../../../api/types'
import { BrandModal } from '../../../components/ui/BrandModal'
import { useNotify } from '../../../hooks/useNotify'
import { draftOf, layoutName, sheetOf, shownSlots } from './certificateForm'
import { SheetPaper } from './SheetPaper'
import type { useCertificateLogos } from './useCertificateLogos'

const MIN_REASON = 3
const MAX_REASON = 300
const QUICK_REASONS = ['Design is outdated', 'Replaced by a new template', 'Signatory has changed', 'No longer needed']
const STOPS = ['Hidden from the certificate list on Create / Edit Course', 'Cannot be picked for new courses']
const KEPT = ['Certificates already issued', 'The template design and wording', 'Signatures and logos']

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`

/**
 * Deactivate / Reactivate one of the tenant's certificate templates, as Kanvas's certificate status popup
 * (kavas_frontend components/certificates/CertificateStatusModal.tsx, in the look of the course status popup): the
 * template on a rail on the left, the courses using it and the reason on the right. A template courses still use can't
 * be deactivated - the popup lists them and offers no Deactivate button (the server applies the same rule). Otherwise
 * deactivating needs a reason, which the server stores in the audit log. Keep the two in step.
 */
export function CertificateStatusModal({
  template,
  logos,
  onClose,
  onConfirm,
}: {
  template: TenantCertificateTemplate
  logos: ReturnType<typeof useCertificateLogos>
  onClose: () => void
  /** saves the new status (with the reason when deactivating); throws to keep the popup open */
  onConfirm: (reason?: string) => Promise<void>
}) {
  const notify = useNotify()
  const navigate = useNavigate()
  const d = useMemo(() => draftOf(template), [template])
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const deactivating = template.status === 'Active'
  const courses = template.usedBy
  const trimmed = reason.trim()
  // Only a template no course uses can be deactivated. While courses use it, the popup just lists them.
  const blocked = deactivating && courses.length > 0
  const needsReason = deactivating && !blocked
  const reasonError = needsReason && touched && trimmed.length < MIN_REASON ? `Please enter a reason (at least ${MIN_REASON} characters).` : ''
  const canConfirm = !saving && !blocked && (!needsReason || trimmed.length >= MIN_REASON)

  const close = () => {
    if (!saving) onClose()
  }
  const confirm = async () => {
    setTouched(true)
    if (!canConfirm) return
    setSaving(true)
    try {
      await onConfirm(needsReason ? trimmed : undefined)
      onClose()
    } catch (e) {
      notify.error(e, deactivating ? 'Could Not Deactivate the Template' : 'Could Not Reactivate the Template')
      setSaving(false)
    }
  }

  const action = deactivating ? 'Deactivate Template' : 'Reactivate Template'
  const signers = shownSlots(d).length

  return (
    <BrandModal
      open
      destroyOnHidden
      width={900}
      title={blocked ? "Can't Deactivate This Template" : `${action}?`}
      subtitle={
        blocked
          ? 'Courses use it as their certificate. Choose another certificate for them first.'
          : deactivating
            ? 'No course uses this template. Nothing is deleted.'
            : 'It can be picked for courses again.'
      }
      icon={blocked ? <Lock size={20} /> : deactivating ? <Ban size={20} /> : <RotateCcw size={20} />}
      onCancel={close}
      footer={
        <div className="d-flex align-items-center justify-content-between gap-3">
          <span className="csm-audit">
            {!blocked && (
              <>
                <ShieldCheck size={14} aria-hidden="true" />{' '}
                {needsReason ? 'Your name, the date and time, and your reason will be recorded in the audit log.' : 'Your name and the date and time will be recorded in the audit log.'}
              </>
            )}
          </span>
          <div className="d-flex gap-2 ms-auto">
            {blocked ? (
              <>
                <Button size="large" onClick={() => navigate('/course-content')}>
                  Open Course Content
                </Button>
                <Button size="large" type="primary" onClick={close}>
                  Got It
                </Button>
              </>
            ) : (
              <>
                <Button size="large" onClick={close} disabled={saving}>
                  Cancel
                </Button>
                <Button size="large" type="primary" loading={saving} onClick={() => void confirm()}>
                  {saving ? (deactivating ? 'Deactivating…' : 'Reactivating…') : action}
                </Button>
              </>
            )}
          </div>
        </div>
      }
    >
      <div className={`csm ${blocked ? 'is-blocked' : deactivating ? 'is-off' : 'is-on'}`} style={{ minHeight: 'min(520px, calc(100vh - 240px))' }}>
        {/* ---------------------------------------------------------------- the template */}
        <aside className="csm-rail">
          <div className="al-csm-cert">
            <SheetPaper data={sheetOf(d, logos)} size="thumb" />
          </div>
          <div className="csm-course-name" title={template.name}>
            {template.name}
          </div>
          <div className="csm-meta">
            <span className="csm-cat">
              {layoutName(d.layout)} design · {signers ? plural(signers, 'signature') : 'no signature'}
            </span>
          </div>

          <div className={`csm-transition${blocked ? ' is-blocked' : ''}`}>
            <span className={`csm-state ${deactivating ? 'is-active' : 'is-inactive'}`}>
              <i /> {deactivating ? 'Active' : 'Inactive'}
            </span>
            <ArrowRight size={14} className="csm-arrow" aria-hidden="true" />
            <span className={`csm-state ${deactivating ? 'is-inactive' : 'is-active'}`}>
              <i /> {deactivating ? 'Inactive' : 'Active'}
            </span>
          </div>

          <div className="csm-hero">
            <div className={`csm-hero-num${courses.length ? '' : ' is-zero'}`}>{courses.length.toLocaleString()}</div>
            <div className="csm-hero-text">
              <b>{courses.length === 1 ? 'course uses' : 'courses use'} this template</b>
              <span>{blocked ? 'Move them to another template first' : courses.length ? 'They Keep Their Certificates' : 'No Course Is Affected'}</span>
            </div>
          </div>

          <div className="csm-kept">
            <div className="csm-kept-title">
              <ShieldCheck size={14} aria-hidden="true" /> Always Kept
            </div>
            {KEPT.map((k) => (
              <div key={k} className="csm-kept-row">
                <Check size={12} aria-hidden="true" /> {k}
              </div>
            ))}
          </div>
        </aside>

        {/* ---------------------------------------------------------------- details */}
        <div className="csm-main">
          <div className="csm-loaded">
            {blocked && (
              <div className="csm-blocked">
                <span className="csm-blocked-icon">
                  <Lock size={18} aria-hidden="true" />
                </span>
                <div>
                  <b>Used by {plural(courses.length, 'course')} – it can't be deactivated</b>
                  <span>Choose another certificate for each course listed below (Course Content &gt; Edit Course), then try again.</span>
                </div>
              </div>
            )}

            <section>
              <div className="csm-section-head">
                <span>{blocked ? 'Courses Using This Template' : 'Courses with This Template'}</span>
                <span className="csm-section-count">{courses.length.toLocaleString()}</span>
              </div>
              {courses.length === 0 ? (
                <div className="csm-empty">
                  <BookOpen size={18} aria-hidden="true" />
                  <div>
                    <b>No Course Uses This Template</b>
                    <span>No course certificates will be affected.</span>
                  </div>
                </div>
              ) : (
                <ul className="csm-tenants csm-courses">
                  {courses.map((name, i) => (
                    <li key={`${i}-${name}`}>
                      <span className="csm-avatar">
                        <BookOpen size={15} aria-hidden="true" />
                      </span>
                      <div className="csm-tenant">
                        <div className="csm-tenant-top">
                          <span className="csm-tenant-name" title={name}>
                            {name}
                          </span>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {needsReason && (
              <section className="csm-changes">
                <div className="csm-section-head">
                  <span>What Changes</span>
                </div>
                <ul>
                  {STOPS.map((s) => (
                    <li key={s}>
                      <span className="csm-x">
                        <X size={11} strokeWidth={3} />
                      </span>
                      {s}
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {needsReason && (
              <div>
                <label htmlFor="certificate-reason" className="fw-semibold mb-2 d-block" style={{ fontSize: 13, color: 'var(--shell-text-900)' }}>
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
                  id="certificate-reason"
                  autoFocus
                  rows={3}
                  maxLength={MAX_REASON}
                  status={reasonError ? 'error' : undefined}
                  placeholder="Select a reason above or enter your own…"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
                <div className="csm-count">
                  {reason.length} / {MAX_REASON}
                </div>
                {reasonError ? (
                  <div data-field-error className="mt-1" style={{ fontSize: 12, color: 'var(--tone-dc2626)' }}>
                    {reasonError}
                  </div>
                ) : (
                  <div className="mt-1" style={{ fontSize: 12, color: 'var(--shell-text-400)' }}>
                    Saved in the audit log with your name and the time.
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </BrandModal>
  )
}
