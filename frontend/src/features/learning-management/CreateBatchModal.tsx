import { useState } from 'react'
import { Alert, Button, DatePicker, Form, Input, Select } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { Layers } from 'lucide-react'
import { TenantRing } from '../../components/ui/TenantLoader'
import { ApiError, asItems } from '../../api/client'
import { getUserFilterOptions, listAllUsers } from '../../api/admin'
import { createBatch, listContentCourses } from '../../api/learning'
import type { LmsUser, UsersPage } from '../../api/types'
import { BrandModal } from '../../components/ui/BrandModal'
import { FieldLabel, FormButtons } from '../../components/ui/FieldLabel'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { EMPTY_LEARNERS, UserMultiSelect, learnerCount, type Learners } from './UserMultiSelect'

const ALL_LEARNERS: Learners = { all: true, userIds: [], excluded: [] }
const MAX_EXPLICIT = 5000 // the API accepts at most 5000 explicit userIds

interface Values { courseId: number; name: string; range: [Dayjs, Dayjs]; dueDate?: Dayjs; learners: Learners }
const FMT = 'YYYY-MM-DD'
const ALL = 'ALL'
// letters, digits, - and _ ; words separated by single spaces (no leading/trailing/double spaces)
const batchNameRegex = /^[A-Za-z0-9_-]+(?: [A-Za-z0-9_-]+)*$/

/** Create a batch. The form never produces a batchId: the backend generates it and returns it. */
export function CreateBatchModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (batchId: string) => void }) {
  const [form] = Form.useForm<Values>()
  const [busy, setBusy] = useState(false)
  const notify = useNotify()
  // Only Active courses can get a batch (the tenant's own and the ones assigned to it).
  const courses = useQuery((s) => listContentCourses({ status: 'Active' }, s), 'content-courses-active', open)
  const courseId = Form.useWatch('courseId', form)
  // 'all' = every eligible employee in the location/department; 'specific' = only the ones picked below
  const [assignType, setAssignType] = useState<'all' | 'specific'>('specific')
  const picked = Form.useWatch('learners', form) ?? EMPTY_LEARNERS
  const learners = assignType === 'all' ? ALL_LEARNERS : picked

  const [location, setLocation] = useState(ALL)
  const [department, setDepartment] = useState(ALL)
  const [search, setSearch] = useState('')
  const [viewAssigned, setViewAssigned] = useState(false)
  const [known, setKnown] = useState<Record<number, LmsUser>>({})
  // eligible total for course+location+department WITHOUT the search text: that is what "select all" submits
  const [base, setBase] = useState<{ key: string; n: number } | null>(null)
  const q = search.trim().toLowerCase() // the search is local: every employee of the scope is already loaded

  const filterOptions = useQuery(getUserFilterOptions, 'user-filter-options', open)
  const locations = filterOptions.data?.locations ?? []
  const departments = filterOptions.data?.departments ?? []
  // Category only narrows the courses offered; the batch itself is for one course.
  const [category, setCategory] = useState(ALL)
  const categories = [...new Set(asItems(courses.data).map((c) => c.category).filter(Boolean))].sort()
  const offered = asItems(courses.data).filter((c) => category === ALL || c.category === category)

  // Every employee of the chosen course/location/department is loaded (all pages); the search box filters locally.
  const listQuery = {
    location: location === ALL ? undefined : location,
    department: department === ALL ? undefined : department,
    courseId,
    isActive: 'true',
  }
  const scopeKey = `${courseId}|${location}|${department}`
  const users = useQuery<UsersPage | null>(async (signal) => {
    if (courseId == null) return null
    const r = await listAllUsers(listQuery, signal)
    setKnown((k) => ({ ...k, ...Object.fromEntries(r.items.map((u) => [u.id, u])) }))
    if (r.eligibleCount != null) setBase({ key: scopeKey, n: r.eligibleCount })
    return r
  }, `batch-users-${JSON.stringify(listQuery)}`, open && courseId != null)

  const visibleUsers = (users.data?.items ?? []).filter(
    (u) => !q || `${u.name} ${u.employeeCode ?? ''}`.toLowerCase().includes(q),
  )

  const assignedCount = courseId != null ? users.data?.assignedCount : undefined
  const allCount = base?.key === scopeKey ? base.n : undefined
  const selected = learnerCount(learners, allCount)
  // 'All employees': the count is not known until the scope's employees have loaded (never show a made-up 0 meanwhile)
  const counting = courseId != null && users.loading

  // Anything that changes who "all eligible" means (or whose assigned flags are valid) drops the selection.
  const clearLearners = () => form.setFieldValue('learners', EMPTY_LEARNERS)
  const changeLocation = (v: string) => { setLocation(v); clearLearners() }
  // A course of another category is no longer offered, so it cannot stay chosen.
  const changeCategory = (v: string) => {
    setCategory(v)
    if (v !== ALL && asItems(courses.data).find((c) => c.id === courseId)?.category !== v) {
      form.resetFields(['courseId'])
      clearLearners()
    }
  }
  const changeDepartment = (v: string) => { setDepartment(v); clearLearners() }
  const changeAssignType = (v: 'all' | 'specific') => { setAssignType(v); setSearch(''); clearLearners() }

  const reset = () => {
    form.resetFields()
    setCategory(ALL)
    setLocation(ALL)
    setDepartment(ALL)
    setSearch('')
    setAssignType('specific')
    setViewAssigned(false)
  }

  // The payload carries only the people who are actually being added: the picked ones, or - for All employees -
  // the eligible (not already assigned) employees of the scope. When the scope is larger than what was loaded
  // (listAllUsers stops at 5000) or than the API accepts as explicit userIds, the server resolves the scope itself
  // from location/department, so nobody is silently left out.
  const recipients = (l: Learners) => {
    if (!l.all) return { userIds: l.userIds }
    const loaded = users.data?.items ?? []
    const truncated = (users.data?.total ?? 0) > loaded.length
    const ids = loaded.filter((u) => !u.alreadyAssigned && !l.excluded.includes(u.id)).map((u) => u.id)
    return !truncated && ids.length > 0 && ids.length <= MAX_EXPLICIT
      ? { userIds: ids }
      : { location, department, excludeUserIds: l.excluded }
  }

  const submit = async () => {
    const v = await form.validateFields()
    setBusy(true)
    try {
      const l = assignType === 'all' ? ALL_LEARNERS : (v.learners ?? EMPTY_LEARNERS)
      const r = await createBatch({
        courseId: v.courseId,
        name: v.name.trim(),
        startDate: v.range[0].format(FMT),
        endDate: v.range[1].format(FMT),
        dueDate: v.dueDate?.format(FMT),
        ...recipients(l),
      })
      notify.success(`Batch created: ${r.addedCount} added, ${r.skippedCount} skipped (already assigned)`)
      reset()
      onCreated(r.batchId)
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && Array.isArray(e.extra.userIds)) {
        const ids = (e.extra.userIds as unknown[]).map(Number)
        const names = ids.map((id) => (known[id] ? `${known[id].name}${known[id].employeeCode ? ` (${known[id].employeeCode})` : ''}` : `#${id}`))
        const shown = names.slice(0, 5).join(', ') + (names.length > 5 ? ` and ${names.length - 5} more` : '')
        notify.error(new Error(`${e.message} Already assigned: ${shown}`))
        const cur: Learners = form.getFieldValue('learners') ?? EMPTY_LEARNERS
        form.setFieldValue('learners', { ...cur, userIds: cur.userIds.filter((id) => !ids.includes(id)) })
        users.refetch()
      } else if (!notify.fieldErrors(form, e)) {
        notify.error(e)
      }
    } finally {
      setBusy(false)
    }
  }

  const cancel = () => { reset(); onClose() }

  return (
    <BrandModal open={open} title="Create Schedule" subtitle="Schedule a course for a group of learners" icon={<Layers size={20} />} width={680} footer={null} onCancel={cancel} destroyOnHidden={false}>
      <Form<Values> form={form} layout="vertical" requiredMark={false} initialValues={{ learners: EMPTY_LEARNERS }} className="d-flex flex-column gap-3">
        <Form.Item label="Category" htmlFor="batch-category">
          <Select
            id="batch-category"
            aria-label="Category"
            value={category}
            onChange={changeCategory}
            options={[{ value: ALL, label: 'All' }, ...categories.map((c) => ({ value: c, label: c }))]}
          />
        </Form.Item>
        <Form.Item name="courseId" label={<FieldLabel label="Course" required />} rules={[{ required: true, message: 'Choose a course' }]}>
          <Select
            aria-label="Course"
            showSearch
            optionFilterProp="label"
            loading={courses.loading}
            suffixIcon={courses.loading ? <TenantRing size={16} /> : undefined}
            placeholder="Select a course"
            // a course closed for enrollment is listed but cannot be picked (the API refuses a batch for it)
            options={offered.map((c) => (
              c.enrollmentOpen === false ? { value: c.id, label: `${c.name} (closed for enrollment)`, disabled: true } : { value: c.id, label: c.name }
            ))}
            onChange={clearLearners}
          />
        </Form.Item>
        <Form.Item name="name" label={<FieldLabel label="Batch Name" required />} rules={[
          { required: true, whitespace: true, message: 'Enter a batch name' },
          { pattern: batchNameRegex, message: 'Use letters, numbers, - and _ only, with single spaces between words' },
        ]}>
          <Input aria-label="Batch Name" maxLength={150} placeholder="Enter a batch name" />
        </Form.Item>
        <div className="row g-3">
          <div className="col-12 col-md-6">
            <Form.Item name="range" label={<FieldLabel label="Start and End Date" required />} rules={[{ required: true, message: 'Choose the dates' }]}>
              <DatePicker.RangePicker style={{ width: '100%' }} disabledDate={(d) => d.isBefore(dayjs().startOf('day'))} />
            </Form.Item>
          </div>
          <div className="col-12 col-md-6">
            <Form.Item name="dueDate" label={<FieldLabel label="Due Date" optional />}><DatePicker style={{ width: '100%' }} /></Form.Item>
          </div>
        </div>

        <div className="row g-3">
          <div className="col-12 col-md-6">
            <Form.Item label="Location" htmlFor="batch-location">
              <Select
                id="batch-location"
                aria-label="Location"
                value={location}
                onChange={changeLocation}
                loading={filterOptions.loading}
                suffixIcon={filterOptions.loading ? <TenantRing size={16} /> : undefined}
                options={[{ value: ALL, label: 'All' }, ...locations.map((l) => ({ value: l, label: l }))]}
              />
            </Form.Item>
          </div>
          <div className="col-12 col-md-6">
            <Form.Item label="Department" htmlFor="batch-department">
              <Select
                id="batch-department"
                aria-label="Department"
                value={department}
                onChange={changeDepartment}
                showSearch
                optionFilterProp="label"
                loading={filterOptions.loading}
                suffixIcon={filterOptions.loading ? <TenantRing size={16} /> : undefined}
                options={[{ value: ALL, label: 'All' }, ...departments.map((d) => ({ value: d, label: d }))]}
              />
            </Form.Item>
          </div>
        </div>

        <Form.Item label={<FieldLabel label="Assign Type" required />} htmlFor="batch-assign-type">
          <Select
            id="batch-assign-type"
            aria-label="Assign Type"
            value={assignType}
            onChange={changeAssignType}
            options={[
              { value: 'all', label: 'All Employees' },
              { value: 'specific', label: 'Specific Employees' },
            ]}
          />
        </Form.Item>

        {assignType === 'all' ? (
          <Alert
            type="info"
            showIcon
            icon={counting ? <TenantRing size={18} /> : undefined}
            aria-live="polite"
            message={
              courseId == null
                ? 'Choose a course to see how many employees will be added.'
                : counting
                  ? 'Counting employees…'
                : `${allCount ?? 0} employee${allCount === 1 ? '' : 's'} will be added${assignedCount ? ` | ${assignedCount} already assigned (skipped)` : ''}`
            }
            description="Every eligible employee in the selected location and department is added to this batch."
          />
        ) : (
          <Form.Item
            name="learners"
            label={<FieldLabel label="Learners" required />}
            rules={[{
              validator: (_r, v: Learners | undefined) =>
                (v?.userIds.length ?? 0) >= 1 ? Promise.resolve() : Promise.reject(new Error('Select at least one learner')),
            }]}
            extra={courseId == null ? 'Choose a course to see which learners can be added.' : undefined}
          >
            <UserMultiSelect
              users={visibleUsers}
              known={known}
              loading={users.loading}
              disabled={courseId == null}
              search={search}
              onSearchChange={setSearch}
              assignedCount={assignedCount}
              viewAssigned={viewAssigned}
              onViewAssignedChange={setViewAssigned}
            />
          </Form.Item>
        )}
        <FormButtons>
          <Button onClick={cancel}>Cancel</Button>
          <Button type="primary" loading={busy} disabled={selected < 1} onClick={submit}>Create Batch</Button>
        </FormButtons>
      </Form>
    </BrandModal>
  )
}
