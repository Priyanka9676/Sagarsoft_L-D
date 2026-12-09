import type { ReactNode } from 'react'
import { Checkbox, DatePicker, Form, Input, Select, Upload } from 'antd'
import type { UploadFile } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { FileUp } from 'lucide-react'
import type { PolicyFilters } from '../../api/hrPolicies'
import { FieldLabel } from '../../components/ui/FieldLabel'
import { ACCEPTED_FILES } from './policyParts'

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
 * Author and dates in a row, then the document as a drop area (click or drag a file in), for the create popup and the
 * edit page's new-version card. The expiry date can't be set before the effective date.
 */
export function FileFields({ documentLabel, missing }: { documentLabel: string; missing: string }) {
  const effective = Form.useWatch<string | undefined>('effectiveDate', Form.useFormInstance())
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
          <Form.Item name="expiryDate" label={<FieldLabel label="Expiry Date" optional hint="The policy's review date." />} {...asDate}>
            <DatePicker
              className="w-100"
              format={DATE_FORMAT}
              placeholder="Select date"
              disabledDate={(d) => !!effective && d.isBefore(dayjs(effective), 'day')}
            />
          </Form.Item>
        </div>
      </div>
      <Form.Item
        name="document"
        label={<FieldLabel label={documentLabel} required />}
        valuePropName="fileList"
        getValueFromEvent={(e: { fileList: UploadFile[] }) => e.fileList.slice(-1)} // a new pick replaces the old one
        rules={[{ required: true, message: missing }]}
      >
        <Upload.Dragger className="policy-drop" maxCount={1} accept={ACCEPTED_FILES} beforeUpload={() => false}>
          <div className="policy-drop-inner">
            <span className="policy-drop-icon" aria-hidden="true"><FileUp size={24} /></span>
            <span className="policy-drop-title">Click to upload or drag a file here</span>
            <span className="policy-drop-sub">PDF, Word, Excel, or PowerPoint.</span>
          </div>
        </Upload.Dragger>
      </Form.Item>
    </>
  )
}

/** The multipart body of a create or a new version. */
export function toFormData(values: Partial<DetailValues & FileValues & { policyNumber: string }>): FormData {
  const form = new FormData()
  for (const [key, value] of Object.entries(values)) {
    if (key === 'document' || value === undefined || value === '') continue
    form.append(key, String(value))
  }
  const file = values.document?.[0]?.originFileObj
  if (file) form.append('document', file)
  return form
}
