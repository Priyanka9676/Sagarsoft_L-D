import type { ReactNode } from 'react'
import { Button, Checkbox, DatePicker, Form, Input, Select, Upload } from 'antd'
import type { UploadFile } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { FileUp, Trash2, Video } from 'lucide-react'
import { uploadPolicyMedia, type PolicyFilters } from '../../api/hrPolicies'
import { FieldLabel } from '../../components/ui/FieldLabel'
import { RichTextEditor } from '../../components/ui/RichTextEditor'
import { absoluteUrl } from '../../config/env'
import { validateModuleContent } from '../learning-management/content/moduleValidation'
import { ACCEPTED_FILES, ACCEPTED_VIDEOS } from './policyParts'

/** What the version is made of, as the Course Content popup's Content Type: a document, a video, or hybrid (written
 *  content with pictures and videos in it). A video or hybrid version may also carry a document. */
export type ContentType = 'document' | 'video' | 'hybrid'
const CONTENT_TYPES: { value: ContentType; label: string }[] = [
  { value: 'document', label: 'Document' },
  { value: 'video', label: 'Video' },
  { value: 'hybrid', label: 'Hybrid' },
]

/**
 * A drop area for one file (click or drag one in). The picked file's name shows inside the area, with a button to remove
 * it, instead of in a list under it. Used as a Form.Item's child (valuePropName "fileList").
 */
function FileDrop({ fileList, onChange, accept, icon, title, hint }: {
  fileList?: UploadFile[]; onChange?: (e: { fileList: UploadFile[] }) => void
  accept: string; icon: ReactNode; title: string; hint: string
}) {
  const picked = fileList?.[0]
  return (
    <Upload.Dragger
      className={`policy-drop${picked ? ' has-file' : ''}`}
      maxCount={1}
      accept={accept}
      fileList={fileList}
      onChange={onChange}
      showUploadList={false}
      beforeUpload={() => false}
    >
      <div className="policy-drop-inner">
        <span className="policy-drop-icon" aria-hidden="true">{icon}</span>
        {picked ? (
          <>
            <span className="policy-drop-picked">
              <span className="policy-drop-name text-truncate">{picked.name}</span>
              <Button
                type="text"
                size="small"
                aria-label="Remove File"
                title="Remove File"
                icon={<Trash2 size={14} />}
                onClick={(e) => { e.stopPropagation(); onChange?.({ fileList: [] }) }}
              />
            </span>
            <span className="policy-drop-sub">Click or drag a file here to replace it.</span>
          </>
        ) : (
          <>
            <span className="policy-drop-title">{title}</span>
            <span className="policy-drop-sub">{hint}</span>
          </>
        )}
      </div>
    </Upload.Dragger>
  )
}

/** The editor's Insert menu uploads here; the content then holds the address the file is served from. */
const uploadForEditor = async (file: File, kind: 'image' | 'video' | 'document') =>
  absoluteUrl(`/course-modules/media/${(await uploadPolicyMedia(file, kind === 'video' ? 'video' : 'image')).media}`) ?? ''

export interface DetailValues {
  policyName: string
  category?: string
  location?: string
  department?: string
  description?: string
  isMandatory?: boolean
}
export interface FileValues {
  author?: string
  effectiveDate?: string
  expiryDate?: string
  document?: UploadFile[]
  video?: UploadFile[]
  /** written (hybrid) content, HTML */
  content?: string
  contentType?: ContentType
  /** the checkbox that opens the (optional) document box of a video or hybrid version */
  addDocument?: boolean
}

const options = (all: string, values: string[], current?: string) => [
  { value: '', label: all },
  // A value no user has any more is still offered, so saving does not silently widen the audience.
  ...[...new Set([...values, ...(current ? [current] : [])])].map((v) => ({ value: v, label: v })),
]

// All departments while the policy is for every location.
const departmentsAt = (filters?: PolicyFilters, place?: string) =>
  place ? filters?.departmentsByLocation[place] ?? [] : filters?.departments ?? []

// The fields one by one, in the Course Content popup's style: "(Optional)" after an optional label, a hint behind the
// label's info icon instead of a line under the field. The create popup groups them in sections; the edit page's cards
// use DetailFields and FileFields.

export const PolicyNameField = () => (
  <Form.Item name="policyName" label={<FieldLabel label="Policy Name" required />} rules={[{ required: true, whitespace: true, message: 'Policy Name is required.' }]}>
    <Input maxLength={200} placeholder="Enter full policy name" />
  </Form.Item>
)

export const CategoryField = () => (
  <Form.Item name="category" label={<FieldLabel label="Category" optional />}>
    <Input maxLength={100} placeholder="e.g. Compliance, Leave, Conduct" />
  </Form.Item>
)

export function LocationField({ filters, location }: { filters?: PolicyFilters; location?: string }) {
  const form = Form.useFormInstance<DetailValues>()
  // A department that isn't at the newly chosen location goes back to "All Departments".
  const onLocation = (place: string) => {
    const current = form.getFieldValue('department')
    if (current && !departmentsAt(filters, place).includes(current)) form.setFieldValue('department', '')
  }
  return (
    <Form.Item name="location" label={<FieldLabel label="Location" hint={'Leave as "All Locations" unless this policy only applies to one office.'} />}>
      <Select aria-label="Location" onChange={onLocation} options={options('All Locations', filters?.locations ?? [], location)} />
    </Form.Item>
  )
}

/** Offers the departments of the chosen location. `location` and `department` are the saved values. */
export function DepartmentField({ filters, location, department }: { filters?: PolicyFilters; location?: string; department?: string }) {
  const chosen = Form.useWatch('location', Form.useFormInstance<DetailValues>())
  // The saved department stays on offer for the saved location, even if nobody there has it any more.
  const saved = (chosen ?? '') === (location ?? '') ? department : undefined
  return (
    <Form.Item name="department" label={<FieldLabel label="Department" hint={'Leave as "All Departments" unless this policy only applies to one department.'} />}>
      <Select aria-label="Department" options={options('All Departments', departmentsAt(filters, chosen), saved)} />
    </Form.Item>
  )
}

export const DescriptionField = () => (
  <Form.Item name="description" label={<FieldLabel label="Description" optional />}>
    <Input.TextArea rows={3} maxLength={10000} placeholder="Enter a brief description of this policy..." />
  </Form.Item>
)

/**
 * The fields describing a policy on the edit page, in the previous LMS's grid: Policy Number beside Policy Name, then
 * Category, Location and Department, then the description. `number` is the Policy Number field (read-only there).
 */
export function DetailFields({ number, filters, department, location }: { number: ReactNode; filters?: PolicyFilters; department?: string; location?: string }) {
  return (
    <>
      <div className="row g-3">
        <div className="col-md-6">{number}</div>
        <div className="col-md-6"><PolicyNameField /></div>
      </div>
      <div className="row g-3">
        <div className="col-md-4"><CategoryField /></div>
        <div className="col-md-4"><LocationField filters={filters} location={location} /></div>
        <div className="col-md-4"><DepartmentField filters={filters} location={location} department={department} /></div>
      </div>
      <DescriptionField />
    </>
  )
}

/** Mandatory as a boxed choice: the name, and what it means under it (the Course Content popup's assessment box). */
export const MandatoryField = () => (
  <div className="policy-option">
    <Form.Item name="isMandatory" valuePropName="checked">
      <Checkbox>
        <span className="policy-option-title">Mandatory</span>
        <span className="policy-option-sub">Employees must acknowledge this policy.</span>
      </Checkbox>
    </Form.Item>
  </div>
)

// The API takes and returns dates as YYYY-MM-DD; the picker works in dayjs and shows "1 Apr 2026", as the tables do.
const DATE_FORMAT = 'D MMM YYYY'
const asDate = {
  getValueProps: (v?: string) => ({ value: v ? dayjs(v) : null }),
  normalize: (d: Dayjs | null) => (d ? d.format('YYYY-MM-DD') : undefined),
}

/**
 * Author and dates in a row, then the document (left) and the video (right) as drop areas (click or drag a file in), for
 * the create popup and the edit page's new-version card. A version needs one of them, or both. The expiry date can't be
 * set before the effective date.
 */
export function FileFields({ documentLabel, missing }: { documentLabel: string; missing: string }) {
  const form = Form.useFormInstance()
  const effective = Form.useWatch<string | undefined>('effectiveDate', form)
  const type = Form.useWatch<ContentType | undefined>('contentType', form) ?? 'document'
  const addDocument = Form.useWatch<boolean | undefined>('addDocument', form)
  return (
    <>
      <div className="row g-3">
        <div className="col-md-4">
          <Form.Item name="author" label={<FieldLabel label="Author" optional />}>
            <Input maxLength={150} placeholder="Full name" />
          </Form.Item>
        </div>
        <div className="col-md-4">
          <Form.Item name="effectiveDate" label={<FieldLabel label="Effective Date" optional />} {...asDate}>
            <DatePicker className="w-100" format={DATE_FORMAT} placeholder="Select date" />
          </Form.Item>
        </div>
        <div className="col-md-4">
          <Form.Item
            name="expiryDate"
            label={<FieldLabel label="Expiry Date" optional hint="The policy's review date." />}
            {...asDate}
            dependencies={['effectiveDate']}
            // the picker blocks earlier days, but the effective date can still be moved after the expiry was picked
            rules={[({ getFieldValue }) => ({
              validator: (_, expiry?: string) => {
                const from: string | undefined = getFieldValue('effectiveDate')
                return from && expiry && expiry < from
                  ? Promise.reject(new Error('Expiry Date cannot be before the Effective Date.'))
                  : Promise.resolve()
              },
            })]}
          >
            <DatePicker
              className="w-100"
              format={DATE_FORMAT}
              placeholder="Select date"
              disabledDate={(d) => !!effective && d.isBefore(dayjs(effective), 'day')}
            />
          </Form.Item>
        </div>
      </div>
      <Form.Item name="contentType" label={<FieldLabel label="Content Type" required />} initialValue="document">
        <Select aria-label="Content Type" options={CONTENT_TYPES} />
      </Form.Item>

      {type === 'video' && (
          <Form.Item
            name="video"
            label={<FieldLabel label={documentLabel.replace('Document', 'Video')} required hint="Employees watch it to the end before they can acknowledge." />}
            valuePropName="fileList"
            getValueFromEvent={(e: { fileList: UploadFile[] }) => e.fileList.slice(-1)}
            preserve={false}
            rules={[{ validator: (_, picked?: UploadFile[]) => (picked?.length ? Promise.resolve() : Promise.reject(new Error('Upload a video file.'))) }]}
          >
            <FileDrop accept={ACCEPTED_VIDEOS} icon={<Video size={24} />} title="Click to upload or drag a video here" hint="MP4, WebM, MOV, M4V, or OGV." />
          </Form.Item>
      )}

      {type === 'hybrid' && (
        <Form.Item
          name="content"
          label={<FieldLabel label={documentLabel.replace('Document', 'Content')} required />}
          preserve={false}
          rules={[{ validator: (_, v?: string) => { const bad = validateModuleContent(v ?? '', 'hybrid'); return bad ? Promise.reject(new Error(bad)) : Promise.resolve() } }]}
        >
          <RichTextEditor placeholder="Enter policy content" allowDocuments={false} onUploadMedia={uploadForEditor} />
        </Form.Item>
      )}

      {/* A video or hybrid version may also carry a document; a document version is made of nothing else. */}
      {type !== 'document' && (
        <Form.Item name="addDocument" valuePropName="checked" preserve={false}>
          <Checkbox>Also add a document <span className="fw-normal" style={{ fontSize: 12, color: 'var(--tone-6b7280)' }}>(Optional)</span></Checkbox>
        </Form.Item>
      )}
      {(type === 'document' || addDocument) && (
        <Form.Item
          name="document"
          label={<FieldLabel label={documentLabel} optional={type !== 'document'} required={type === 'document'} />}
          valuePropName="fileList"
          getValueFromEvent={(e: { fileList: UploadFile[] }) => e.fileList.slice(-1)} // a new pick replaces the old one
          preserve={false} // a document left behind a closed checkbox is not sent
          rules={[{ validator: (_, picked?: UploadFile[]) => (type !== 'document' || picked?.length ? Promise.resolve() : Promise.reject(new Error(missing))) }]}
        >
          <FileDrop accept={ACCEPTED_FILES} icon={<FileUp size={24} />} title="Click to upload or drag a file here" hint="PDF, Word, Excel, or PowerPoint." />
        </Form.Item>
      )}
    </>
  )
}

/** The multipart body of a create or a new version. */
export function toFormData(values: Partial<DetailValues & FileValues & { policyNumber: string }>): FormData {
  const form = new FormData()
  for (const [key, value] of Object.entries(values)) {
    if (key === 'document' || key === 'video' || key === 'addDocument' || key === 'contentType' || value === undefined || value === '') continue
    form.append(key, String(value))
  }
  for (const field of ['document', 'video'] as const) {
    const file = values[field]?.[0]?.originFileObj
    if (file) form.append(field, file)
  }
  return form
}
