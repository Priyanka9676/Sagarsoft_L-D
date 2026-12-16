import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { Button, Tooltip } from 'antd'
import { Select } from '../../../components/ui/Select'
import { AlignLeft, Award, Ban, BookOpen, Building2, CheckCircle2, ChevronDown, ChevronRight, CircleOff, Crown, Eye, LayoutGrid, LayoutTemplate, List, ListChecks, Palette, PanelLeft, Pencil, PenLine, Plus, SearchX, Sparkles, Type } from 'lucide-react'
import { updateCertificateTemplate } from '../../../api/admin'
import type { CertificateLayout, TenantCertificateTemplate } from '../../../api/types'
import { BrandModal } from '../../../components/ui/BrandModal'
import { IconButton } from '../../../components/ui/IconButton'
import { ListCard } from '../../../components/ui/ListCard'
import { StatCard } from '../../../components/ui/StatCard'
import { TruncatedText } from '../../../components/ui/TruncatedText'
import { PillToolbar } from '../../../components/ui/Toolbar'
import { useNotify } from '../../../hooks/useNotify'
import { LAYOUTS, SECTIONS, completeness, draftOf, layoutName, sheetOf, shownSlots, validateCertificate } from './certificateForm'
import { CertificateHoverCard } from './CertificateHoverCard'
import { CertificateStatusModal } from './CertificateStatusModal'
import { SheetPaper } from './SheetPaper'
import { useCertificateLogos } from './useCertificateLogos'
import '../adminList.css'

const FILTERS = ['All', 'Active', 'Inactive'] as const
type Filter = (typeof FILTERS)[number]
type View = 'list' | 'grid'
type Logos = ReturnType<typeof useCertificateLogos>

/** Each design's group look (as Kanvas's Certificates list): accent colour and icon; the first follows the brand. */
const DESIGN_STYLE: Record<CertificateLayout, { color: string; bg: string; icon: ReactNode }> = {
  classic: { color: 'var(--shell-primary)', bg: 'var(--shell-tint-200)', icon: <Award size={18} /> },
  modern: { color: 'var(--tone-2563eb)', bg: 'var(--tone-e8f0fe)', icon: <Sparkles size={18} /> },
  elegant: { color: 'var(--tone-b45309)', bg: 'var(--tone-fef3e2)', icon: <Crown size={18} /> },
  corporate: { color: 'var(--tone-0f766e)', bg: 'var(--tone-e0f5f2)', icon: <Building2 size={18} /> },
  minimal: { color: 'var(--tone-475569)', bg: 'var(--tone-eef2f6)', icon: <AlignLeft size={18} /> },
  sidebar: { color: 'var(--tone-059669)', bg: 'var(--tone-e3f7ef)', icon: <PanelLeft size={18} /> },
}

/** How many of the editor's sections the template has filled in (the editor's own progress bar). */
const setupOf = (t: TenantCertificateTemplate) => {
  const d = draftOf(t)
  return Object.values(completeness(d, validateCertificate(d, []))).filter(Boolean).length
}
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const flip = <T,>(set: Set<T>, key: T) => {
  const next = new Set(set)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  return next
}

/**
 * Admin Panel > Certificate: the certificate templates made in this LMS (only those: Kanvas's templates stay on its
 * own Certificates page), laid out as Kanvas's Certificates list (kavas_frontend components/certificates/
 * CertificateTemplateList.tsx) - a group per design, a row per template (its certificate, name, signatures, courses
 * and setup, status and actions) that opens into its details, or a grid of cards. Hovering a row's certificate shows
 * its details. Where Kanvas's templates are used by tenants, a tenant's are used by its courses. Keep the two in step.
 */
export function CertificateTemplateList({
  templates,
  onOpen,
  onNew,
  onChanged,
}: {
  templates: TenantCertificateTemplate[]
  onOpen: (t: TenantCertificateTemplate) => void
  onNew: () => void
  onChanged: () => void
}) {
  const logos = useCertificateLogos()
  const notify = useNotify()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('All')
  const [design, setDesign] = useState<CertificateLayout | 'all'>('all')
  const [view, setView] = useState<View>('list')
  /** The closed groups; null until one is toggled: then only the first group is open (as on Kanvas's list). */
  const [collapsed, setCollapsed] = useState<Set<CertificateLayout> | null>(null)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [previewing, setPreviewing] = useState<TenantCertificateTemplate | null>(null)
  const [toggling, setToggling] = useState<TenantCertificateTemplate | null>(null)

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return templates.filter((t) => {
      const signers = t.signatureDetails.flatMap((s) => (s.enabled ? [s.name, s.title] : []))
      const matchesQuery = !needle || [t.name, layoutName(t.layout), ...signers].some((v) => v.toLowerCase().includes(needle))
      return matchesQuery && (filter === 'All' || t.status === filter) && (design === 'all' || (t.layout ?? 'classic') === design)
    })
  }, [templates, query, filter, design])
  /** The designs that have a matching template, in the editor's order. */
  const groups = LAYOUTS.map((l) => ({ ...l, templates: rows.filter((t) => (t.layout ?? 'classic') === l.id) })).filter((g) => g.templates.length)

  const inUse = templates.filter((t) => t.usedBy.length > 0).length
  const inactive = templates.filter((t) => t.status === 'Inactive').length

  /** Saves the new status; a failure is shown by the popup, which stays open. */
  const setStatus = async (t: TenantCertificateTemplate, reason?: string) => {
    const next = t.status === 'Active' ? 'Inactive' : 'Active'
    await updateCertificateTemplate(t.certificateId, { status: next, ...(reason ? { reason } : {}) })
    notify.success(next === 'Active' ? 'Template Reactivated' : 'Template Deactivated', t.name)
    onChanged()
  }

  const empty = templates.length ? (
    <div className="al-empty">
      <span className="al-empty-icon">
        <SearchX size={22} />
      </span>
      <b>No Templates Match</b>
      <span>Try another name, or show all templates.</span>
      <Button
        size="small"
        onClick={() => {
          setQuery('')
          setFilter('All')
          setDesign('all')
        }}
      >
        Clear Search
      </Button>
    </div>
  ) : (
    <div className="al-empty">
      <span className="al-empty-icon">
        <Award size={22} />
      </span>
      <b>Create Your First Certificate Template</b>
      <span>Set up the design, colors, wording and signatures once, then pick it for courses on Create / Edit Course.</span>
      <Button type="primary" size="small" icon={<Plus size={14} />} onClick={onNew}>
        New Certificate Template
      </Button>
    </div>
  )

  /** Edit, Deactivate / Reactivate and Preview, in Kanvas's order. */
  const actions = (t: TenantCertificateTemplate) => (
    <>
      <IconButton icon={<Pencil size={14} />} onClick={() => onOpen(t)} title="Edit Template" ariaLabel={`Edit template ${t.name}`} tone="blue" />
      <IconButton
        icon={t.status === 'Active' ? <Ban size={14} /> : <CheckCircle2 size={14} />}
        onClick={() => setToggling(t)}
        title={t.status === 'Active' ? 'Deactivate' : 'Reactivate'}
        ariaLabel={`${t.status === 'Active' ? 'Deactivate' : 'Reactivate'} ${t.name}`}
        tone={t.status === 'Active' ? 'amber' : 'green'}
      />
      <IconButton icon={<Eye size={14} />} onClick={() => setPreviewing(t)} title="Preview Certificate" ariaLabel={`Preview ${t.name}`} tone="purple" />
    </>
  )

  return (
    <>
      <div className="row row-cols-1 row-cols-sm-3 g-3">
        <div className="col">
          <StatCard icon={<Award size={20} />} label="Total Certificate Templates" value={templates.length} hint="Templates in the library" tone="purple" />
        </div>
        <div className="col">
          <StatCard icon={<BookOpen size={20} />} label="Certificate Templates in Use" value={inUse} hint="Used by at least one course" tone="green" />
        </div>
        <div className="col">
          <StatCard icon={<CircleOff size={20} />} label="Inactive Certificate Templates" value={inactive} hint="Cannot be picked for courses" tone="slate" />
        </div>
      </div>

      <ListCard className="mt-4 mb-4">
        <PillToolbar
          query={query}
          onQueryChange={setQuery}
          searchPlaceholder="Search certificate templates or signatories…"
          searchLabel="Search Certificate Templates"
          filters={FILTERS}
          activeFilter={filter}
          onFilterChange={setFilter}
          filterLabel="Status"
          newLabel="New Certificate Template"
          onNew={onNew}
          extra={
            <div className="d-flex gap-2">
              <Select
                value={design}
                onChange={setDesign}
                options={[{ value: 'all', label: 'All Designs' }, ...LAYOUTS.map((l) => ({ value: l.id, label: `${l.name} Design` }))]}
                style={{ width: 180 }}
                aria-label="Design"
              />
              <div className="view-toggle" role="group" aria-label="View">
                <Tooltip title="List View">
                  <button type="button" className={view === 'list' ? 'is-active' : ''} aria-pressed={view === 'list'} aria-label="List View" onClick={() => setView('list')}>
                    <List size={14} />
                  </button>
                </Tooltip>
                <Tooltip title="Grid View">
                  <button type="button" className={view === 'grid' ? 'is-active' : ''} aria-pressed={view === 'grid'} aria-label="Grid View" onClick={() => setView('grid')}>
                    <LayoutGrid size={14} />
                  </button>
                </Tooltip>
              </div>
            </div>
          }
        />
      </ListCard>

      {groups.length === 0 ? (
        <ListCard className="al-list-empty">{empty}</ListCard>
      ) : (
        <div className="d-flex flex-column gap-3">
          {groups.map((g) => {
            const style = DESIGN_STYLE[g.id]
            const isCollapsed = collapsed ? collapsed.has(g.id) : g.id !== groups[0]?.id
            const toggle = () => setCollapsed((s) => flip(s ?? new Set(groups.slice(1).map((x) => x.id)), g.id))
            return (
              <section key={g.id} className="course-group flex-shrink-0" style={{ ['--accent' as string]: style.color, ['--accent-bg' as string]: style.bg } as CSSProperties}>
                <div
                  role="button"
                  tabIndex={0}
                  aria-expanded={!isCollapsed}
                  className="course-group-header d-flex align-items-center justify-content-between"
                  onClick={toggle}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      toggle()
                    }
                  }}
                >
                  <div className="d-flex align-items-center gap-3 min-w-0">
                    <span className="course-group-icon">{style.icon}</span>
                    <div className="min-w-0">
                      <h2 className="course-group-title mb-0">{g.name} Design</h2>
                      <div className="course-group-blurb text-truncate">{g.desc}</div>
                    </div>
                  </div>
                  <div className="d-flex align-items-center gap-3 flex-shrink-0">
                    <span className="course-group-count">{plural(g.templates.length, 'Template')}</span>
                    <span className="course-group-chevron">{isCollapsed ? <ChevronRight size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}</span>
                  </div>
                </div>
                {isCollapsed ? null : view === 'grid' ? (
                  <div className="course-grid p-3">
                    {g.templates.map((t) => (
                      <TemplateCard key={t.certificateId} template={t} logos={logos} onEdit={() => onOpen(t)} onToggle={() => setToggling(t)} onPreview={() => setPreviewing(t)} />
                    ))}
                  </div>
                ) : (
                  <div className="d-flex flex-column px-2 pb-2">
                    {g.templates.map((t, i) => (
                      <TemplateRow
                        key={t.certificateId}
                        first={i === 0}
                        template={t}
                        logos={logos}
                        open={expanded.has(t.certificateId)}
                        onToggle={() => setExpanded((s) => flip(s, t.certificateId))}
                        actions={actions(t)}
                      />
                    ))}
                  </div>
                )}
              </section>
            )
          })}
        </div>
      )}

      {toggling && <CertificateStatusModal template={toggling} logos={logos} onClose={() => setToggling(null)} onConfirm={(reason) => setStatus(toggling, reason)} />}
      {previewing && (
        <CertificatePreviewModal
          template={previewing}
          logos={logos}
          onClose={() => setPreviewing(null)}
          onEdit={() => {
            setPreviewing(null)
            onOpen(previewing)
          }}
        />
      )}
    </>
  )
}

/** "6 of 7 Sections Configured", or "Setup Complete" in green. */
function SetupStat({ done }: { done: number }) {
  const full = done === SECTIONS.length
  return (
    <span className={`course-row-stat${full ? ' al-stat-done' : ''}`}>
      <ListChecks size={13} aria-hidden="true" />
      {full ? 'Setup Complete' : `${done} of ${SECTIONS.length} Sections Configured`}
    </span>
  )
}

/** One template as a Kanvas Certificates row (the LMS course row look); it opens into its details. */
function TemplateRow({
  first,
  template,
  logos,
  open,
  onToggle,
  actions,
}: {
  first: boolean
  template: TenantCertificateTemplate
  logos: Logos
  open: boolean
  onToggle: () => void
  actions: ReactNode
}) {
  const d = useMemo(() => draftOf(template), [template])
  const signers = shownSlots(d).length
  const courses = template.usedBy
  const active = template.status === 'Active'
  return (
    <div className={`course-row-wrap${open ? ' is-open' : ''}`} style={{ borderTop: first ? undefined : '1px solid var(--shell-line-100)' }}>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        aria-label={template.name}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onToggle()
          }
        }}
        className="course-row d-flex align-items-center gap-3"
        data-testid="certificate-row"
      >
        <span className="flex-shrink-0" onClick={(e) => e.stopPropagation()}>
          <CertificateHoverCard template={template} logos={logos}>
            <span className="al-row-cover">
              <SheetPaper data={sheetOf(d, logos)} size="thumb" />
            </span>
          </CertificateHoverCard>
        </span>
        <div className="flex-grow-1 min-w-0">
          <div className="course-row-title">
            <TruncatedText>{template.name}</TruncatedText>
          </div>
          <div className="course-row-meta">
            <span className="course-row-stat">
              <PenLine size={13} aria-hidden="true" /> {signers ? plural(signers, 'Signature') : 'No Signature'}
            </span>
            <span className="course-row-stat">
              <BookOpen size={13} aria-hidden="true" /> {courses.length ? plural(courses.length, 'Course') : 'No Course'}
            </span>
            <SetupStat done={setupOf(template)} />
          </div>
        </div>
        <span className={`course-status-pill ${active ? 'is-active' : 'is-inactive'}`}>
          <span className="dot" />
          {active ? 'Active' : 'Inactive'}
        </span>
        <div className="course-row-actions d-flex align-items-center gap-1 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
          {actions}
        </div>
        <span className="course-row-chevron" aria-hidden="true">
          <ChevronDown size={16} />
        </span>
      </div>
      {open && <TemplateDetail template={template} logos={logos} />}
    </div>
  )
}

/** An opened row: the certificate, its signatories and the courses using it, and a details column (as a course's details). */
function TemplateDetail({ template, logos }: { template: TenantCertificateTemplate; logos: Logos }) {
  const d = useMemo(() => draftOf(template), [template])
  const signers = shownSlots(d)
  const courses = template.usedBy
  const done = setupOf(template)
  const missing = SECTIONS.filter((s) => !completeness(d, validateCertificate(d, []))[s.id])
  const facts: { icon: ReactNode; label: string; value: ReactNode }[] = [
    { icon: <LayoutTemplate size={15} />, label: 'Design', value: layoutName(d.layout) },
    {
      icon: <Palette size={15} />,
      label: 'Colors',
      value: (
        <span className="al-swatches">
          {[
            ['Primary', d.primary],
            ['Accent', d.accent],
            ['Page', d.background],
          ].map(([role, hex]) => (
            <Tooltip key={role} title={`${role} · ${hex.toUpperCase()}`}>
              <i style={{ background: hex }} />
            </Tooltip>
          ))}
        </span>
      ),
    },
    { icon: <Type size={15} />, label: 'Title', value: <TruncatedText className="al-fact-text">{d.titleText}</TruncatedText> },
    { icon: <Award size={15} />, label: 'Pass Score', value: d.showPassScore ? 'Shown' : 'Hidden' },
    { icon: <ListChecks size={15} />, label: 'Setup', value: done === SECTIONS.length ? 'Complete' : `${done} of ${SECTIONS.length}` },
    ...(missing.length
      ? [
          {
            icon: <CircleOff size={15} />,
            label: 'Remaining',
            value: (
              <span className="al-chips">
                {missing.map((s) => (
                  <span key={s.id} className="al-chip">
                    {s.label}
                  </span>
                ))}
              </span>
            ),
          },
        ]
      : []),
  ]
  return (
    <div className="course-row-detail">
      <div className="crd-main is-split">
        <div className="crd-preview">
          <div className="al-detail-preview is-paper">
            <SheetPaper data={sheetOf(d, logos)} />
          </div>
          <p className="crd-caption">Sample learner, course and score. Learners get this design on screen and in the PDF.</p>
        </div>

        <div className="crd-side">
          <div className="crd-block">
            <div className="crd-h-row">
              <h4 className="crd-h">Signatories</h4>
              <span className="crd-meta">{signers.length ? plural(signers.length, 'Signature') : 'No Signature'}</span>
            </div>
            <ol className="crd-list">
              {signers.length === 0 && <li className="crd-empty">No signatures yet.</li>}
              {signers.map((s, i) => (
                <li key={i} className="crd-item">
                  <span className="crd-icon">
                    <PenLine size={14} />
                  </span>
                  <span className="crd-title">{s.name.trim() || s.title}</span>
                  <span className="crd-type">{s.name.trim() ? s.title : 'Name Not Added'}</span>
                </li>
              ))}
            </ol>
          </div>

          <div className="crd-block">
            <div className="crd-h-row">
              <h4 className="crd-h">Used by Courses</h4>
              <span className="crd-meta">{plural(courses.length, 'Course')}</span>
            </div>
            <ol className="crd-list is-scroll">
              {courses.length === 0 && <li className="crd-empty">No course uses it yet.</li>}
              {courses.map((name, i) => (
                <li key={`${i}-${name}`} className="crd-item">
                  <span className="crd-icon">
                    <BookOpen size={14} />
                  </span>
                  <span className="crd-title">{name}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>

      <aside className="crd-aside">
        <h4 className="crd-h">Template Details</h4>
        <ul className="crd-facts">
          {facts.map((f) => (
            <li key={f.label}>
              <span className="crd-fact-icon">{f.icon}</span>
              <span className="crd-fact-label">{f.label}</span>
              <span className="crd-fact-value">{f.value}</span>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  )
}

/** One template as a Kanvas Certificates card (the LMS course card look). */
function TemplateCard({
  template,
  logos,
  onEdit,
  onToggle,
  onPreview,
}: {
  template: TenantCertificateTemplate
  logos: Logos
  onEdit: () => void
  onToggle: () => void
  onPreview: () => void
}) {
  const d = useMemo(() => draftOf(template), [template])
  const signers = shownSlots(d).length
  const done = setupOf(template)
  const active = template.status === 'Active'
  const courses = template.usedBy
  return (
    <div className="course-grid-card h-100 d-flex flex-column" data-testid="certificate-card">
      <div
        className="al-grid-cover is-cert"
        role="button"
        tabIndex={0}
        aria-label={`Preview ${template.name}`}
        onClick={onPreview}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onPreview()
          }
        }}
      >
        <span className="al-grid-thumb">
          <SheetPaper data={sheetOf(d, logos)} size="thumb" />
        </span>
        <span className="course-grid-cover-hover" aria-hidden="true">
          <Eye size={16} /> Preview Certificate
        </span>
        <span className="course-grid-quick" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <span className="course-grid-quick-slot" title="Edit Template">
            <button type="button" aria-label={`Edit template ${template.name}`} onClick={onEdit}>
              <Pencil size={14} />
            </button>
          </span>
          <span className="course-grid-quick-slot" title={active ? 'Deactivate' : 'Reactivate'}>
            <button type="button" aria-label={`${active ? 'Deactivate' : 'Reactivate'} ${template.name}`} className={active ? 'is-warn' : 'is-ok'} onClick={onToggle}>
              {active ? <Ban size={14} /> : <CheckCircle2 size={14} />}
            </button>
          </span>
        </span>
        <span className={`course-grid-status ${active ? 'is-active' : 'is-inactive'}`}>
          <span className="dot" />
          {active ? 'Active' : 'Inactive'}
        </span>
      </div>
      <div className="course-grid-body">
        <h3 className="course-grid-name">{template.name}</h3>
        <div className="course-grid-sub">
          <span className="course-grid-code">{layoutName(d.layout)}</span>
          {courses.length ? (
            <span className="course-grid-published">Used by {plural(courses.length, 'Course')}</span>
          ) : (
            <span className="al-grid-unassigned">No Course</span>
          )}
        </div>
        <div className="course-grid-facts">
          <span>
            <PenLine size={14} />
            <strong>{signers}</strong> {signers === 1 ? 'signature' : 'signatures'}
          </span>
          <span>
            <ListChecks size={14} />
            <strong>
              {done}/{SECTIONS.length}
            </strong>{' '}
            configured
          </span>
        </div>
      </div>
    </div>
  )
}

/** A read-only look at the template's certificate with sample values, in the app's brand popup; Edit Template opens it. */
function CertificatePreviewModal({
  template,
  logos,
  onClose,
  onEdit,
}: {
  template: TenantCertificateTemplate
  logos: Logos
  onClose: () => void
  /** a template the server marks view-only is only looked at */
  onEdit?: () => void
}) {
  const d = useMemo(() => draftOf(template), [template])
  const n = template.usedBy.length
  return (
    <BrandModal
      open
      destroyOnHidden
      width={920}
      onCancel={onClose}
      title={template.name}
      subtitle={`${layoutName(d.layout)} design · ${n ? `used by ${n === 1 ? template.usedBy[0] : `${n} courses`}` : 'no course uses it yet'}`}
      icon={<Award size={20} />}
      footer={
        onEdit ? (
          <div className="d-flex justify-content-end gap-2">
            <Button size="large" onClick={onClose}>
              Close
            </Button>
            <Button size="large" type="primary" icon={<Pencil size={15} />} onClick={onEdit}>
              Edit Template
            </Button>
          </div>
        ) : null
      }
    >
      <div className="kce">
        <SheetPaper data={sheetOf(d, logos)} />
        <p className="cert-sample-note">Sample values are shown for the learner, course, score and certificate number.</p>
      </div>
    </BrandModal>
  )
}
