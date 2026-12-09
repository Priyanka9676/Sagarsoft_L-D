import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Button, Tooltip } from 'antd'
import {
  AlignLeft,
  Building2,
  ChevronDown,
  ChevronRight,
  CircleOff,
  Eye,
  Globe,
  Info,
  LayoutGrid,
  LayoutTemplate,
  List,
  ListChecks,
  Mail,
  Palette,
  PanelsTopLeft,
  Pencil,
  Sparkles,
  SquareDashed,
  Type,
} from 'lucide-react'
import { useAuth } from '../../auth/AuthContext'
import { useBrandOrNull, useBrandReload } from '../../brand/BrandContext'
import { BrandModal } from '../../components/ui/BrandModal'
import { IconButton } from '../../components/ui/IconButton'
import { BrandEditor } from './branding/BrandEditor'
import { BrandPreview, BrandThumbnail, type PreviewView } from './branding/BrandPreview'
import { SECTIONS, TEMPLATE_NAMES, completeness, validateBrand } from './branding/brandForm'
import { draftOf, type BrandDraft } from './branding/previewModel'
import { useWorkingImage } from './tryoutParts'
import './certificate/kanvasEditor.css'
import './adminList.css'
import './branding/BrandingTab.css'

type Template = BrandDraft['loginPage']['template']
type View = 'grid' | 'list'

/** Each login page template's group, as on Kanvas's Branding list: its line, accent colour and icon. */
const GROUPS: Record<Template, { blurb: string; color: string; bg: string; icon: ReactNode }> = {
  classic: { blurb: 'A brand panel with the headline beside the sign-in card.', color: 'var(--shell-primary)', bg: 'var(--shell-tint-200)', icon: <PanelsTopLeft size={18} /> },
  bold: { blurb: 'A big headline on the accent color and a cut-corner sign-in card.', color: 'var(--tone-d97706)', bg: 'var(--tone-fef3e2)', icon: <Sparkles size={18} /> },
  centered: { blurb: 'A see-through panel over a full-page background.', color: 'var(--tone-0f766e)', bg: 'var(--tone-e0f5f2)', icon: <SquareDashed size={18} /> },
}

/** The same name, spaces and case aside ("Brand  Three" is "Brand Three"). */
const sameName = (a: string, b: string) => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase()
/** The short name, when it says something the brand name doesn't. */
const shortOf = (d: BrandDraft, name: string) => (d.shortName.trim() && !sameName(d.shortName, name) ? d.shortName.trim() : null)

/** How many of the editor's sections the brand has filled in. */
const setupOf = (d: BrandDraft) => Object.values(completeness(d, validateBrand(d))).filter(Boolean).length

/** What the brand's rows and cards need: the brand as drawn, and where it is used. */
type Shown = { d: BrandDraft; tenantName: string; domain: string }

/**
 * Admin Panel > Branding, laid out as Kanvas's Branding list: the group of the login page template this tenant's brand
 * uses, with the brand as a card or a row. Preview opens it in a popup (the login page and the workspace); Edit Brand
 * (`?brand=edit`) opens its editor, with a live preview.
 */
export default function BrandingTab() {
  const brand = useBrandOrNull()
  const reloadBrand = useBrandReload()
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const fromBrand = useMemo(() => draftOf(brand), [brand])
  // a brand picture whose file is gone is left out (no broken-image icon)
  const logo = useWorkingImage(fromBrand.logoUrl)
  const favicon = useWorkingImage(fromBrand.faviconUrl)
  const hero = useWorkingImage(fromBrand.loginHeroImageUrl)
  const shown: Shown = {
    d: { ...fromBrand, logoUrl: logo, faviconUrl: favicon, loginHeroImageUrl: hero },
    tenantName: user?.tenant.name ?? brand?.tenantName ?? (fromBrand.displayName || 'Your organization'),
    domain: window.location.host,
  }
  const template = fromBrand.loginPage.template
  const group = GROUPS[template]

  const [view, setView] = useState<View>('grid')
  const [closed, setClosed] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const editing = params.get('brand') === 'edit'
  const edit = (on: boolean) => {
    setPreviewing(false)
    setParams(
      (p) => {
        const next = new URLSearchParams(p)
        if (on) next.set('brand', 'edit')
        else next.delete('brand')
        return next
      },
      { replace: !on },
    )
  }

  if (editing) return <BrandEditor initial={fromBrand} tenantName={shown.tenantName} domain={shown.domain} onBack={() => edit(false)} onSaved={reloadBrand} />

  const toggleGroup = () => setClosed((c) => !c)
  return (
    <div className="bt-list">
      <div className="al-head">
        <p className="bt-notice">
          <Info size={16} aria-hidden="true" />
          <span>The look of your login page and workspace. Preview it, or edit it and save.</span>
        </p>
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

      <section className="course-group flex-shrink-0" style={{ ['--accent' as string]: group.color, ['--accent-bg' as string]: group.bg } as CSSProperties}>
        <div
          role="button"
          tabIndex={0}
          aria-expanded={!closed}
          className="course-group-header d-flex align-items-center justify-content-between"
          onClick={toggleGroup}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              toggleGroup()
            }
          }}
        >
          <div className="d-flex align-items-center gap-3 min-w-0">
            <span className="course-group-icon">{group.icon}</span>
            <div className="min-w-0">
              <h2 className="course-group-title mb-0">{TEMPLATE_NAMES[template]} login page</h2>
              <div className="course-group-blurb">{group.blurb}</div>
            </div>
          </div>
          <div className="d-flex align-items-center gap-3 flex-shrink-0">
            <span className="course-group-count">1 brand</span>
            <span className="course-group-chevron">{closed ? <ChevronRight size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}</span>
          </div>
        </div>
        {closed ? null : view === 'grid' ? (
          <div className="course-grid p-3">
            <BrandCard {...shown} onPreview={() => setPreviewing(true)} onEdit={() => edit(true)} />
          </div>
        ) : (
          <div className="d-flex flex-column px-2 pb-2">
            <BrandRow {...shown} expanded={expanded} onToggle={() => setExpanded((x) => !x)} onPreview={() => setPreviewing(true)} onEdit={() => edit(true)} />
          </div>
        )}
      </section>

      {previewing && <BrandPreviewModal {...shown} onClose={() => setPreviewing(false)} onEdit={() => edit(true)} />}
    </div>
  )
}

/** The brand as a Kanvas Branding card (the LMS course card look): its login page, name and facts. */
function BrandCard({ d, tenantName, onPreview, onEdit }: Shown & { onPreview: () => void; onEdit: () => void }) {
  const name = d.displayName || tenantName
  const short = shortOf(d, name)
  const done = setupOf(d)
  return (
    <div className="course-grid-card h-100 d-flex flex-column">
      <div
        className="al-grid-cover position-relative"
        role="button"
        tabIndex={0}
        aria-label="Preview Brand"
        onClick={onPreview}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onPreview()
          }
        }}
      >
        <BrandThumbnail d={d} tenantName={tenantName} />
        <span className="course-grid-cover-hover" aria-hidden="true">
          <Eye size={16} /> Preview brand
        </span>
        <span className="course-grid-quick" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <span className="course-grid-quick-slot" title="Edit Brand">
            <button type="button" aria-label="Edit Brand" onClick={onEdit}>
              <Pencil size={14} />
            </button>
          </span>
        </span>
        <span className="course-grid-status is-active">
          <span className="dot" />
          Active
        </span>
      </div>
      <div className="course-grid-body">
        <h3 className="course-grid-name">{name}</h3>
        <div className="course-grid-sub">
          {short && <span className="course-grid-code">{short}</span>}
          <span className="course-grid-published">Your Brand</span>
        </div>
        <div className="course-grid-facts">
          <span>
            <LayoutTemplate size={14} />
            <strong>{TEMPLATE_NAMES[d.loginPage.template]}</strong> login page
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

/** The brand as a Kanvas Branding row (the LMS course row look); it opens into its details. */
function BrandRow({
  d,
  tenantName,
  domain,
  expanded,
  onToggle,
  onPreview,
  onEdit,
}: Shown & { expanded: boolean; onToggle: () => void; onPreview: () => void; onEdit: () => void }) {
  const name = d.displayName || tenantName
  const short = shortOf(d, name)
  const done = setupOf(d)
  return (
    <div className={`course-row-wrap${expanded ? ' is-open' : ''}`}>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        aria-label={name}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onToggle()
          }
        }}
        className="course-row d-flex align-items-center gap-3"
      >
        <span className="al-row-cover">
          <BrandThumbnail d={d} tenantName={tenantName} />
        </span>
        <div className="flex-grow-1 min-w-0">
          <div className="course-row-title text-truncate">{name}</div>
          <div className="course-row-meta">
            {short && <span className="course-row-code">{short}</span>}
            <span className="course-row-stat">
              <Building2 size={13} aria-hidden="true" /> {tenantName}
            </span>
            <span className="course-row-stat">
              <Globe size={13} aria-hidden="true" /> {domain}
            </span>
            <span className={`course-row-stat${done === SECTIONS.length ? ' al-stat-done' : ''}`}>
              <ListChecks size={13} aria-hidden="true" />
              {done === SECTIONS.length ? 'Configuration complete' : `${done} of ${SECTIONS.length} sections configured`}
            </span>
          </div>
        </div>
        <span className="course-status-pill is-active">
          <span className="dot" />
          Active
        </span>
        <div className="course-row-actions d-flex align-items-center gap-1 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
          <IconButton icon={<Pencil size={14} />} title="Edit Brand" tone="blue" onClick={onEdit} />
          <IconButton icon={<Eye size={14} />} title="Preview Brand" tone="purple" onClick={onPreview} />
        </div>
        <span className="course-row-chevron" aria-hidden="true">
          <ChevronDown size={16} />
        </span>
      </div>
      {expanded && <BrandDetail d={d} tenantName={tenantName} domain={domain} onPreview={onPreview} />}
    </div>
  )
}

/** An opened row: the login page, its text, and a details column (as Kanvas's brand details). */
function BrandDetail({ d, tenantName, domain, onPreview }: Shown & { onPreview: () => void }) {
  const page = d.loginPage
  const done = setupOf(d)
  const missing = SECTIONS.filter((s) => !completeness(d, validateBrand(d))[s.id])
  const card = page.template === 'centered' || page.cardPosition === 'center' ? 'In the center' : `On the ${page.cardPosition ?? 'right'}`
  const facts: { icon: ReactNode; label: string; value: ReactNode }[] = [
    { icon: <LayoutTemplate size={15} />, label: 'Login Page', value: TEMPLATE_NAMES[page.template] },
    { icon: <PanelsTopLeft size={15} />, label: 'Sign-in Card', value: card },
    {
      icon: <Palette size={15} />,
      label: 'Colors',
      value: (
        <span className="al-swatches">
          {[
            ['Primary', d.primaryColor],
            ['Secondary', d.secondaryColor],
            ['Accent', d.accentColor ?? d.primaryColor],
          ].map(([role, hex]) => (
            <Tooltip key={role} title={`${role} · ${hex.toUpperCase()}`}>
              <i style={{ background: hex }} />
            </Tooltip>
          ))}
        </span>
      ),
    },
    { icon: <Mail size={15} />, label: 'Support', value: <span className="al-fact-text text-truncate">{d.supportEmail.trim() || 'Not set'}</span> },
    { icon: <ListChecks size={15} />, label: 'Configuration', value: done === SECTIONS.length ? 'Complete' : `${done} of ${SECTIONS.length}` },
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
      <div className="crd-main">
        <div>
          <div className="al-detail-preview">
            <BrandThumbnail d={d} tenantName={tenantName} />
          </div>
          <div className="al-detail-caption">
            <span>The login page your learners see at {domain}. Preview it to see the workspace too.</span>
            <Button size="small" icon={<Eye size={14} />} onClick={onPreview}>
              Preview Brand
            </Button>
          </div>
        </div>
        <div className="crd-block">
          <div className="crd-h-row">
            <h4 className="crd-h">Login Page Text</h4>
          </div>
          <ol className="crd-list">
            <li className="crd-item">
              <span className="crd-icon">
                <Type size={14} />
              </span>
              <span className="crd-title">{d.loginHeadline.trim() || 'Default Headline'}</span>
              <span className="crd-type">Headline</span>
            </li>
            <li className="crd-item">
              <span className="crd-icon">
                <AlignLeft size={14} />
              </span>
              <span className="crd-title">{d.loginTagline.trim() || 'Default Description'}</span>
              <span className="crd-type">Description</span>
            </li>
          </ol>
        </div>
      </div>
      <aside className="crd-aside">
        <h4 className="crd-h">Brand Details</h4>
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

/** A read-only look at the brand in a popup, as Kanvas's: its login page and workspace, and Edit Brand to open the editor. */
function BrandPreviewModal({ d, tenantName, domain, onClose, onEdit }: Shown & { onClose: () => void; onEdit: () => void }) {
  const [view, setView] = useState<PreviewView>('signin')
  return (
    <BrandModal
      open
      destroyOnHidden
      width={1040}
      onCancel={onClose}
      title={d.displayName || tenantName}
      subtitle={`Brand preview · ${TEMPLATE_NAMES[d.loginPage.template]} login page · ${tenantName}`}
      icon={<Palette size={20} />}
      styles={{ body: { padding: 24, maxHeight: 'calc(100vh - 170px)', overflowY: 'auto' } }}
      footer={
        <div className="d-flex justify-content-end gap-2">
          <Button size="large" onClick={onClose}>
            Close
          </Button>
          <Button size="large" type="primary" icon={<Pencil size={15} />} onClick={onEdit}>
            Edit Brand
          </Button>
        </div>
      }
    >
      <BrandPreview d={d} tenantName={tenantName} domain={domain} view={view} onViewChange={setView} />
    </BrandModal>
  )
}
