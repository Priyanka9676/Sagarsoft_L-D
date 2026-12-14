import { useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Button, Input, Segmented, Switch, Tooltip } from 'antd'
import { ArrowLeft, BookOpen, Check, IdCard, ImageIcon, ImagePlus, LayoutTemplate, Loader2, Palette, PenLine, Power, Trash2, Type } from 'lucide-react'
import { createCertificateTemplate, updateCertificateTemplate, uploadCertificateImage, uploadCertificateSignature } from '../../../api/admin'
import type { TenantCertificateTemplate } from '../../../api/types'
import { ConfirmModal } from '../../../components/ui/ConfirmModal'
import { scrollToFirstError } from '../../../components/ui/scrollToError'
import { useNotify } from '../../../hooks/useNotify'
import {
  DEFAULT_INTRO,
  DEFAULT_TITLE,
  SAGARSOFT_LOGO,
  LAYOUTS,
  LIMITS,
  PRESETS,
  SECTIONS,
  completeness,
  draftOf,
  inputOf,
  layoutName,
  pictureUrl,
  sameDraft,
  sheetOf,
  validateCertificate,
  type CertificateDraft,
  type CertificateErrors,
  type SectionId,
} from './certificateForm'
import { logoFileProblem, pictureFileProblem } from './imageChecks'
import { ColorCard, CountedField, Field, Section, SectionTabs, SetupProgress, type SectionState } from './kanvasEditorParts'
import { CertificateStatusModal } from './CertificateStatusModal'
import { AssignedCoursesChip } from './AssignedCourses'
import { SheetPaper } from './SheetPaper'
import { removeSignatureBackground } from './signatureImage'
import { useCertificateLogos } from './useCertificateLogos'
import { certificateSignatureUrl } from '../../../api/self'

/*
 * The certificate template editor, as Kanvas's (kavas_frontend pages/CertificateEditor.tsx): the same sections, checks,
 * uploads, preview and save card, for this tenant's own templates (Admin Panel > Certificate). Keep the two in step.
 */

const SECTION_ICONS: Record<SectionId, ReactNode> = {
  general: <IdCard size={16} />,
  design: <LayoutTemplate size={16} />,
  colors: <Palette size={16} />,
  images: <ImageIcon size={16} />,
  wording: <Type size={16} />,
  signatures: <PenLine size={16} />,
  status: <Power size={16} />,
}

/** Each setting: its section, its name in the "Updated" note and on the save card, and where the certificate shows it (data-hl). */
const SETTINGS = {
  name: { section: 'general', label: 'Name', field: '' },
  layout: { section: 'design', label: 'Design', field: 'layout' },
  primary: { section: 'colors', label: 'Primary Color', field: 'primary' },
  accent: { section: 'colors', label: 'Accent Color', field: 'accent' },
  background: { section: 'colors', label: 'Page Color', field: 'background' },
  logo: { section: 'images', label: 'Logo', field: 'logo' },
  tenantLogo: { section: 'images', label: 'Partner Logo', field: 'tenantlogo' },
  backgroundImage: { section: 'images', label: 'Background Image', field: 'bgimage' },
  titleText: { section: 'wording', label: 'Title', field: 'title' },
  introText: { section: 'wording', label: 'Introductory Text', field: 'intro' },
  showPassScore: { section: 'wording', label: 'Completion Score', field: 'score' },
  sig0: { section: 'signatures', label: 'Signature 1', field: 'sig0' },
  sig1: { section: 'signatures', label: 'Signature 2', field: 'sig1' },
  active: { section: 'status', label: 'Status', field: '' },
} as const satisfies Record<string, { section: SectionId; label: string; field: string }>
type SettingKey = keyof typeof SETTINGS

/** What the draft changes from the saved template, setting by setting (compared as they would be saved). */
function changesBetween(saved: CertificateDraft, draft: CertificateDraft): SettingKey[] {
  const a = inputOf(saved)
  const b = inputOf(draft)
  const same = (x: unknown, y: unknown) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null)
  const pairs: [SettingKey, unknown, unknown][] = [
    ['name', a.name, b.name],
    ['layout', a.layout, b.layout],
    ['primary', a.colors[0], b.colors[0]],
    ['accent', a.colors[1], b.colors[1]],
    ['background', a.colors[2], b.colors[2]],
    ['logo', a.logo, b.logo],
    ['tenantLogo', a.tenantLogo, b.tenantLogo],
    ['backgroundImage', a.backgroundImage, b.backgroundImage],
    ['titleText', a.titleText, b.titleText],
    ['introText', a.introText, b.introText],
    ['showPassScore', a.showPassScore, b.showPassScore],
    ['sig0', a.signatureDetails[0], b.signatureDetails[0]],
    ['sig1', a.signatureDetails[1], b.signatureDetails[1]],
    ['active', a.status, b.status],
  ]
  return pairs.filter(([, x, y]) => !same(x, y)).map(([key]) => key)
}

/** The section a mistake is in (its tab is marked when a save finds it). */
const sectionOfError = (key: keyof CertificateErrors): SectionId =>
  key === 'name'
    ? 'general'
    : key === 'customLogo'
      ? 'images'
      : key === 'titleText' || key === 'introText'
        ? 'wording'
        : key === 'primary' || key === 'accent' || key === 'background'
          ? 'colors'
          : 'signatures'

/** The file picker for a logo offers PNGs only (a dropped file of another type is turned away with a message). */
const LOGO_ACCEPT = '.png,image/png'

export function CertificateEditor(props: EditorProps) {
  return <CertificateEditorForm {...props} />
}

type EditorProps = {
  /** the template being edited (one of the tenant's own); null: a new one */
  initial: TenantCertificateTemplate | null
  /** the other templates' names (a name is unique; the server also refuses one any template has, Kanvas's included) */
  takenNames: string[]
  onBack: () => void
  onSaved: (t: TenantCertificateTemplate) => void
}

function CertificateEditorForm({
  initial,
  takenNames,
  onBack,
  onSaved,
}: EditorProps) {
  const notify = useNotify()
  const logos = useCertificateLogos()
  const template = initial
  const [saved, setSaved] = useState(() => draftOf(initial))
  const [draft, setDraft] = useState(saved)
  const baseline = saved
  const [showErrors, setShowErrors] = useState(false)
  const [saving, setSaving] = useState(false)
  const [tab, setTab] = useState<'all' | SectionId>('all')
  /** Saving with the status turned off: the deactivate popup checks which courses use the template first. */
  const [askDeactivate, setAskDeactivate] = useState(false)
  const [askLeave, setAskLeave] = useState(false)
  const [askDiscard, setAskDiscard] = useState(false)
  const formRef = useRef<HTMLDivElement>(null)

  /** A new or renamed template's name is checked for the characters a name may use; an unchanged saved name is left as it is. */
  const errors = useMemo(
    () => validateCertificate(draft, takenNames, { newName: !template || draft.name.trim() !== saved.name.trim() }),
    [draft, saved.name, template, takenNames],
  )
  const shown = showErrors ? errors : {}
  const dirty = !sameDraft(draft, baseline)
  /** Discard goes back to where the editor started (for a copy: the copied template). */
  const discardable = !sameDraft(draft, saved)
  const complete = completeness(draft, errors)
  const done = Object.values(complete).filter(Boolean).length
  const missing = SECTIONS.filter((sec) => !complete[sec.id])
  /** Each section's mark on its tab: complete, still incomplete, or (once a save found mistakes) has errors. */
  const errorSections = new Set(Object.keys(shown).map((k) => sectionOfError(k as keyof CertificateErrors)))
  const sectionStates = Object.fromEntries(
    SECTIONS.map((sec) => [sec.id, errorSections.has(sec.id) ? 'error' : complete[sec.id] ? 'done' : 'todo']),
  ) as Record<SectionId, SectionState>
  /** An enabled signature still missing its name or designation (it can't be saved like that); the image is optional. */
  const slotIncomplete = (i: number) => {
    const s = draft.slots[i]
    return s.enabled && (!s.name.trim() || !s.title.trim() || !!errors[`sig${i as 0 | 1}Name`] || !!errors[`sig${i as 0 | 1}Title`])
  }
  const usedBy = template?.usedBy ?? []

  // A refresh or closing the tab would lose the edits: let the browser ask first.
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  /** The setting just changed: the certificate lights up where it shows it, and the preview names it for a moment. */
  const [flash, setFlash] = useState<{ field: string; label: string; n: number } | null>(null)
  const light = (key: SettingKey) => {
    const s = SETTINGS[key]
    if (s.field) setFlash((prev) => ({ field: s.field, label: s.label, n: (prev?.n ?? 0) + 1 }))
  }
  useEffect(() => {
    if (!flash) return
    const t = window.setTimeout(() => setFlash(null), 1800)
    return () => window.clearTimeout(t)
  }, [flash])
  /** Every unsaved change: listed on the save card, a dot on its tab, outlined on the certificate until saved or discarded. */
  const changes = useMemo(() => changesBetween(baseline, draft), [baseline, draft])
  const changedFields = useMemo(() => [...new Set(changes.map((k) => SETTINGS[k].field).filter(Boolean))], [changes])
  const changedSections = new Set<SectionId>(changes.map((k) => SETTINGS[k].section))

  const set = <K extends keyof CertificateDraft>(key: K, value: CertificateDraft[K], setting: SettingKey) => {
    setDraft((d) => ({ ...d, [key]: value }))
    light(setting)
  }
  const setSlot = (i: number, patch: Partial<CertificateDraft['slots'][number]>) => {
    setDraft((d) => ({ ...d, slots: d.slots.map((s, j) => (j === i ? { ...s, ...patch } : s)) }))
    light(i === 0 ? 'sig0' : 'sig1')
  }

  // ---- uploads (stored as soon as they are chosen; the template points at them once it is saved)
  const [busy, setBusy] = useState<Record<string, boolean>>({})
  const uploading = Object.values(busy).some(Boolean)
  const withBusy = async (key: string, run: () => Promise<void>, failTitle: string) => {
    setBusy((b) => ({ ...b, [key]: true }))
    try {
      await run()
    } catch (err) {
      notify.error(err, failTitle)
    } finally {
      setBusy((b) => ({ ...b, [key]: false }))
    }
  }
  const uploadPicture = (key: 'customLogo' | 'tenantLogo' | 'backgroundImage', file: File) =>
    withBusy(
      key,
      async () => {
        const problem = key === 'backgroundImage' ? await pictureFileProblem(file) : await logoFileProblem(file)
        if (problem) throw new Error(problem)
        const { image } = await uploadCertificateImage(file)
        set(key, image, key === 'customLogo' ? 'logo' : key)
      },
      key === 'backgroundImage' ? 'Could Not Upload the Image' : 'Could Not Use This Logo',
    )
  const uploadSignature = (i: number, file: File) =>
    withBusy(
      `sig${i}`,
      async () => {
        const problem = await pictureFileProblem(file)
        if (problem) throw new Error(problem)
        const cleaned = await removeSignatureBackground(file)
        if (!cleaned)
          throw new Error(
            'This image does not appear to be a signature. Upload a photo or scan of only the signature, in dark ink on light paper.',
          )
        const { signatureImage } = await uploadCertificateSignature(cleaned)
        setSlot(i, { image: signatureImage })
      },
      'Could Not Upload the Signature',
    )

  // ---- save
  const save = async () => {
    if (saving || uploading) return
    if (Object.keys(errors).length) {
      setShowErrors(true)
      setTab('all') // the first mistake may be in a section that is not open
      scrollToFirstError(formRef.current)
      return
    }
    const input = inputOf(draft)
    if (template === null) {
      setSaving(true)
      try {
        const created = await createCertificateTemplate(input)
        setSaved(draft) // nothing unsaved, so opening the saved template does not warn
        notify.success('Template Created', `${created.name} can now be picked for courses on Create / Edit Course.`)
        onSaved(created)
      } catch (err) {
        notify.error(err, 'Could Not Create the Template')
      } finally {
        setSaving(false)
      }
      return
    }
    // turning a template off goes through the list's Deactivate popup: courses using it block it, else it asks why
    if (saved.active && !draft.active) setAskDeactivate(true)
    else await saveChanges()
  }
  /** Saves an existing template's changes. From the deactivate popup a failure is thrown, so the popup shows it and stays open. */
  const saveChanges = async (reason?: string, fromPopup = false) => {
    if (!template) return
    setSaving(true)
    try {
      // Saved as a new version (new id, same certificateId): courses hold the certificateId and issued certificates the old
      // id, so both stay as they are. The name goes too.
      const next = await updateCertificateTemplate(template.certificateId, { ...inputOf(draft), ...(reason ? { reason } : {}) })
      const d = draftOf(next)
      setSaved(d)
      setDraft(d)
      setShowErrors(false)
      const n = next.usedBy.length
      notify.success('Template Saved', n ? `${n === 1 ? next.usedBy[0] : `${n} courses`} now ${n === 1 ? 'issues' : 'issue'} the new certificate.` : next.name)
      onSaved(next)
    } catch (err) {
      if (fromPopup) throw err
      notify.error(err, 'Could Not Save the Template')
    } finally {
      setSaving(false)
    }
  }

  const sheet = sheetOf(draft, logos)
  return (
    <div className="kce">
      <div className="be-page">
        <div className="mb-2">
          <Button type="link" className="px-0" icon={<ArrowLeft size={14} />} onClick={() => (dirty ? setAskLeave(true) : onBack())}>
            Certificate Templates
          </Button>
        </div>
        <div className="be-hero">
          <div className="be-hero-main">
            <span className="ce-hero-thumb" aria-hidden>
              <SheetPaper data={sheet} size="thumb" />
            </span>
            <div className="be-hero-text">
              <div className="be-title-row">
                <h2 className="be-title font-display">{template ? saved.name : 'New Template'}</h2>
                {template && (
                  <span className={`be-hero-status${draft.active ? '' : ' is-off'}`}>
                    <i aria-hidden />
                    {draft.active ? 'Active' : 'Inactive'}
                  </span>
                )}
              </div>
              <div className="be-meta">
                {!template ? (
                  <span>Design a certificate once (layout, wording and signatures), then pick it for courses on Create / Edit Course.</span>
                ) : usedBy.length ? (
                  <>
                    <span className="be-meta-item">
                      Used by <AssignedCoursesChip names={usedBy} placement="bottomLeft" />
                    </span>
                    <span className="be-meta-dot" aria-hidden />
                    <span className="be-meta-item">Saved changes apply to {usedBy.length === 1 ? 'its' : 'their'} certificates</span>
                  </>
                ) : (
                  <span className="be-meta-item">
                    <BookOpen size={14} />
                    <span className="text-truncate">Not assigned to any course yet. Assign it to a course to start issuing it.</span>
                  </span>
                )}
              </div>
            </div>
            <SetupProgress done={done} total={SECTIONS.length} missing={missing} onOpen={setTab} />
          </div>
          <SectionTabs sections={SECTIONS} icons={SECTION_ICONS} tab={tab} onTab={setTab} changed={changedSections} states={sectionStates} />
        </div>

        <div className="be-grid">
          <div ref={formRef} className="be-form">
            <Section n={1} id="general" tab={tab} title="General Information" desc="How the template is displayed and selected for a course.">
              <Field label="Certificate Template Name" required error={shown.name}>
                <Input
                  value={draft.name}
                  maxLength={LIMITS.name}
                  showCount={!template}
                  placeholder="e.g. Leadership Program Certificate"
                  status={shown.name ? 'error' : undefined}
                  onChange={(e) => set('name', e.target.value, 'name')}
                />
                <p className="be-help">
                  Use 2 to {LIMITS.name} characters: letters, numbers, spaces and - &amp; ( ) . , ' /
                </p>
              </Field>
            </Section>

            <Section n={2} id="design" tab={tab} title="Certificate Design" desc="Define the certificate design shown in the LMS and in the PDF.">
              <div className="ce-layouts" role="radiogroup" aria-label="Certificate Design">
                {LAYOUTS.map((l) => {
                  const active = draft.layout === l.id
                  return (
                    <button
                      key={l.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={`ce-layout${active ? ' is-active' : ''}`}
                      onClick={() => set('layout', l.id, 'layout')}
                    >
                      <span className="ce-layout-thumb">
                        <SheetPaper data={{ ...sheet, design: l.id }} size="thumb" />
                      </span>
                      <span className="ce-layout-body">
                        <strong>
                          {l.name}
                          {active && <Check size={14} strokeWidth={2.75} />}
                        </strong>
                        <span>{l.desc}</span>
                      </span>
                    </button>
                  )
                })}
              </div>
            </Section>

            <Section n={3} id="colors" tab={tab} title="Colors" desc="Select a color or enter a HEX color code for the certificate design.">
              <div className="be-colors">
                <ColorCard label="Primary" role="Border, title, course name" value={draft.primary} onChange={(v) => set('primary', v, 'primary')} />
                <ColorCard
                  label="Accent"
                  role={draft.layout === 'elegant' ? 'Gold frame, name underline' : draft.layout === 'modern' ? 'Name underline' : 'Name underline, text logo'}
                  value={draft.accent}
                  onChange={(v) => set('accent', v, 'accent')}
                />
                <ColorCard label="Page" role="Around the certificate" value={draft.background} onChange={(v) => set('background', v, 'background')} />
              </div>
              <div className="be-palettes">
                <div className="be-palettes-head">
                  <span>Quick Palettes</span>
                  <span className="be-palettes-hint">Sets All Three Colors</span>
                </div>
                <div className="be-palette-grid">
                  {PRESETS.map((p) => {
                    const active = p.colors.join() === [draft.primary, draft.accent, draft.background].map((c) => c.toLowerCase()).join()
                    return (
                      <button
                        key={p.name}
                        type="button"
                        className={`be-palette${active ? ' is-active' : ''}`}
                        aria-pressed={active}
                        aria-label={`${p.name} palette`}
                        onClick={() => {
                          setDraft((d) => ({ ...d, primary: p.colors[0], accent: p.colors[1], background: p.colors[2] }))
                          setFlash((prev) => ({ field: 'background', label: 'Colors', n: (prev?.n ?? 0) + 1 }))
                        }}
                      >
                        <span className="be-palette-strip" aria-hidden>
                          {p.colors.map((c) => (
                            <i key={c} style={{ background: c }} />
                          ))}
                        </span>
                        <span className="be-palette-name">
                          <span className="text-truncate">{p.name}</span>
                          {active && <Check size={13} strokeWidth={2.75} />}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </Section>

            <Section n={4} id="images" tab={tab} title="Logos & Background" desc="Logos must be transparent PNGs. The Sagarsoft logo is displayed in the top-left, and an optional partner logo in the top-right.">
              <div className="ce-logos">
                <div className="ce-logo-slot">
                  <div className="ce-slot-head">
                    <span>
                      <strong>Sagarsoft Logo</strong>
                      <span>Top-left</span>
                    </span>
                    <Segmented
                      size="small"
                      value={draft.logoMode}
                      onChange={(v) => set('logoMode', v as CertificateDraft['logoMode'], 'logo')}
                      options={[
                        { value: 'default', label: 'Default' },
                        { value: 'custom', label: 'Custom' },
                      ]}
                    />
                  </div>
                  {draft.logoMode === 'default' ? (
                    <div className="ce-default-logo">
                      <span className="ce-default-logo-view">
                        <img src={pictureUrl(logos.defaultLogo ?? SAGARSOFT_LOGO)} alt="Company default logo" />
                      </span>
                      <div className="ce-default-logo-foot">
                        <div className="min-w-0">
                          <div className="be-asset-label">{logos.defaultLogo ? 'Company Default Logo' : 'Sagarsoft Logo'}</div>
                          <div className="be-asset-spec">Set by Sagarsoft. This logo is shared, so changes apply to every template that uses it.</div>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <ImageDrop
                      kind="logo"
                      label="Own Logo"
                      spec="Transparent PNG only, up to 5 MB."
                      src={draft.customLogo ? pictureUrl(draft.customLogo) : null}
                      busy={!!busy.customLogo}
                      error={shown.customLogo}
                      onFile={(f) => void uploadPicture('customLogo', f)}
                      onRemove={() => set('customLogo', null, 'logo')}
                    />
                  )}
                </div>
                <div className="ce-logo-slot">
                  <div className="ce-slot-head">
                    <span>
                      <strong>Partner Logo</strong>
                      <span>Top-right</span>
                    </span>
                  </div>
                  <ImageDrop
                    kind="logo"
                    label="Partner Logo"
                    optional
                    spec="Transparent PNG only. If no partner logo is uploaded, no logo is shown top-right."
                    emptyText="No partner logo"
                    src={draft.tenantLogo ? pictureUrl(draft.tenantLogo) : null}
                    busy={!!busy.tenantLogo}
                    onFile={(f) => void uploadPicture('tenantLogo', f)}
                    onRemove={() => set('tenantLogo', null, 'tenantLogo')}
                  />
                </div>
              </div>
              <div className="ce-background">
                <ImageDrop
                  kind="picture"
                  label="Background Image"
                  optional
                  spec="Supported formats: PNG, JPG, GIF, and WebP. The image fills the certificate background. Maximum file size: 5 MB."
                  src={draft.backgroundImage ? pictureUrl(draft.backgroundImage) : null}
                  busy={!!busy.backgroundImage}
                  onFile={(f) => void uploadPicture('backgroundImage', f)}
                  onRemove={() => set('backgroundImage', null, 'backgroundImage')}
                />
              </div>
            </Section>

            <Section n={5} id="wording" tab={tab} title="Wording" desc="Configure the text displayed around the learner's name and course.">
              <div className="d-flex flex-column gap-3">
                <CountedField label="Title" count={draft.titleText.trim().length} max={LIMITS.titleText} error={shown.titleText}>
                  <Input
                    value={draft.titleText}
                    maxLength={LIMITS.titleText}
                    placeholder={DEFAULT_TITLE}
                    status={shown.titleText ? 'error' : undefined}
                    onChange={(e) => set('titleText', e.target.value, 'titleText')}
                  />
                </CountedField>
                <CountedField label="Introductory Text" count={draft.introText.trim().length} max={LIMITS.introText} error={shown.introText}>
                  <Input
                    value={draft.introText}
                    maxLength={LIMITS.introText}
                    placeholder={DEFAULT_INTRO}
                    status={shown.introText ? 'error' : undefined}
                    onChange={(e) => set('introText', e.target.value, 'introText')}
                  />
                  <p className="be-help">Displayed above the learner's name.</p>
                </CountedField>
                <label className="be-status">
                  <Switch checked={draft.showPassScore} onChange={(v) => set('showPassScore', v, 'showPassScore')} />
                  <span>
                    <strong>Show Completion Score</strong>
                    <span>Displays the learner's score below the course name, e.g. “with a score of 92%”.</span>
                  </span>
                </label>
              </div>
            </Section>

            <Section n={6} id="signatures" tab={tab} title="Signatures" desc="Add up to two people who can sign the certificate.">
              {shown.signatures && (
                <div data-field-error className="brand-error mb-2">
                  {shown.signatures}
                </div>
              )}
              <div className="ce-signs">
                {draft.slots.map((slot, i) => {
                  const n = i as 0 | 1
                  return (
                    <div key={i} className={`ce-sign${slot.enabled ? ' is-on' : ''}`}>
                      <div className="ce-sign-head">
                        <span>
                        Signature {i + 1} – {i === 0 ? 'Primary' : 'Secondary'} Signatory
                        {slotIncomplete(i) && <span className="ce-sign-incomplete">Incomplete</span>}
                      </span>
                        {/* the primary signatory is always on (name and designation required); only the secondary can be turned off */}
                        {i > 0 && (
                          <Switch size="small" checked={slot.enabled} onChange={(v) => setSlot(i, { enabled: v })} aria-label={`Show signature ${i + 1}`} />
                        )}
                      </div>
                      {slot.enabled ? (
                        <div className="ce-sign-body">
                          <ImageDrop
                            kind="sign"
                            label="Signature Image"
                            optional
                            spec="Upload a photo or scan of a handwritten signature on plain paper. The background is removed automatically. With an image, the certificate shows it above a signature line."
                            src={slot.image ? certificateSignatureUrl(slot.image) : null}
                            busy={!!busy[`sig${i}`]}
                            busyText="Removing the background…"
                            error={shown[`sig${n}Image`]}
                            onFile={(f) => void uploadSignature(i, f)}
                            onRemove={() => setSlot(i, { image: null })}
                          />
                          <CountedField label="Signatory Name" required count={slot.name.trim().length} max={LIMITS.signName} error={shown[`sig${n}Name`]}>
                            <Input
                              value={slot.name}
                              maxLength={LIMITS.signName}
                              placeholder="e.g. Asha Rao"
                              status={shown[`sig${n}Name`] ? 'error' : undefined}
                              onChange={(e) => setSlot(i, { name: e.target.value })}
                            />
                          </CountedField>
                          <CountedField label="Designation" required count={slot.title.trim().length} max={LIMITS.signTitle} error={shown[`sig${n}Title`]}>
                            <Input
                              value={slot.title}
                              maxLength={LIMITS.signTitle}
                              placeholder="e.g. Academic Director"
                              status={shown[`sig${n}Title`] ? 'error' : undefined}
                              onChange={(e) => setSlot(i, { title: e.target.value })}
                            />
                            <p className="be-help">Enter the signatory's job title or designation.</p>
                          </CountedField>
                        </div>
                      ) : (
                        <div className="ce-sign-off">Hidden on the certificate. Turn it on to add a signatory.</div>
                      )}
                    </div>
                  )
                })}
              </div>
            </Section>

            <Section n={7} id="status" tab={tab} title="Status" desc="Controls whether this template can be picked for courses.">
              <label className="be-status">
                <Switch checked={draft.active} onChange={(v) => set('active', v, 'active')} />
                <span>
                  <strong>{draft.active ? 'Active' : 'Inactive'}</strong>
                  <span>
                    {draft.active
                      ? 'This template can be selected when creating or editing a course.'
                      : `This template is hidden from course setup.${usedBy.length ? ' Courses already using it continue to issue it.' : ''}`}
                  </span>
                </span>
              </label>
            </Section>
          </div>

          <aside className="be-aside">
            <div className={`be-savecard${dirty ? ' is-dirty' : ''}`}>
              <span className="be-savecard-state">
                {!template ? (
                  missing.length ? (
                    <>
                      <i aria-hidden /> {missing.length} {missing.length === 1 ? 'section' : 'sections'} left to complete
                    </>
                  ) : (
                    <>
                      <Check size={14} strokeWidth={2.5} /> Ready to Create
                    </>
                  )
                ) : dirty ? (
                  <>
                    <i aria-hidden /> {changes.length > 0 ? `${changes.length} unsaved ${changes.length === 1 ? 'change' : 'changes'}` : 'Unsaved changes'}
                  </>
                ) : (
                  <>
                    <Check size={14} strokeWidth={2.5} /> All Changes Saved
                  </>
                )}
              </span>
              <div className="d-flex align-items-center gap-2">
                <Button disabled={!discardable || saving} onClick={() => setAskDiscard(true)}>
                  Discard
                </Button>
                {/* a new template can always be tried: Create points out what is still missing */}
                <Button type="primary" loading={saving} disabled={(!!template && !dirty) || uploading} onClick={() => void save()}>
                  {template ? 'Save Template' : 'Create Template'}
                </Button>
              </div>
              {!template && missing.length > 0 && (
                <span className="be-setup-todo be-savecard-todo">
                  Required to create:{' '}
                  {missing.map((sec, i) => (
                    <span key={sec.id}>
                      {i > 0 && ', '}
                      <button type="button" onClick={() => setTab(sec.id)}>
                        {sec.label}
                      </button>
                    </span>
                  ))}
                </span>
              )}
              {template && dirty && changes.length > 0 && (
                <div className="be-changes" aria-label="Unsaved Changes">
                  {changes.map((key) => (
                    <Tooltip key={key} title={SETTINGS[key].field ? 'Show on the Certificate' : 'Open Section'}>
                      <button
                        type="button"
                        className="be-change"
                        onClick={() => {
                          setTab(SETTINGS[key].section)
                          light(key)
                        }}
                      >
                        {SETTINGS[key].label}
                      </button>
                    </Tooltip>
                  ))}
                </div>
              )}
            </div>
            <div className="be-preview">
              <div className="be-preview-head">
                <span className="be-live">
                  <i aria-hidden />
                  Live Preview
                  {flash && (
                    <span key={flash.n} className="be-updated" role="status">
                      Updated · {flash.label}
                    </span>
                  )}
                </span>
                <span className="ce-preview-design">{layoutName(draft.layout)}</span>
              </div>
              <div className="be-preview-stage">
                <SheetPaper data={sheet} flash={flash} changed={changedFields} />
              </div>
              <div className="be-preview-foot">
                <div className="d-flex align-items-center gap-2 flex-wrap">
                  {(
                    [
                      ['Primary', draft.primary],
                      ['Accent', draft.accent],
                      ['Page', draft.background],
                    ] as const
                  ).map(([name, c]) => (
                    <span key={name} className="be-hex" title={`${name} color`}>
                      <i style={{ background: c }} />
                      <span className="be-hex-name">{name}</span>
                      {c.toUpperCase()}
                    </span>
                  ))}
                </div>
                <span className={`be-state${draft.active ? '' : ' is-off'}`}>{draft.active ? 'Active' : 'Inactive'}</span>
              </div>
            </div>
            <p className="be-preview-note">Sample learner, course and score. Learners get this design on screen and in the PDF.</p>
          </aside>
        </div>
      </div>

      <ConfirmModal
        open={askDiscard}
        title="Discard unsaved changes?"
        okText="Discard Changes"
        danger
        onCancel={() => setAskDiscard(false)}
        onConfirm={() => {
          setDraft(saved)
          setShowErrors(false)
          setAskDiscard(false)
        }}
      >
        <p className="mb-0">
          {template ? 'Your changes since the last save will be lost.' : 'Everything entered for this new certificate template will be cleared.'}
        </p>
      </ConfirmModal>
      <ConfirmModal open={askLeave} title="Leave without saving?" okText="Leave" danger onCancel={() => setAskLeave(false)} onConfirm={onBack}>
        <p className="mb-0">Your changes to this template haven't been saved. They are lost if you go back to the list.</p>
      </ConfirmModal>
      {askDeactivate && template && (
        <CertificateStatusModal
          template={{ ...template, status: 'Active' }}
          logos={logos}
          onClose={() => setAskDeactivate(false)}
          onConfirm={(reason) => saveChanges(reason, true)}
        />
      )}
    </div>
  )
}

/** One image as a tile (Kanvas's editor look): drop a file on it, click it, or use Upload / Replace. */
function ImageDrop({
  kind,
  label,
  spec,
  src,
  optional,
  required,
  busy,
  busyText,
  error,
  emptyText,
  onFile,
  onRemove,
}: {
  kind: 'logo' | 'picture' | 'sign'
  label: string
  spec: string
  src: string | null
  optional?: boolean
  required?: boolean
  busy: boolean
  busyText?: string
  error?: string
  /** what an empty tile says instead of "Drag and drop or click to upload" */
  emptyText?: string
  onFile: (file: File) => void
  onRemove: () => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const browse = () => ref.current?.click()
  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setOver(false)
    const file = e.dataTransfer.files[0]
    if (file && !busy) onFile(file)
  }
  return (
    <div>
      <div
        className={`be-asset ${kind === 'picture' ? 'is-picture' : 'is-logo'}${kind === 'sign' ? ' ce-sign-image' : ''}${over ? ' is-over' : ''}${src ? '' : ' is-empty'}`}
        onDragOver={(e) => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <input
          ref={ref}
          type="file"
          accept={kind === 'logo' ? LOGO_ACCEPT : '.png,.jpg,.jpeg,.gif,.webp'}
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = '' // the same file may be picked again
            if (file) onFile(file)
          }}
        />
        <div className="be-asset-view">
          <button type="button" className="be-asset-hit" onClick={browse} disabled={busy} aria-label={`${src ? 'Replace' : 'Upload'} ${label.toLowerCase()}`}>
            {src ? (
              <img src={src} alt="" />
            ) : (
              <span className="be-asset-empty">
                <ImagePlus size={20} />
                <span>{over ? 'Drop to upload' : (emptyText ?? 'Drag and drop or click to upload')}</span>
              </span>
            )}
          </button>
          {src && !busy && (
            <span className="be-asset-tools">
              <Tooltip title="Remove">
                <button type="button" className="is-danger" onClick={onRemove} aria-label={`Remove ${label.toLowerCase()}`}>
                  <Trash2 size={13} />
                </button>
              </Tooltip>
            </span>
          )}
          {busy && (
            <span className="be-asset-busy" role="status" aria-label="Uploading">
              {busyText ? <span className="ce-sign-busy">{busyText}</span> : <Loader2 size={20} className="spin" />}
            </span>
          )}
        </div>
        <div className="be-asset-foot">
          <div className="min-w-0">
            <div className="be-asset-label">
              {label}
              {required && <span style={{ color: 'var(--tone-dc2626)', marginLeft: 2 }}>*</span>}
              {optional && (
                <span className="fw-normal ms-1" style={{ fontSize: 12, color: 'var(--shell-text-500)' }}>
                  (Optional)
                </span>
              )}
            </div>
            <div className="be-asset-spec">{spec}</div>
          </div>
          <Button size="small" className="be-asset-btn" onClick={browse} disabled={busy}>
            {src ? 'Replace' : 'Upload'}
          </Button>
        </div>
      </div>
      {error && (
        <div data-field-error className="brand-error">
          {error}
        </div>
      )}
    </div>
  )
}
