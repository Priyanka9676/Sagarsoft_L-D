import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Form, Input } from 'antd'
import { Download, Eye, Pencil, Plus, RotateCcw, Search, ShieldCheck, Trash2 } from 'lucide-react'
import {
  adminPolicies, createPolicy, downloadVersion, getPolicy, downloadVersionVideo, policyFilters, removePolicy, restorePolicy, versionFile,
  versionVideo, type AdminPolicy,
} from '../../api/hrPolicies'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { BrandModal } from '../../components/ui/BrandModal'
import { confirmDialog } from '../../components/ui/confirmOptions'
import { FieldLabel, FormButtons, SectionTitle } from '../../components/ui/FieldLabel'
import { IconButton } from '../../components/ui/IconButton'
import { ListCard } from '../../components/ui/ListCard'
import { EmptyBlock, ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { TruncatedText } from '../../components/ui/TruncatedText'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { useUrlFilters } from '../../hooks/useUrlFilters'
import { ContentLook } from '../learning-management/content/ContentLook'
import { ContentTable } from '../learning-management/content/ContentTable'
import { matches, Pager, ReportPage } from '../reports/reportUi'
import {
  CategoryField, DepartmentField, DescriptionField, FileFields, LocationField, MandatoryField, PolicyNameField, toFormData,
  type DetailValues, type FileValues,
} from './policyForm'
import { day, isPreviewable, ListHead, MandatoryBadge, PolicyMedia, PolicyStatusBadge, PreviewModal } from './policyParts'

/** A row's preview. Written content is not in the list, so a policy that has some is read first. */
function ListPreview({ row, onClose }: { row: AdminPolicy; onClose: () => void }) {
  const versionId = row.versionId!
  const detail = useQuery((signal) => getPolicy(row.id, signal), `policy-preview-detail-${row.id}-${versionId}`, row.hasContent)
  const content = detail.data?.versions.find((v) => v.id === versionId)?.content ?? null
  return (
    <PreviewModal title={row.policyName} onClose={onClose}>
      {row.hasContent && !detail.data ? (
        detail.error ? <ErrorBlock error={detail.error} onRetry={detail.refetch} /> : <LoadingBlock />
      ) : (
        <PolicyMedia
          loadKey={`policy-preview-${versionId}`}
          document={row.fileName ? {
            name: row.fileName, load: (signal) => versionFile(versionId, signal),
            onDownload: () => downloadVersion(versionId, row.fileName!),
          } : null}
          video={row.videoName ? {
            name: row.videoName, load: (signal) => versionVideo(versionId, signal),
            onDownload: () => downloadVersionVideo(versionId, row.videoName!),
          } : null}
          videoUrl={row.videoUrl}
          content={content}
        />
      )}
    </PreviewModal>
  )
}

type CreateValues = DetailValues & FileValues & { policyNumber: string }

function CreatePolicyModal({ onClose }: { onClose: () => void }) {
  const [form] = Form.useForm<CreateValues>()
  const [busy, setBusy] = useState(false)
  const notify = useNotify()
  const navigate = useNavigate()
  const filters = useQuery((signal) => policyFilters(signal), 'policy-filters')

  const submit = async () => {
    const values = await form.validateFields().catch(() => null) // the fields show what is missing
    if (!values) return
    setBusy(true)
    try {
      const created = await createPolicy(toFormData(values))
      notify.success('Policy created as version 1.0 (Draft).')
      navigate(`/hr-policy-admin/${created.id}`)
    } catch (e) {
      if (!notify.fieldErrors(form, e)) notify.error(e) // what was typed is kept
    } finally {
      setBusy(false)
    }
  }

  return (
    // laid out as the Course Content popup: its width, a subtitle, titled sections 24px apart, 16px between fields
    <BrandModal
      open
      title="Create New Policy"
      subtitle="Starts as version 1.0 (Draft) until it is reviewed and published"
      icon={<ShieldCheck size={20} />}
      footer={null}
      onCancel={busy ? undefined : onClose}
      destroyOnHidden
    >
      <Form<CreateValues> form={form} layout="vertical" requiredMark={false} initialValues={{ location: '', department: '', isMandatory: false }}>
        <div className="d-flex flex-column gap-4">
          <div className="d-flex flex-column gap-3">
            <SectionTitle>Basic Details</SectionTitle>
            <div className="row g-3">
              <div className="col-md-6">
                <Form.Item name="policyNumber" label={<FieldLabel label="Policy Number" required hint="Policy Number cannot be changed after creation." />} rules={[{ required: true, whitespace: true, message: 'Policy Number is required.' }]}>
                  <Input maxLength={60} placeholder="e.g. HR-POL-001" />
                </Form.Item>
              </div>
              <div className="col-md-6"><PolicyNameField /></div>
            </div>
            <CategoryField />
            <DescriptionField />
          </div>

          <div className="d-flex flex-column gap-3">
            <SectionTitle>Applies To</SectionTitle>
            <div className="row g-3">
              <div className="col-md-6"><LocationField filters={filters.data} /></div>
              <div className="col-md-6"><DepartmentField filters={filters.data} /></div>
            </div>
            <MandatoryField />
          </div>

          <div className="d-flex flex-column gap-3">
            <SectionTitle>Policy Document</SectionTitle>
            <FileFields documentLabel="Policy Document (v1.0)" missing="Add a policy document or a video." />
          </div>

          <FormButtons>
            <Button onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="primary" loading={busy} onClick={submit}>Create Policy</Button>
          </FormButtons>
        </div>
      </Form>
    </BrandModal>
  )
}

/** All the tenant's policies, with the status of each one's latest version. Typing narrows the page; Enter searches. */
export default function PolicyAdminPage() {
  const { has, user } = useAuth()
  const notify = useNotify()
  const navigate = useNavigate()
  const { values, set, page, pageSize } = useUrlFilters({
    q: '', category: '', department: '', location: '', status: '', mandatoryOnly: '', includeDeleted: '',
  })
  const [term, setTerm] = useState(values.q)
  const [creating, setCreating] = useState(false)
  const [preview, setPreview] = useState<AdminPolicy | null>(null)
  const query = { ...values, page, pageSize }
  const { data, loading, error, refetch } = useQuery((signal) => adminPolicies(query, signal), JSON.stringify(query))
  const local = term.trim() === values.q ? '' : term
  const rows = (data?.items ?? []).filter((p) =>
    matches([p.policyNumber, p.policyName, p.category, p.location, p.department, p.versionNumber], local))

  const run = async (action: () => Promise<unknown>, done: string) => {
    try {
      await action()
      notify.success(done)
      refetch()
    } catch (e) {
      notify.error(e)
    }
  }
  const remove = (p: AdminPolicy) =>
    confirmDialog({
      title: 'Please Confirm',
      content: 'Remove this policy? History is preserved and it can be restored.',
      okText: 'Remove',
      okButtonProps: { danger: true },
      onOk: () => run(() => removePolicy(p.id), 'Policy removed (soft delete). History is preserved.'),
    })

  return (
    <ContentLook>
      <ReportPage>
        {/* wrap-heads: on narrower screens a heading may wrap between words, as in the Course Schedule table */}
        <ListCard className="audit-list policy-table wrap-heads">
          <ListHead icon={<ShieldCheck size={16} />} title="Policies" count={data?.total ?? 0}>
            <Input
              allowClear
              aria-label="Search Policies"
              placeholder="Search policies..."
              prefix={<Search size={14} color="var(--shell-text-400)" aria-hidden="true" />}
              style={{ width: 260 }}
              value={term}
              onChange={(e) => { setTerm(e.target.value); if (!e.target.value && values.q) set({ q: '' }) }}
              onPressEnter={() => set({ q: term.trim() })}
            />
            {has(P.policyAdmin) && <Button type="primary" icon={<Plus size={14} />} onClick={() => setCreating(true)}>New Policy</Button>}
          </ListHead>
          {error && !data ? <ErrorBlock error={error} onRetry={refetch} /> : (
            <ContentTable<AdminPolicy>
              rowKey="id"
              dataSource={rows}
              loading={loading}
              rowClassName={(p) => (p.isActive ? '' : 'policy-removed')}
              locale={{ emptyText: <EmptyBlock text={local ? 'No policies match your search — try a different term.' : 'No policies match these filters — try adjusting your search or clearing a filter.'} /> }}
              // As the Course Schedule table: every column a share of the width (no wide gap after Policy Name), one-line
              // names ending in "…" (full text on hover), secondary values muted, the status as a centred pill. Below
              // 1280px the table scrolls and Actions stays pinned on the right.
              scroll={{ x: 1280 }}
              pagination={false}
              columns={[
                { title: 'Policy Number', dataIndex: 'policyNumber', width: '11%', render: (v: string) => <TruncatedText>{v}</TruncatedText> },
                {
                  title: 'Policy Name', dataIndex: 'policyName', width: '19%',
                  render: (v: string, p) => (
                    <div className="policy-name-cell">
                      <TruncatedText>{v}</TruncatedText>
                      {!p.isActive && <span className="policy-name-note">Deleted</span>}
                    </div>
                  ),
                },
                { title: 'Category', dataIndex: 'category', width: '10%', render: (v: string | null) => <TruncatedText className="tenant-muted">{v || '-'}</TruncatedText> },
                { title: 'Location', dataIndex: 'location', width: '9%', render: (v: string | null) => <TruncatedText className="tenant-muted">{v || 'All'}</TruncatedText> },
                { title: 'Department', dataIndex: 'department', width: '10%', render: (v: string | null) => <TruncatedText className="tenant-muted">{v || 'All'}</TruncatedText> },
                { title: 'Version', dataIndex: 'versionNumber', width: '7%', render: (v: string | null) => <span className="tenant-muted">{v ? `v${v}` : '-'}</span> },
                { title: 'Status', dataIndex: 'status', width: '13%', className: 'col-center', render: (_, p) => <PolicyStatusBadge status={p.status} /> },
                { title: 'Effective Date', dataIndex: 'effectiveDate', width: '11%', render: (v: string | null) => <span className="tenant-muted text-nowrap">{day(v)}</span> },
                { title: 'Type', dataIndex: 'isMandatory', width: '10%', render: (v: boolean) => (v ? <MandatoryBadge /> : <span className="tenant-muted">Optional</span>) },
                {
                  title: 'Actions', key: 'actions', width: 164, fixed: 'right', render: (_, p) => (
                    <div className="d-inline-flex gap-1">
                      <IconButton icon={<Pencil size={14} />} title="Edit / Versions" tone="blue" onClick={() => navigate(`/hr-policy-admin/${p.id}`)} />
                      {p.versionId != null && (p.fileName || p.videoName || p.videoUrl || p.hasContent) && (
                        <>
                          <IconButton
                            icon={<Eye size={14} />} tone="purple"
                            title={p.fileName && !isPreviewable(p.fileName) ? 'Preview / Download' : 'Preview'}
                            onClick={() => setPreview(p)}
                          />
                          {p.fileName && (
                            <IconButton
                              icon={<Download size={14} />} title="Download" tone="slate"
                              onClick={() => downloadVersion(p.versionId!, p.fileName!).catch((e) => notify.error(e))}
                            />
                          )}
                        </>
                      )}
                      {p.isActive && has(P.policyAdmin) && <IconButton icon={<Trash2 size={14} />} title="Delete" tone="red" onClick={() => remove(p)} />}
                      {!p.isActive && has(P.policyAdmin) && (user?.role === 'admin' || user?.role === 'super_admin') && (
                        <IconButton icon={<RotateCcw size={14} />} title="Restore" tone="green" onClick={() => run(() => restorePolicy(p.id), 'Policy restored.')} />
                      )}
                    </div>
                  ),
                },
              ]}
            />
          )}
          {!!data?.total && (
            <Pager
              page={data.page}
              pageSize={data.pageSize}
              total={data.total}
              shown={rows.length}
              onPage={(p) => set({ page: String(p) })}
              onPageSize={(s) => set({ pageSize: String(s) })}
            />
          )}
        </ListCard>
        </ReportPage>
        {creating && <CreatePolicyModal onClose={() => setCreating(false)} />}
        {preview?.versionId != null && <ListPreview row={preview} onClose={() => setPreview(null)} />}
      </ContentLook>
    )
  }
