import { useState } from 'react'
// import { useNavigate } from 'react-router-dom' // only the Bulk upload button used it (commented out below)
import { Alert, Button, ConfigProvider, Form, Input, Modal, Select } from 'antd'
import { KeyRound, LucideProvider, PenLine, /* Upload, */ UserPlus } from 'lucide-react'
import { createUser, getUserFilterOptions, listDepartments, listJobTitles, listReportingTo, listRoles, listUsers, resetUserPassword, updateUser } from '../../api/admin'
import type { LmsUser, RoleCode, UserInput } from '../../api/types'
import { canManageRole } from '../../auth/accountRank'
import { useAuth } from '../../auth/AuthContext'
import { Badge } from '../../components/ui/Badge'
import { BrandModal } from '../../components/ui/BrandModal'
import { ConfirmModal } from '../../components/ui/ConfirmModal'
import { FieldLabel, FormButtons, SectionTitle } from '../../components/ui/FieldLabel'
import { IconButton } from '../../components/ui/IconButton'
import { ListCard } from '../../components/ui/ListCard'
import { scrollToFirstError } from '../../components/ui/scrollToError'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { PillToolbar } from '../../components/ui/Toolbar'
import { TruncatedText } from '../../components/ui/TruncatedText'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { useSearchText, useUrlFilters } from '../../hooks/useUrlFilters'
import { CODE_MAX, NAME_MAX, PLACE_MAX, validateCode, validateName, validatePlace } from '../../utils/validation'
import { ContentTable } from '../learning-management/content/ContentTable'
import { useContentTheme } from '../learning-management/content/contentTheme'
import { Pager, ReportPage } from '../reports/reportUi'

interface FormValues extends Omit<UserInput, 'roleCode'> { roleCode: string; isActive?: boolean }

/** The field rules of utils/validation as antd form rules: the same as the API and the Excel import. */
const ruleFrom = (check: (value?: string) => string | null) => [{
  validator: (_: unknown, value?: string) => {
    const message = check(value)
    return message ? Promise.reject(new Error(message)) : Promise.resolve()
  },
}]
const placeRules = ruleFrom(validatePlace)
const codeRules = ruleFrom(validateCode)
const nameRules = ruleFrom(validateName)

/** After a failed save, bring the first invalid field into view and focus it, as the course popup does. */
const showFirstError = () => scrollToFirstError(document.querySelector<HTMLElement>('.ant-modal.brand-modal .ant-modal-body'))

/**
 * Add / Edit user, in the look of the Add Course popup (LMS Content): brand-colour header, titled sections, field labels with
 * hints, and the Cancel / save buttons above a divider. It is given the Content page's antd theme so the text sizes match.
 */
function UserFormModal({ open, user, onClose, onSaved }: { open: boolean; user: LmsUser | null; onClose: () => void; onSaved: (temporaryPassword?: string) => void }) {
  const contentTheme = useContentTheme()
  const [form] = Form.useForm<FormValues>()
  const [busy, setBusy] = useState(false)
  const notify = useNotify()
  const me = useAuth().user
  const roles = useQuery(listRoles, 'roles', open)
  // fetched each time the popup opens, so a manager added a moment ago is offered
  const reporting = useQuery(listReportingTo, 'reporting-to', open)
  const departmentList = useQuery(listDepartments, 'departments', open)
  const titles = useQuery(listJobTitles, 'job-titles', open)

  // Either an employee code or an email is required (the backend enforces the same). Used on both fields so both
  // are highlighted together, and each revalidates the other through `dependencies`.
  const eitherIdOrEmail = ({ getFieldValue }: { getFieldValue: (name: string) => unknown }) => ({
    validator: () => {
      const has = (v: unknown) => typeof v === 'string' && v.trim() !== ''
      return has(getFieldValue('employeeCode')) || has(getFieldValue('email')) || user?.employeeCode
        ? Promise.resolve()
        : Promise.reject(new Error('Enter an employee code or an email'))
    },
  })
  const eitherHint = 'Enter an employee code or an email. At least one of the two is required.'

  const submit = async (v: FormValues) => {
    setBusy(true)
    try {
      if (user) {
        const { employeeCode, ...rest } = v
        // The form has no first / middle / last name, so they are not sent: whatever is stored for them stays as it is. A
        // cleared "Reporting to" is sent as null so it is cleared, not left unchanged. A blank Employee Code is left out:
        // the API keeps the current code when none is sent.
        const changes = {
          ...rest,
          name: rest.name.trim(),
          managerUserId: rest.managerUserId ?? null,
          // cleared fields: a blank email or gender is sent as null, so it is removed rather than refused or ignored
          email: rest.email?.trim() || null,
          gender: rest.gender ?? null,
          department: rest.department ?? null,
          designation: rest.designation ?? null,
          ...(employeeCode?.trim() ? { employeeCode: employeeCode.trim() } : {}),
        }
        await updateUser(user.id, changes as Partial<UserInput> & { isActive?: boolean })
        notify.success('User updated.')
        onSaved()
      } else {
        // optional fields: blanks are left out rather than sent as ''
        const { employeeCode, email, ...others } = v
        const created = await createUser({
          ...others,
          name: others.name.trim(),
          ...(email?.trim() ? { email: email.trim() } : {}),
          ...(employeeCode?.trim() ? { employeeCode: employeeCode.trim() } : {}),
        } as UserInput)
        notify.success('User created.')
        onSaved(created.temporaryPassword)
      }
    } catch (e) {
      if (!notify.fieldErrors(form, e)) notify.error(e)
    } finally {
      setBusy(false)
    }
  }

  // A department the user already has stays on offer even when it is not in the list, so saving keeps it.
  const departmentOptions = [...new Set([...(departmentList.data ?? []), ...(user?.department ? [user.department] : [])])].map((d) => ({ value: d, label: d }))

  // The chart's job titles, by organisation. A designation the user already has stays on offer even when it is not one.
  const titleGroup = (org: string) => ({
    label: `${org} Org`,
    options: (titles.data ?? []).filter((t) => t.org === org).map((t) => ({ value: t.name, label: `${t.name} (${t.band}, ${t.grade})` })),
  })
  const unlisted = user?.designation && !(titles.data ?? []).some((t) => t.name === user.designation) ? [{ value: user.designation, label: user.designation }] : []
  const designationOptions = [titleGroup('Tech'), titleGroup('Support'), ...(unlisted.length ? [{ label: 'Current', options: unlisted }] : [])]

  const L = FieldLabel
  return (
    <ConfigProvider theme={contentTheme}>
      <LucideProvider strokeWidth={1.75}>
        <BrandModal
          open={open}
          title={user ? 'Edit User' : 'Add User'}
          subtitle={user ? `${user.name} · ${user.employeeCode ?? user.email ?? 'user'}` : 'Add a person to Sagarsoft'}
          icon={<UserPlus size={20} />}
          footer={null}
          onCancel={busy ? undefined : onClose}
          destroyOnHidden
          afterOpenChange={(o) => {
            if (!o) return
            form.setFieldsValue((user ?? { roleCode: 'employee' }) as unknown as FormValues)
          }}
        >
          <Form<FormValues>
            form={form}
            layout="vertical"
            requiredMark={false}
            validateTrigger="onBlur"
            initialValues={user ?? { roleCode: 'employee' }}
            preserve={false}
            onFinish={(v) => void submit(v)}
            onFinishFailed={showFirstError}
          >
            <div className="d-flex flex-column gap-4">
              <div className="d-flex flex-column gap-3">
                <SectionTitle>Basic Details</SectionTitle>
                <Form.Item name="name" label={<L label="Full Name" required />} rules={nameRules}>
                  <Input maxLength={NAME_MAX} placeholder="Enter full name" />
                </Form.Item>
                <div className="row g-3">
                  <div className="col-md-6">
                    <Form.Item
                      name="employeeCode"
                      label={<L label="Employee Code" hint={eitherHint} />}
                      dependencies={['email']}
                      rules={[
                        eitherIdOrEmail,
                        // the same rule as the API and the Excel import: the code is saved exactly as typed
                        ...codeRules,
                      ]}
                    >
                      <Input maxLength={CODE_MAX} placeholder="e.g. EMP-001" />
                    </Form.Item>
                  </div>
                  <div className="col-md-6">
                    <Form.Item
                      name="email"
                      label={<L label="Email" hint={eitherHint} />}
                      dependencies={['employeeCode']}
                      rules={[{ type: 'email', message: 'Enter a valid email' }, eitherIdOrEmail]}
                    >
                      <Input placeholder="name@sagarsoft.com" />
                    </Form.Item>
                  </div>
                </div>
              </div>

              <div className="d-flex flex-column gap-3">
                <SectionTitle>Role &amp; Reporting</SectionTitle>
                <div className="row g-3">
                  <div className="col-md-6">
                    <Form.Item name="roleCode" label={<L label="Role" required />} rules={[{ required: true, message: 'Required' }]}>
                      <Select aria-label="Role" loading={roles.loading} options={[...(roles.data ?? [])]
  .filter((r) => canManageRole(me?.role, r.code))
  .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  .map((r) => ({ value: r.code, label: r.name }))} />
                    </Form.Item>
                  </div>
                  {/* optional; the choices are the tenant's active admins, HR and managers, shown as "Name (Role)" */}
                  <div className="col-md-6">
                    <Form.Item name="managerUserId" label={<L label="Reporting To" optional />}>
                      <Select
                        aria-label="Reporting To"
                        allowClear
                        showSearch
                        optionFilterProp="label"
                        placeholder="Select (optional)"
                        loading={reporting.loading}
                        options={(reporting.data ?? []).filter((o) => o.id !== user?.id).map((o) => ({ value: o.id, label: `${o.name} (${o.roleName})` }))}
                      />
                    </Form.Item>
                  </div>
                  {user && (
                    <div className="col-md-6">
                      <Form.Item name="isActive" label={<L label="Status" />}>
                        <Select aria-label="Status" options={[{ value: true, label: 'Active' }, { value: false, label: 'Inactive' }]} />
                      </Form.Item>
                    </div>
                  )}
                </div>
              </div>

              <div className="d-flex flex-column gap-3">
                <SectionTitle>Work Details</SectionTitle>
                <div className="row g-3">
                  <div className="col-md-6"><Form.Item name="location" label={<L label="Location" optional />} rules={placeRules}><Input maxLength={PLACE_MAX} placeholder="Enter location" /></Form.Item></div>
                  <div className="col-md-6"><Form.Item name="department" label={<L label="Department" optional />}><Select aria-label="Department" allowClear showSearch placeholder="Select department" loading={departmentList.loading} options={departmentOptions} /></Form.Item></div>
                  <div className="col-md-6"><Form.Item name="designation" label={<L label="Designation" optional hint="The job title from the bands and grades chart." />}><Select aria-label="Designation" allowClear showSearch optionFilterProp="label" placeholder="Select designation" loading={titles.loading} options={designationOptions} /></Form.Item></div>
                  <div className="col-md-6">
                    <Form.Item name="gender" label={<L label="Gender" optional />}>
                      <Select aria-label="Gender" allowClear placeholder="Select gender" options={[{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }, { value: 'other', label: 'Other' }]} />
                    </Form.Item>
                  </div>
                </div>
              </div>

              <FormButtons>
                <Button onClick={onClose} disabled={busy}>Cancel</Button>
                <Button type="primary" htmlType="submit" loading={busy} disabled={busy}>
                  {busy ? 'Saving…' : user ? 'Save Changes' : 'Create User'}
                </Button>
              </FormButtons>
            </div>
          </Form>
        </BrandModal>
      </LucideProvider>
    </ConfigProvider>
  )
}

/** Every text cell: shown in full, breaking onto more lines inside its own fixed-width column (even a long word) instead of ending in "…". */
const oneLine = (v?: string | null) => (v ? <TruncatedText>{v}</TruncatedText> : <span className="tenant-muted">-</span>)

/** Below this width the Users table scrolls sideways inside its card (the page itself never does). */
const USERS_SCROLL_X = 1180

/** The platform tables' dot pill, as on the report pages. */
const StatusPill = ({ active }: { active: boolean }) => (
  <span className={`tenant-status is-${active ? 'green' : 'slate'}`}><span className="dot" />{active ? 'Active' : 'Inactive'}</span>
)

/** Admin Panel > Users, laid out like the report pages: one card with the toolbar and filters on top, the table, then the pager. */
export default function UsersTab() {
  const { values, set, page, pageSize } = useUrlFilters({ q: '', roleCode: '', isActive: '', location: '', department: '' })
  const query = { q: values.q, roleCode: values.roleCode, isActive: values.isActive, location: values.location, department: values.department, page, pageSize }
  const key = JSON.stringify(query)
  const users = useQuery((signal) => listUsers(query, signal), key)
  const roles = useQuery(listRoles, 'roles')
  const me = useAuth().user
  const roleName = (code: RoleCode) => roles.data?.find((r) => r.code === code)?.name ?? code
  const filterOptions = useQuery(getUserFilterOptions, 'user-filter-options')
  const locations = filterOptions.data?.locations ?? []
  const departments = filterOptions.data?.departments ?? []
  const notify = useNotify()
  const [search, setSearch] = useSearchText(values.q, (q) => set({ q }))

  const [editing, setEditing] = useState<LmsUser | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [resetFor, setResetFor] = useState<LmsUser | null>(null)
  const [secret, setSecret] = useState<{ title: string; password: string } | null>(null)

  const { data, loading, error, refetch } = users
  const rows = data?.items ?? []
  const total = data?.total ?? 0
  const anyFilter = Boolean(values.q || values.roleCode || values.isActive || values.location || values.department)

  // Shares of the table's width, as the Learning Progress Report sizes its columns: the table fills its card (the
  // Actions column keeps its own fixed width) and only scrolls sideways on narrower screens (USERS_SCROLL_X).
  const columns = [
    { title: 'Name', width: '12%', dataIndex: 'name', render: oneLine },
    { title: 'Employee Code', width: '8%', dataIndex: 'employeeCode', render: oneLine },
    { title: 'Email', width: '13%', dataIndex: 'email', render: oneLine },
    { title: 'Role', width: '8%', dataIndex: 'roleCode', render: (r: RoleCode) => <Badge tone="purple">{roleName(r)}</Badge> },
    { title: 'Location', width: '8%', dataIndex: 'location', render: oneLine },
    { title: 'Department', width: '9%', dataIndex: 'department', render: oneLine },
    { title: 'Designation', width: '10%', dataIndex: 'designation', render: oneLine },
    { title: 'Reporting To', width: '10%', dataIndex: 'managerName', render: oneLine },
    { title: 'Status', width: '10%', className: 'col-center', dataIndex: 'isActive', render: (a: boolean) => <StatusPill active={a} /> },
    {
      title: 'Actions',
      key: 'actions',
      fixed: 'right' as const,
      render: (_: unknown, u: LmsUser) => !canManageRole(me?.role, u.roleCode) ? (
        <div className="d-flex justify-content-center"><span className="tenant-muted" title={`Only a higher role can manage this ${roleName(u.roleCode)} account`}>-</span></div>
      ) : (
        <div className="d-flex justify-content-center gap-2">
          <IconButton icon={<PenLine size={17} />} title="Edit User" ariaLabel={`Edit ${u.name}`} tone="neutral" onClick={() => { setEditing(u); setFormOpen(true) }} />
          <IconButton icon={<KeyRound size={17} />} title="Reset Password" ariaLabel={`Reset password for ${u.name}`} tone="neutral" onClick={() => setResetFor(u)} />
        </div>
      ),
    },
  ]

  return (
    <ReportPage>
      <ListCard className="audit-list wrap-heads">
        <h6 className="visually-hidden">Users</h6>
        <PillToolbar
          query={search}
          onQueryChange={setSearch}
          searchPlaceholder="Search name or code"
          searchLabel="Search"
          newLabel="Add User"
          onNew={() => { setEditing(null); setFormOpen(true) }}
          // Bulk upload button hidden for now (the Bulk Upload tab is still reachable from its own tab):
          // extra={<Button icon={<Upload size={14} />} onClick={() => navigate('/admin?tab=bulk')}>Bulk Upload</Button>}
        >
          <Select
            size="small"
            allowClear
            placeholder="Role"
            aria-label="Filter by Role"
            style={{ width: 170 }}
            value={values.roleCode || undefined}
            onChange={(v) => set({ roleCode: v ?? '' })}
            options={[...(roles.data ?? [])]
  .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  .map((r) => ({ value: r.code, label: r.name }))}
          />
          <Select
            size="small"
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="Location"
            aria-label="Filter by Location"
            style={{ width: 170 }}
            loading={filterOptions.loading}
            value={values.location || undefined}
            onChange={(v) => set({ location: v ?? '' })}
            options={locations.map((l) => ({ value: l, label: l }))}
          />
          <Select
            size="small"
            allowClear
            showSearch
            optionFilterProp="label"
            placeholder="Department"
            aria-label="Filter by Department"
            style={{ width: 170 }}
            loading={filterOptions.loading}
            value={values.department || undefined}
            onChange={(v) => set({ department: v ?? '' })}
            options={departments.map((d) => ({ value: d, label: d }))}
          />
          <Select
            size="small"
            allowClear
            placeholder="Status"
            aria-label="Filter by Status"
            style={{ width: 170 }}
            value={values.isActive || undefined}
            onChange={(v) => set({ isActive: v ?? '' })}
            options={[{ value: 'true', label: 'Active' }, { value: 'false', label: 'Inactive' }]}
          />
        </PillToolbar>

        {loading && !data ? <LoadingBlock /> : error && !data ? <ErrorBlock error={error} onRetry={refetch} /> : (
          <>
            <ContentTable<LmsUser>
              rowKey="id"
              scroll={{ x: USERS_SCROLL_X }}
              columns={columns}
              dataSource={rows}
              loading={loading}
              pagination={false}
              locale={{ emptyText: anyFilter ? 'No users match these filters — try adjusting your search or clearing a filter.' : 'No users found.' }}
            />
            {total > 0 && (
              <Pager
                page={data?.page ?? page}
                pageSize={data?.pageSize ?? pageSize}
                total={total}
                shown={rows.length}
                onPage={(p) => set({ page: String(p) })}
                onPageSize={(s) => set({ pageSize: String(s) })}
              />
            )}
          </>
        )}
      </ListCard>

      <UserFormModal
        open={formOpen}
        user={editing}
        onClose={() => setFormOpen(false)}
        onSaved={(pw) => {
          setFormOpen(false)
          users.refetch()
          if (pw) setSecret({ title: 'User Created', password: pw })
        }}
      />

      <ConfirmModal
        open={!!resetFor}
        title="Reset Password"
        okText="Reset Password"
        danger
        onCancel={() => setResetFor(null)}
        onConfirm={async () => {
          try {
            const r = await resetUserPassword(resetFor!.id)
            setSecret({ title: `Password reset for ${resetFor!.name}`, password: r.temporaryPassword })
            setResetFor(null)
          } catch (e) { notify.error(e) }
        }}
      >
        Reset the password for {resetFor?.name}? Their current sessions will be signed out.
      </ConfirmModal>

      <Modal centered open={!!secret} title={secret?.title} footer={<Button type="primary" onClick={() => setSecret(null)}>Done</Button>} onCancel={() => setSecret(null)}>
        <Alert type="warning" showIcon message="Share this temporary password securely. It is shown only once." className="mb-3" />
        <Input.Password readOnly visibilityToggle value={secret?.password} aria-label="Temporary Password" />
      </Modal>
    </ReportPage>
  )
}
