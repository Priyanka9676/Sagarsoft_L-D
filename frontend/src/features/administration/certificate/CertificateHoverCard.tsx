import { useMemo, type ReactNode } from 'react'
import { Tooltip } from 'antd'
import { BookOpen, Check, ListChecks, Palette, PenLine } from 'lucide-react'
import type { TenantCertificateTemplate } from '../../../api/types'
import { HoverPopup } from '../../../components/ui/HoverPopup'
import { TruncatedText } from '../../../components/ui/TruncatedText'
import { SECTIONS, completeness, draftOf, layoutName, sheetOf, shownSlots, validateCertificate } from './certificateForm'
import { SheetPaper } from './SheetPaper'
import type { useCertificateLogos } from './useCertificateLogos'

/** How many courses using the template the card names before "+ n more". */
const COURSES_NAMED = 2

/**
 * Wraps a template's certificate thumbnail in the list: hovering it opens the template's details beside it, in the
 * course hover popup's look - as Kanvas's Certificates list does (kavas_frontend components/certificates/
 * CertificateHoverCard.tsx; there a template is used by tenants, here by this tenant's courses). The certificate at a
 * readable size, then one row each for its color scheme, signatories, the courses using it and setup progress. No
 * buttons: the row has its own actions. Keep the two in step.
 */
export function CertificateHoverCard({
  template,
  logos,
  children,
}: {
  template: TenantCertificateTemplate
  logos: ReturnType<typeof useCertificateLogos>
  children: ReactNode
}) {
  return (
    <HoverPopup
      content={() => <TemplateDetails template={template} logos={logos} />}
      className="bhc"
      anchorClassName="bhc-anchor"
      accent={template.colors[0]}
      width={400}
    >
      {children}
    </HoverPopup>
  )
}

/** One detail: an icon and its name on the left, the value on the right. */
function Fact({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="chc-fact">
      <span className="chc-fact-label">
        {icon}
        {label}
      </span>
      <div className="chc-fact-value">{children}</div>
    </div>
  )
}

function TemplateDetails({ template, logos }: { template: TenantCertificateTemplate; logos: ReturnType<typeof useCertificateLogos> }) {
  const d = useMemo(() => draftOf(template), [template])
  const done = completeness(d, validateCertificate(d, []))
  const missing = SECTIONS.filter((s) => !done[s.id])
  const configured = SECTIONS.length - missing.length
  const signers = shownSlots(d)
  const courses = template.usedBy
  const colors = [
    { role: 'Primary', hex: d.primary },
    { role: 'Accent', hex: d.accent },
    { role: 'Page', hex: d.background },
  ]
  const more = courses.length - COURSES_NAMED
  return (
    <div className="chp-body chc">
      <div className="chp-head">
        <div className="chc-kicker-row">
          <span className="chp-kicker">Certificate template · {layoutName(d.layout)} design</span>
          <span className={`chc-status${d.active ? '' : ' is-off'}`}>
            <i aria-hidden />
            {d.active ? 'Active' : 'Inactive'}
          </span>
        </div>
        <TruncatedText twoLines className="chp-title">
          {template.name}
        </TruncatedText>
      </div>

      <div className="chp-main">
        <div className="bhc-preview">
          <SheetPaper data={sheetOf(d, logos)} size="thumb" />
        </div>

        <div className="chc-facts">
          <Fact icon={<Palette size={14} />} label="Color Scheme">
            <span className="chc-swatches">
              {colors.map((c) => (
                <Tooltip key={c.role} title={`${c.role} · ${c.hex.toUpperCase()}`}>
                  <span className="chc-swatch">
                    <i style={{ background: c.hex }} />
                    {c.role}
                  </span>
                </Tooltip>
              ))}
            </span>
          </Fact>

          <Fact icon={<PenLine size={14} />} label="Signatories">
            {signers.length ? (
              signers.map((s, i) => {
                const name = s.name.trim()
                return (
                  <TruncatedText key={i} className="chc-line" tip={[name, s.title].filter(Boolean).join(' · ')}>
                    <b>{name || s.title}</b>
                    <span className="chc-muted">{name ? ` · ${s.title}` : ' · no name yet'}</span>
                  </TruncatedText>
                )
              })
            ) : (
              <span className="chc-muted">No Signatures Yet</span>
            )}
          </Fact>

          <Fact icon={<BookOpen size={14} />} label="Used by Courses">
            {courses.length ? (
              <>
                <b className="chc-line">
                  {courses.length} {courses.length === 1 ? 'course' : 'courses'}
                </b>
                <TruncatedText className="chc-line chc-muted" tip={courses.join(', ')}>
                  {courses.slice(0, COURSES_NAMED).join(', ')}
                  {more > 0 && ` +${more} more`}
                </TruncatedText>
              </>
            ) : (
              <span className="chc-muted">No course uses it yet</span>
            )}
          </Fact>

          <Fact icon={<ListChecks size={14} />} label="Setup Progress">
            <span className={`chc-progress${missing.length ? '' : ' is-done'}`}>
              <span className="chc-bar">
                <span style={{ width: `${(configured / SECTIONS.length) * 100}%` }} />
              </span>
              {missing.length ? (
                `${configured} of ${SECTIONS.length}`
              ) : (
                <>
                  <Check size={13} strokeWidth={2.75} /> Complete
                </>
              )}
            </span>
            {missing.length > 0 && (
              <TruncatedText className="chc-line chc-muted">Remaining: {missing.map((s) => s.label).join(', ')}</TruncatedText>
            )}
          </Fact>
        </div>
      </div>
    </div>
  )
}
