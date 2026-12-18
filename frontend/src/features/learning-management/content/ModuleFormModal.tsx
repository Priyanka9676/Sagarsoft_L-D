import { useMemo, useRef, useState, type ReactNode } from 'react'
import { Button, Form, Input, Segmented, Upload } from 'antd'
import { Select } from '../../../components/ui/Select'
import { BrandModal } from '../../../components/ui/BrandModal'
import { scrollToFirstError } from '../../../components/ui/scrollToError'
import { FieldLabel as L } from '../../../components/ui/FieldLabel'
import { FormSection } from './CourseFormLayout'
import { CheckCircle2, FileArchive, FileText, FileUp, Film, ImagePlus, Loader2, Trash2, UploadCloud, X } from 'lucide-react'
import { createModule, updateModule, uploadModuleMedia, uploadScorm } from '../../../api/authoring'
import { ApiError } from '../../../api/client'
import type { CourseDetail, ModuleType, ScormUpload, TenantModuleInput, TenantModuleUpdate } from '../../../api/types'
import { RichTextEditor } from '../../../components/ui/RichTextEditor'
import { absoluteUrl } from '../../../config/env'
import { useNotify } from '../../../hooks/useNotify'
import {
  MEDIA_MAX_MB, MODULE_TITLE_MAX, mediaAccept, normalizeDuration, validateModuleContent, validateModuleDuration, validateModuleFile,
  validateModuleTitle, validateOrder, validateVideoLink,
} from './moduleValidation'
import { isDirectVideoUrl, toEmbedUrl } from '../../../components/ui/embedUrl'
import { DISPLAY_SIZES, displaySizeMarker, parseDisplaySize, parseVideoUrl, videoUrlMarker } from './displaySize'
import { isNotFound } from './useContentCourses'

export type CourseModule = CourseDetail['modules'][number]

const TYPES: { value: ModuleType; label: string }[] = [
  { value: 'text', label: 'Text' },
  { value: 'image', label: 'Image' },
  { value: 'video', label: 'Video' },
  { value: 'document', label: 'Document' },
  { value: 'hybrid', label: 'Hybrid' },
  { value: 'scorm', label: 'SCORM' },
]
// Types with a file picker. A hybrid module embeds its pictures and videos in the content instead (the editor's Insert menu);
// an attachment it already has is kept untouched.
const MEDIA_TYPES: ModuleType[] = ['image', 'video', 'document']

/** The module's attachment: null = none; `existing` = the file the module already has (kept when nothing is sent). */
interface MediaValue { name: string | null; label: string; existing: boolean; url?: string | null }
/** The module's SCORM package: null = none; `existing` = the package it already has. */
type ScormValue = { existing: true } | { existing: false; packageId: string; title: string; version: string; fileCount: number; fileName: string }

interface Values {
  title: string
  type: ModuleType
  order: string
  duration: string
  status: 'Active' | 'Inactive'
  content: string
  media: MediaValue | null
  scormPackage: ScormValue | null
  /** how a video module gets its video: only that input is shown and saved */
  videoSource: 'file' | 'link'
  videoUrl: string
  displaySize: number
}

/** After a failed save, bring the first invalid field into view and focus it - the platform's behaviour. */
const showFirstError = () => scrollToFirstError(document.activeElement?.closest<HTMLElement>('.ant-modal-body') ?? document.querySelector<HTMLElement>('.ant-modal.brand-modal .ant-modal-body'))

const reject = (message: string | null) => (message ? Promise.reject(new Error(message)) : Promise.resolve())
const durationText = (d: CourseModule['duration']) => (d == null ? '' : String(d).replace(/\s*min(s|utes)?$/i, ''))

const initialOf = (module: CourseModule | undefined, nextOrder: number): Values => ({
  title: module?.title ?? '',
  type: (module?.type as ModuleType | undefined) ?? 'text',
  order: String(module?.order ?? nextOrder),
  duration: durationText(module?.duration),
  status: module?.status ?? 'Active',
  // an image / video module's content only holds the markers below, never text for the editor
  content: module && (module.type === 'text' || module.type === 'hybrid') ? module.content ?? '' : '',
  media: module?.mediaUrl ? { name: null, label: 'Current File', existing: true, url: absoluteUrl(module.mediaUrl) } : null,
  scormPackage: module?.type === 'scorm' && (module.hasScorm || module.scormPackageId) ? { existing: true } : null,
  videoSource: !module?.mediaUrl && parseVideoUrl(module?.content) ? 'link' : 'file',
  videoUrl: parseVideoUrl(module?.content),
  displaySize: parseDisplaySize(module?.content),
})

const isPlayableLink = (url: string) => !!toEmbedUrl(url) || isDirectVideoUrl(url)

/** Hybrid content embeds its pictures and videos: each file is uploaded and the editor gets the URL it is served from. */
const uploadForEditor = async (file: File, kind: 'image' | 'video' | 'document') =>
  absoluteUrl(`/course-modules/media/${(await uploadModuleMedia(file, kind)).media}`) ?? ''

/** The attachment picker of image / video / document / hybrid modules. Uploads at once on pick; the file name is the value. */
function MediaInput({ type, value, onChange, onBusyChange }: { type: ModuleType; value?: MediaValue | null; onChange?: (v: MediaValue | null) => void; onBusyChange: (b: boolean) => void }) {
  const notify = useNotify()
  const input = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [problem, setProblem] = useState('')
  const [drag, setDrag] = useState(false)

  const pick = async (file: File | undefined) => {
    if (!file) return
    setProblem('')
    const bad = await validateModuleFile(file, type)
    if (bad) { setProblem(bad); return }
    setUploading(true)
    onBusyChange(true)
    try {
      const { media } = await uploadModuleMedia(file, type)
      onChange?.({ name: media, label: file.name, existing: false, url: absoluteUrl(`/course-modules/media/${media}`) })
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'The upload failed.')
      if (!(e instanceof ApiError && e.status === 422)) notify.error(e)
    } finally {
      setUploading(false)
      onBusyChange(false)
      if (input.current) input.current.value = ''
    }
  }

  const icon: ReactNode = type === 'video' ? <Film size={28} className="media-drop-icon" aria-hidden="true" /> : type === 'image' ? <ImagePlus size={28} className="media-drop-icon" aria-hidden="true" /> : <FileUp size={28} className="media-drop-icon" aria-hidden="true" />
  const noun = type === 'image' ? 'an image' : type === 'video' ? 'a video' : type === 'document' ? 'a document' : 'a file'
  return (
    <>
      <div
        className={`media-drop${drag ? ' is-over' : ''}${value ? ' has-file' : ''}`}
        role="button"
        tabIndex={0}
        aria-label={`Choose ${noun}`}
        onClick={() => !uploading && input.current?.click()}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click() } }}
        onDragOver={(e) => { e.preventDefault(); setDrag(true) }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); void pick(e.dataTransfer.files?.[0]) }}
      >
        {uploading ? (
          <>
            <Loader2 size={26} className="spin media-drop-icon" aria-hidden="true" />
            <div className="media-drop-title">Uploading…</div>
          </>
        ) : value ? (
          <div className="media-drop-file" onClick={(e) => e.stopPropagation()}>
            {type === 'image' && value.url ? (
              <img src={value.url} alt="Attachment preview" className="media-drop-preview" />
            ) : type === 'video' && value.url ? (
              <video src={value.url} controls className="media-drop-preview" />
            ) : (
              <FileUp size={30} className="media-drop-icon" aria-hidden="true" />
            )}
            <div className="media-drop-meta">
              <div className="media-drop-title text-truncate">{value.label}</div>
              <div className="media-drop-hint">Click the box to replace it, or drop another file.</div>
            </div>
            <Button type="text" danger icon={<X size={15} />} aria-label="Remove File" onClick={() => onChange?.(null)}>Remove</Button>
          </div>
        ) : (
          <>
            {icon}
            <div className="media-drop-title">Click to Choose {noun}, or drag it here</div>
          </>
        )}
      </div>
      <input ref={input} type="file" accept={mediaAccept(type)} className="d-none" aria-label="Module File" onChange={(e) => void pick(e.target.files?.[0])} />
      {problem && <div data-field-error style={{ fontSize: 12, lineHeight: '16px', color: 'var(--tone-dc2626)', marginTop: 6 }}>{problem}</div>}
    </>
  )
}

/** The SCORM ZIP picker: the package is read on the server at once and shown (title, version, file count). */
function ScormInput({ value, onChange, onBusyChange }: { value?: ScormValue | null; onChange?: (v: ScormValue | null) => void; onBusyChange: (b: boolean) => void }) {
  const [uploading, setUploading] = useState(false)
  const [problem, setProblem] = useState('')

  const handle = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.zip')) { setProblem('Only SCORM ZIP files are allowed.'); return }
    setProblem('')
    setUploading(true)
    onBusyChange(true)
    try {
      const info: ScormUpload = await uploadScorm(file)
      onChange?.({ existing: false, packageId: info.packageId, title: info.title, version: info.version, fileCount: info.fileCount, fileName: file.name })
    } catch (e) {
      setProblem(e instanceof Error ? e.message : 'The upload failed.')
    } finally {
      setUploading(false)
      onBusyChange(false)
    }
  }
  const picker = { accept: '.zip,application/zip', multiple: false, showUploadList: false, beforeUpload: (file: File) => { void handle(file); return false } }

  return (
    <div>
      {value ? (
        <div className="rounded-2 border border-success-subtle bg-success-subtle p-3">
          <div className="d-flex align-items-start gap-3">
            <CheckCircle2 size={18} className="mt-1 flex-shrink-0 text-success" aria-hidden="true" />
            <div className="min-w-0 flex-grow-1 small">
              {value.existing ? (
                <p className="fw-semibold text-success-emphasis mb-0">This module has a SCORM package</p>
              ) : (
                <>
                  <p className="fw-semibold text-success-emphasis mb-0">SCORM package detected</p>
                  <p className="mt-1 d-flex align-items-center gap-2 text-truncate text-secondary mb-0"><FileArchive size={13} className="flex-shrink-0" aria-hidden="true" /> {value.fileName}</p>
                  <p className="mt-1 text-secondary mb-0">Title: <span className="fw-medium text-body">{value.title}</span></p>
                  <p className="text-secondary mb-0">SCORM {value.version} · {value.fileCount} files</p>
                </>
              )}
            </div>
            <div className="d-flex flex-shrink-0 gap-3 fw-semibold" style={{ fontSize: 12 }}>
              <Upload {...picker}><Button type="link" size="small" disabled={uploading}>Replace</Button></Upload>
              <Button type="link" size="small" danger icon={<Trash2 size={12} />} disabled={uploading} onClick={() => onChange?.(null)}>Remove SCORM</Button>
            </div>
          </div>
        </div>
      ) : (
        <Upload.Dragger className="scorm-dragger" {...picker} disabled={uploading}>
          {uploading ? (
            <div className="d-flex flex-column align-items-center gap-1 py-2">
              <Loader2 size={20} className="spin" color="var(--shell-primary)" aria-hidden="true" />
              <span className="small fw-semibold">Uploading and reading the package…</span>
            </div>
          ) : (
            <div className="d-flex flex-column align-items-center gap-1 py-2">
              <UploadCloud size={38} color="var(--shell-primary-light)" aria-hidden="true" />
              <span className="fw-semibold mt-1" style={{ fontSize: 15, color: 'var(--shell-primary-dark)' }}>Upload SCORM ZIP</span>
              <span style={{ fontSize: 12, color: 'var(--shell-text-500)' }}>Click or drag a .zip file here</span>
            </div>
          )}
        </Upload.Dragger>
      )}
      {problem && <div data-field-error style={{ fontSize: 12, lineHeight: '16px', color: 'var(--tone-dc2626)', marginTop: 6 }}>{problem}</div>}
    </div>
  )
}

/** Add / Edit module for a course the tenant created. Edits send only the fields that changed (PUT). */
export function ModuleFormModal({
  open, course, module, nextOrder, onClose, onSaved,
}: {
  open: boolean
  course: CourseDetail
  /** present when editing */
  module?: CourseModule
  nextOrder: number
  onClose: () => void
  onSaved: () => void
}) {
  const notify = useNotify()
  const [form] = Form.useForm<Values>()
  const initial = useMemo(() => initialOf(module, nextOrder), [module, nextOrder])
  const type = Form.useWatch('type', form) ?? initial.type
  const [busy, setBusy] = useState(false)
  const [uploading, setUploading] = useState(0)
  const track = (b: boolean) => setUploading((n) => Math.max(0, n + (b ? 1 : -1)))
  const showEditor = type === 'text' || type === 'hybrid'
  const videoSource = Form.useWatch('videoSource', form) ?? initial.videoSource
  const byLink = type === 'video' && videoSource === 'link'
  // Fields are checked when left; once a field shows an error it is re-checked on every change until it is fixed.
  const recheck = (changed: Partial<Values>) => {
    const names = (Object.keys(changed) as (keyof Values)[]).filter((n) => form.getFieldError(n).length > 0)
    if (names.length) form.validateFields(names).catch(() => undefined)
  }

  const changeType = (next: ModuleType) => {
    // a file or package uploaded for one type may not be allowed for another: start clean
    if (next !== type) {
      form.setFieldValue('media', null)
      if (next !== 'scorm') form.setFieldValue('scormPackage', null)
    }
  }

  const submit = async () => {
    let v: Values
    try { v = await form.validateFields() } catch { return }
    setBusy(true)
    try {
      const duration = normalizeDuration(v.duration)
      // image / video modules keep their display size (and a video its link) in `content`
      const linked = v.type === 'video' && v.videoSource === 'link'
      const videoLink = linked ? (v.videoUrl ?? '').trim() : ''
      const media = linked ? null : v.media // saving a link drops the file
      const markers = v.type === 'image' || v.type === 'video' ? displaySizeMarker(v.displaySize ?? 100) + videoUrlMarker(videoLink) : ''
      if (!module) {
        const body: TenantModuleInput = { order: Number(v.order), title: v.title.trim().replace(/\s+/g, ' '), type: v.type }
        if (duration) body.duration = duration
        if (showEditor && v.content.trim()) body.content = v.content
        if (markers) body.content = markers
        if (MEDIA_TYPES.includes(v.type) && media?.name) body.media = media.name
        if (v.type === 'scorm' && v.scormPackage && !v.scormPackage.existing) body.scormPackage = v.scormPackage.packageId
        const created = await createModule(course.id, body)
        // The server always creates a module Active; an Inactive pick is applied straight after (one PUT).
        if (v.status === 'Inactive' && v.type !== 'hybrid') await updateModule(course.id, created.id, { status: 'Inactive' })
        notify.success('Module Created', body.title)
      } else {
        const body: TenantModuleUpdate = {}
        const title = v.title.trim().replace(/\s+/g, ' ')
        if (title !== initial.title) body.title = title
        if (v.type !== initial.type) body.type = v.type
        if (Number(v.order) !== Number(initial.order)) body.order = Number(v.order)
        if (duration !== initial.duration) body.duration = duration || null
        if (v.status !== initial.status) body.status = v.status
        if (showEditor && v.content !== initial.content) body.content = v.content
        // a marker is only written when something it holds changed; leaving text / hybrid also drops the old written content
        else if (!showEditor && (v.type !== initial.type || (markers && ((v.displaySize ?? 100) !== initial.displaySize || videoLink !== initial.videoUrl)))) body.content = markers
        // media: omitted keeps the file, a new name replaces it, null clears it
        if (MEDIA_TYPES.includes(v.type)) {
          if (media && !media.existing && media.name) body.media = media.name
          else if (!media && initial.media) body.media = null
        } else if (initial.media && MEDIA_TYPES.includes(initial.type)) body.media = null // moved to a type without a file
        // SCORM: a new package replaces/attaches; clearing an existing one detaches it
        if (v.scormPackage && !v.scormPackage.existing) body.scormPackage = v.scormPackage.packageId
        else if (!v.scormPackage && initial.scormPackage) body.removeScorm = true
        if (Object.keys(body).length === 0) { onClose(); return }
        await updateModule(course.id, module.id, body)
        notify.success('Module Updated', title)
      }
      onSaved()
      onClose()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && /scorm/i.test(e.message)) {
        notify.error(new Error('That SCORM package is already attached to a module. Upload the ZIP again.'))
        form.setFieldValue('scormPackage', null)
      } else if (!notify.fieldErrors(form, e)) notify.error(e)
      if (isNotFound(e)) { onSaved(); onClose() }
    } finally {
      setBusy(false)
    }
  }

  const fileHint =
    (type === 'image' && `PNG/JPG/GIF/WEBP, up to ${MEDIA_MAX_MB} MB.`) ||
    (type === 'video' && `MP4/WEBM/MOV/OGG, up to ${MEDIA_MAX_MB} MB.`) ||
    (type === 'document' && `PDF/DOC/DOCX/PPT/PPTX, up to ${MEDIA_MAX_MB} MB.`) ||
    undefined

  return (
    <BrandModal
      open={open}
      title={module ? 'Edit Module' : 'Add Module'}
      subtitle={module ? `${course.name} · module ${module.order}` : 'Author a content unit for a course'}
      icon={<FileText size={20} />}
      footer={null}
      className="cf-modal"
      width={1180}
      onCancel={busy ? undefined : onClose}
      destroyOnHidden
    >
      {/* Same popup size for every Content Type: the form never gets shorter than the tallest one (Hybrid), and the
          buttons stay pinned to the bottom. */}
      <Form<Values>
        form={form}
        layout="vertical"
        requiredMark={false}
        validateTrigger="onBlur"
        onValuesChange={recheck}
        initialValues={initial}
        onFinishFailed={showFirstError}
        onFinish={() => void submit()}
        className="d-flex flex-column"
        style={{ minHeight: 'min(640px, calc(100vh - 190px))' }}
      >
        <div className="cf-sections cf-two is-wide-right">
          <FormSection id="module-details" icon={<FileText size={18} />} title="Module Details" note="Where it sits in the course">
            <div className="row g-3">
              <div className="col-12">
                <Form.Item label={<L label="Course" required />}>
                  <Select aria-label="Course" disabled value={course.id} options={[{ value: course.id, label: course.code ? `${course.name} (${course.code})` : course.name }]} />
                </Form.Item>
              </div>
              <div className="col-12">
                <Form.Item name="type" label={<L label="Content Type" required />}>
                  <Select aria-label="Content Type" options={TYPES} onChange={changeType} />
                </Form.Item>
              </div>
            </div>

            <Form.Item name="title" label={<L label="Module Title" required />} rules={[{ validator: (_, v: string) => reject(validateModuleTitle(v ?? '')) }]}>
              <Input maxLength={MODULE_TITLE_MAX} placeholder="Enter module title" />
            </Form.Item>

            <div className="row g-3">
              <div className="col-6">
                <Form.Item name="order" label={<L label="Sequence Order" />} rules={[{ validator: (_, v: string) => reject(validateOrder(v ?? '')) }]}>
                  <Input inputMode="numeric" maxLength={4} />
                </Form.Item>
              </div>
              <div className="col-6">
                <Form.Item name="duration" label={<L label="Duration (Minutes)" />} rules={[{ validator: (_, v: string) => reject(validateModuleDuration(v ?? '')) }]}>
                  <Input inputMode="numeric" maxLength={12} placeholder="Enter duration" />
                </Form.Item>
              </div>
              {type !== 'hybrid' && (
                <div className="col-12">
                  <Form.Item name="status" label={<L label="Status" />}>
                    <Select aria-label="Status" options={(['Active', 'Inactive'] as const).map((st) => ({ value: st, label: st }))} />
                  </Form.Item>
                </div>
              )}
            </div>
          </FormSection>

          <FormSection id="module-content" icon={<FileUp size={18} />} title="Content" note="What learners read, watch or open">
            {type === 'scorm' && (
              <Form.Item
                name="scormPackage"
                label={<L label="SCORM Content" required hint="No quiz or certificate at the module level - those stay set on the course." />}
                rules={[{ validator: (_, v: ScormValue | null) => reject(v || module ? null : 'Upload a SCORM package for this module.') }]} // editing may remove the package
              >
                <ScormInput onBusyChange={track} />
              </Form.Item>
            )}

            {type === 'video' && (
              <Form.Item name="videoSource" label={<L label="Video Source" />}>
                <Segmented block options={[{ value: 'file', label: 'Upload file' }, { value: 'link', label: 'Video link' }]} />
              </Form.Item>
            )}

            {MEDIA_TYPES.includes(type) && !byLink && (
              <Form.Item
                name="media"
                className="form-item-grow"
                label={<L label={`Module ${type[0].toUpperCase() + type.slice(1)}`} required hint={fileHint} />}
                rules={[{ validator: (_, v: MediaValue | null) => reject(v ? null : type === 'video' ? 'Upload a video file.' : `Upload a file for this ${type} module.`) }]}
              >
                <MediaInput type={type} onBusyChange={track} />
              </Form.Item>
            )}

            {byLink && (
              <Form.Item
                name="videoUrl"
                label={<L label="External Video URL" required hint={initial.media ? 'Saving a link removes the uploaded file.' : 'A YouTube or Vimeo link, or a direct .mp4 / .webm link.'} />}
                rules={[{ validator: (_, v: string) => reject((v ?? '').trim() ? validateVideoLink(v, isPlayableLink) : 'Paste a video link.') }]}
              >
                <Input aria-label="External Video URL" placeholder="e.g. YouTube or Vimeo link" />
              </Form.Item>
            )}

            {(type === 'image' || type === 'video') && (
              <Form.Item name="displaySize" label={<L label="Display Size" hint={`How wide the ${type} appears to learners.`} />}>
                <Select aria-label="Display Size" options={DISPLAY_SIZES.map((d) => ({ value: d.value, label: d.label }))} />
              </Form.Item>
            )}

            {showEditor && (
              <Form.Item
                name="content"
                label={<L label="Module Content" required />}
                rules={[{ validator: (_, v: string) => reject(validateModuleContent(v ?? '', type === 'hybrid' ? 'hybrid' : 'text')) }]}
              >
                <RichTextEditor
                  key={type /* a fresh editor when switching between text and hybrid: hybrid adds the Insert menu */}
                  placeholder="Enter module content"
                  allowDocuments={type !== 'hybrid'} // hybrid takes pictures and videos only; documents have their own module type
                  onUploadMedia={type === 'hybrid' ? uploadForEditor : undefined}
                />
              </Form.Item>
            )}
          </FormSection>
        </div>

        <div className="cf-footer mt-auto">
          <div className="cf-progress">Fields marked * are required</div>
          <div className="cf-footer-actions">
            <Button onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="primary" htmlType="submit" loading={busy} disabled={busy || uploading > 0}>
              {busy ? 'Saving…' : uploading > 0 ? 'Uploading…' : module ? 'Save Changes' : 'Create Module'}
            </Button>
          </div>
        </div>
      </Form>
    </BrandModal>
  )
}
