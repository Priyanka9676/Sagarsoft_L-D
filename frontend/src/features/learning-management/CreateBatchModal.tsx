import { useState } from 'react'
import { Alert, Button, DatePicker, Form, Input } from 'antd'
import { Select } from '../../components/ui/Select'
import dayjs, { type Dayjs } from 'dayjs'
import { Layers } from 'lucide-react'
import { TenantRing } from '../../components/ui/TenantLoader'
import { ApiError, asItems } from '../../api/client'
import { getUserFilterOptions, listAllUsers, listJobTitles } from '../../api/admin'
import { createBatch, createBatches, listContentCourses } from '../../api/learning'
import type { LmsUser, UsersPage } from '../../api/types'
import { BrandModal } from '../../components/ui/BrandModal'
import { FieldLabel, FormButtons } from '../../components/ui/FieldLabel'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { chartChoices } from './chartChoices'
import { EMPTY_LEARNERS, UserMultiSelect, learnerCount, type Learners } from './UserMultiSelect'

const ALL_LEARNERS: Learners = { all: true, userIds: [], excluded: [] }
const MAX_EXPLICIT = 5000 // the API accepts at most 5000 explicit userIds
const MAX_COURSES = 20 // and at most 20 courses at once

interface Values { courseIds: number[]; org: string; name: string; range: [Dayjs, Dayjs]; dueDate?: Dayjs; learners: Learners }
const FMT = 'YYYY-MM-DD'
const ALL = 'ALL'
// letters, digits, - and _ ; words separated by single spaces (no leading/trailing/double spaces)
const batchNameRegex = /^[A-Za-z0-9_-]+(?: [A-Za-z0-9_-]+)*$/

/**
 * Create a batch for one course, or one for each of several. The form never produces a batchId: the backend generates it
 * and returns it (`onCreated` gets null after several).
 */
export function CreateBatchModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (batchId: string | null) => void }) {
  const [form] = Form.useForm<Values>()
  const [busy, setBusy] = useState(false)
  const notify = useNotify()
  // Only Active courses can get a batch (the tenant's own and the ones assigned to it).
  const courses = useQuery((s) => listContentCourses({ status: 'Active' }, s), 'content-courses-active', open)
  const courseIds = Form.useWatch('courseIds', form) ?? []
  // Organisation is chosen first (no "All"); location, department, band and grade follow it
  const org = Form.useWatch('org', form) ?? ''
  const hasOrg = org !== ''
  const chosen = courseIds.length > 0 && hasOrg
  const several = courseIds.length > 1
  // who is already assigned is shown only for a single course; with several the server leaves them out course by course
  const courseId = courseIds.length === 1 ? courseIds[0] : undefined
  // 'all' = every eligible employee in the location/department; 'specific' = only the ones picked below
  const [assignType, setAssignType] = useState<'all' | 'specific'>('specific')
  const picked = Form.useWatch('learners', form) ?? EMPTY_LEARNERS
  const learners = assignType === 'all' ? ALL_LEARNERS : picked

  const [location, setLocation] = useState(ALL)
  // several departments / bands / grades may be picked; none picked = all of them
  const [pickedDepartments, setPickedDepartments] = useState<string[]>([])
  const [bands, setBands] = useState<string[]>([])
  const [grades, setGrades] = useState<string[]>([])
  const [search, setSearch] = useState('')
  const [viewAssigned, setViewAssigned] = useState(false)
  const [known, setKnown] = useState<Record<number, LmsUser>>({})
  // eligible total for course+location+department WITHOUT the search text: that is what "select all" submits
  const [base, setBase] = useState<{ key: string; n: number } | null>(null)
  const q = search.trim().toLowerCase() // the search is local: every employee of the scope is already loaded

  const filterOptions = useQuery(getUserFilterOptions, 'user-filter-options', open)
  const locations = filterOptions.data?.locations ?? []
  const departments = filterOptions.data?.departments ?? []
  // Organisation -> band -> grade: each offers only what has a job title on the chart under the choice before it
  const titles = useQuery(listJobTitles, 'job-titles', open)
  const chartFor = (o: string, b: string[]) => chartChoices(
    titles.data ?? [], filterOptions.data?.bands ?? [], filterOptions.data?.grades ?? [], o || null, b,
  )
  const chart = chartFor(org, bands)
  const band = bands.join(',') || undefined
  const grade = grades.join(',') || undefined
  const department = pickedDepartments.join(',') || undefined
  // Categories only narrow the courses offered.
  const [chosenCategories, setChosenCategories] = useState<string[]>([])
  const categories = [...new Set(asItems(courses.data).map((c) => c.category).filter(Boolean))].sort()
  const offered = asItems(courses.data).filter((c) => !chosenCategories.length || chosenCategories.includes(c.category))

  // Every employee of the chosen course/location/department/band/grade is loaded (all pages); the search box filters locally.
  const listQuery = {
    location: location === ALL ? undefined : location,
    department,
    org: org || undefined,
    band,
    grade,
    courseId,
    isActive: 'true',
  }
  const scopeKey = `${courseIds.join(',')}|${location}|${department}|${org}|${band}|${grade}`
  const users = useQuery<UsersPage | null>(async (signal) => {
    if (!chosen) return null
    const r = await listAllUsers(listQuery, signal)
    setKnown((k) => ({ ...k, ...Object.fromEntries(r.items.map((u) => [u.id, u])) }))
    if (r.eligibleCount != null) setBase({ key: scopeKey, n: r.eligibleCount })
    return r
  }, `batch-users-${scopeKey}`, open && chosen)

  const visibleUsers = (users.data?.items ?? []).filter(
    (u) => !q || `${u.name} ${u.employeeCode ?? ''}`.toLowerCase().includes(q),
  )

  const assignedCount = courseId != null ? users.data?.assignedCount : undefined
  const allCount = several ? (users.loading ? undefined : users.data?.total) : base?.key === scopeKey ? base.n : undefined
  const selected = learnerCount(learners, allCount)
  // 'All employees': the count is not known until the scope's employees have loaded (never show a made-up 0 meanwhile)
  const counting = chosen && users.loading

  // Anything that changes who "all eligible" means (or whose assigned flags are valid) drops the selection.
  const clearLearners = () => form.setFieldValue('learners', EMPTY_LEARNERS)
  const changeLocation = (v: string) => { setLocation(v); clearLearners() }
  // A course of another category is no longer offered, so it cannot stay chosen.
  const changeCategories = (v: string[]) => {
    setChosenCategories(v)
    const kept = courseIds.filter((id) => v.includes(asItems(courses.data).find((c) => c.id === id)?.category ?? ''))
    if (v.length && kept.length < courseIds.length) {
      form.setFieldValue('courseIds', kept)
      clearLearners()
    }
  }
  const changeDepartments = (v: string[]) => { setPickedDepartments(v); clearLearners() }
  // a choice further up can leave one below without a job title: those are dropped, the rest stay picked
  const keepGrades = (o: string, b: string[]) => {
    const offeredGrades = chartFor(o, b).grades.map((g) => g.name)
    setGrades((now) => now.filter((g) => offeredGrades.includes(g)))
  }
  const changeOrg = (v: string) => {
    const kept = bands.filter((b) => chartFor(v, []).bands.includes(b))
    setBands(kept); keepGrades(v, kept); clearLearners()
  }
  // a grade only means something inside a band, so clearing the bands clears the grades too
  const changeBands = (v: string[]) => { setBands(v); if (v.length) keepGrades(org, v); else setGrades([]); clearLearners() }
  const changeGrades = (v: string[]) => { setGrades(v); clearLearners() }
  const changeAssignType = (v: 'all' | 'specific') => { setAssignType(v); setSearch(''); clearLearners() }

  const reset = () => {
    form.resetFields()
    setChosenCategories([])
    setLocation(ALL)
    setPickedDepartments([])
    setBands([])
    setGrades([])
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
    const scope = { location, department: department ?? ALL, org, band, grade, excludeUserIds: l.excluded }
    if (several) return scope // each course takes those of the scope who do not have it yet
    const loaded = users.data?.items ?? []
    const truncated = (users.data?.total ?? 0) > loaded.length
    const ids = loaded.filter((u) => !u.alreadyAssigned && !l.excluded.includes(u.id)).map((u) => u.id)
    return !truncated && ids.length > 0 && ids.length <= MAX_EXPLICIT
      ? { userIds: ids }
      : scope
  }

  const submit = async () => {
    const v = await form.validateFields()
    setBusy(true)
    try {
      const l = assignType === 'all' ? ALL_LEARNERS : (v.learners ?? EMPTY_LEARNERS)
      const input = {
        name: v.name.trim(),
        startDate: v.range[0].format(FMT),
        endDate: v.range[1].format(FMT),
        dueDate: v.dueDate?.format(FMT),
        ...recipients(l),
      }
      if (v.courseIds.length === 1) {
        const r = await createBatch({ courseId: v.courseIds[0], ...input })
        notify.success(`Batch created: ${r.addedCount} added, ${r.skippedCount} skipped (already assigned)`)
        reset()
        onCreated(r.batchId)
      } else {
        const r = await createBatches({ courseIds: v.courseIds, ...input })
        const none = r.skippedCourses.length ? `. No batch for ${r.skippedCourses.join(', ')}: nobody left to add` : ''
        notify.success(`${r.batches.length} ${r.batches.length === 1 ? 'batch' : 'batches'} created: ${r.addedCount} added, ${r.skippedCount} skipped (already assigned)${none}`)
        reset()
        onCreated(null)
      }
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
      <Form<Values> form={form} layout="vertical" requiredMark={false} initialValues={{ learners: EMPTY_LEARNERS, courseIds: [] }} className="d-flex flex-column gap-3">
        <Form.Item label="Category" htmlFor="batch-category">
          <Select
            id="batch-category"
            aria-label="Category"
            mode="multiple"
            allowClear
            placeholder="All"
            value={chosenCategories}
            onChange={changeCategories}
            options={categories.map((c) => ({ value: c, label: c }))}
          />
        </Form.Item>
        <Form.Item
          name="courseIds"
          label={<FieldLabel label="Course" required />}
          rules={[{ required: true, type: 'array', message: 'Choose a course' }]}
          extra={several ? 'Each course gets its own batch with the same name, dates and learners.' : undefined}
        >
          <Select
            aria-label="Course"
            mode="multiple"
            allowClear
            maxCount={MAX_COURSES}
            showSearch
            optionFilterProp="label"
            loading={courses.loading}
            suffixIcon={courses.loading ? <TenantRing size={16} /> : undefined}
            placeholder="Select one or more courses"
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

        <Form.Item
          name="org"
          label={<FieldLabel label="Organisation" required />}
          htmlFor="batch-org"
          rules={[{ required: true, message: 'Choose an organisation' }]}
          extra={hasOrg ? undefined : 'Choose the organisation first, then the location, department, band and grade.'}
        >
          <Select
            id="batch-org"
            aria-label="Organisation"
            placeholder="Select an organisation"
            onChange={changeOrg}
            loading={titles.loading}
            suffixIcon={titles.loading ? <TenantRing size={16} /> : undefined}
            options={chart.orgs.map((o) => ({ value: o, label: `${o} Org` }))}
          />
        </Form.Item>

        <div className="row g-3">
          <div className="col-12 col-md-6">
            <Form.Item label="Location" htmlFor="batch-location">
              <Select
                id="batch-location"
                aria-label="Location"
                disabled={!hasOrg}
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
                mode="multiple"
                allowClear
                disabled={!hasOrg}
                placeholder="All"
                maxTagCount="responsive"
                value={pickedDepartments}
                onChange={changeDepartments}
                showSearch
                optionFilterProp="label"
                loading={filterOptions.loading}
                suffixIcon={filterOptions.loading ? <TenantRing size={16} /> : undefined}
                options={departments.map((d) => ({ value: d, label: d }))}
              />
            </Form.Item>
          </div>
        </div>

        <div className="row g-3">
          <div className="col-12 col-md-6">
            <Form.Item label="Band" htmlFor="batch-band">
              <Select
                id="batch-band"
                aria-label="Band"
                mode="multiple"
                allowClear
                disabled={!hasOrg}
                placeholder="All"
                maxTagCount="responsive"
                value={bands}
                onChange={changeBands}
                loading={filterOptions.loading}
                suffixIcon={filterOptions.loading ? <TenantRing size={16} /> : undefined}
                options={chart.bands.map((b) => ({ value: b, label: b }))}
              />
            </Form.Item>
          </div>
          <div className="col-12 col-md-6">
            <Form.Item label="Grade" htmlFor="batch-grade" extra={hasOrg && !bands.length ? 'Pick a band first: the grades depend on it.' : undefined}>
              <Select
                id="batch-grade"
                aria-label="Grade"
                mode="multiple"
                allowClear
                disabled={!hasOrg || !bands.length}
                placeholder="All"
                maxTagCount="responsive"
                // the list shows the job titles; a picked grade is only its short name
                optionLabelProp="value"
                value={grades}
                onChange={changeGrades}
                loading={filterOptions.loading}
                suffixIcon={filterOptions.loading ? <TenantRing size={16} /> : undefined}
                popupMatchSelectWidth={false}
                // one band: the job titles at that grade; several bands: which of them have the grade
                options={chart.grades.map((g) => ({
                  value: g.name,
                  label: g.titles.length ? `${g.name} · ${g.titles.join(', ')}` : g.inBands.length ? `${g.name} · ${g.inBands.join(', ')}` : g.name,
                }))}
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
              !chosen
                ? 'Choose an organisation and a course to see how many employees will be added.'
                : counting
                  ? 'Counting employees…'
                  : several
                    ? `Up to ${allCount ?? 0} employee${allCount === 1 ? '' : 's'} will be added to each of the ${courseIds.length} batches`
                    : `${allCount ?? 0} employee${allCount === 1 ? '' : 's'} will be added${assignedCount ? ` | ${assignedCount} already assigned (skipped)` : ''}`
            }
            description={several
              ? 'Every eligible employee in the selected location, department, organisation, band and grade is added. Anyone already assigned to a course is left out of its batch.'
              : 'Every eligible employee in the selected location, department, organisation, band and grade is added to this batch.'}
          />
        ) : (
          <Form.Item
            name="learners"
            label={<FieldLabel label="Learners" required />}
            rules={[{
              validator: (_r, v: Learners | undefined) =>
                (v?.userIds.length ?? 0) >= 1 ? Promise.resolve() : Promise.reject(new Error('Select at least one learner')),
            }]}
            extra={!chosen
              ? 'Choose an organisation and a course to see which learners can be added.'
              : several ? 'Anyone already assigned to one of the courses is left out of that course\u2019s batch.' : undefined}
          >
            <UserMultiSelect
              users={visibleUsers}
              known={known}
              loading={users.loading}
              disabled={!chosen}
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
          <Button type="primary" loading={busy} disabled={selected < 1} onClick={submit}>{several ? `Create ${courseIds.length} Batches` : 'Create Batch'}</Button>
        </FormButtons>
      </Form>
    </BrandModal>
  )
}
