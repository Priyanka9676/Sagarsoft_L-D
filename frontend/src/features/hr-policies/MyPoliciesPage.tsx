import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Input } from 'antd'
import { ClipboardCheck, Search } from 'lucide-react'
import { myPolicies, type MyPolicy } from '../../api/hrPolicies'
import { ListCard } from '../../components/ui/ListCard'
import { EmptyBlock, ErrorBlock } from '../../components/ui/State'
import { TruncatedText } from '../../components/ui/TruncatedText'
import { useQuery } from '../../hooks/useQuery'
import { useUrlFilters } from '../../hooks/useUrlFilters'
import { ContentLook } from '../learning-management/content/ContentLook'
import { ContentTable } from '../learning-management/content/ContentTable'
import { RowAction } from '../learning-management/adminParts'
import { matches, Pager, ReportPage } from '../reports/reportUi'
import { day, ListHead, MandatoryBadge, PolicyStatusBadge } from './policyParts'

/** Where the employee stands: done (green, with the date under it), opened but not yet acknowledged (amber: a to-do,
 *  not an error), or not opened yet. */
function Acknowledgement({ p }: { p: MyPolicy }) {
  const [tone, text, date] = p.acknowledgedAt
    ? ['is-green', 'Acknowledged', day(p.acknowledgedAt)]
    : p.viewedAt
      ? ['is-amber', 'Viewed - Pending Acknowledgement', null]
      : ['is-slate', 'Not Reviewed', null]
  return (
    <span className={`policy-ack-state ${tone}`}>
      <span className="dot" aria-hidden="true" />
      <span>{text}{date && <span className="policy-ack-date">{date}</span>}</span>
    </span>
  )
}

/** The published policies that apply to the signed-in user. Typing narrows the page shown; Enter searches them all. */
export default function MyPoliciesPage() {
  const navigate = useNavigate()
  const { values, set, page, pageSize } = useUrlFilters({ q: '' })
  const [term, setTerm] = useState(values.q)
  const query = { q: values.q, page, pageSize }
  const { data, loading, error, refetch } = useQuery((signal) => myPolicies(query, signal), JSON.stringify(query))
  const local = term.trim() === values.q ? '' : term
  const rows = (data?.items ?? []).filter((p) => matches([p.policyNumber, p.policyName, p.category, p.versionNumber], local))
  const empty = local
    ? 'No policies match your search — try a different term.'
    : values.q
      ? `No policies match "${values.q}" — try a different search term.`
      : 'No published policies apply to you yet — check back once new policies are released for your role or department.'

  return (
    <ContentLook>
      <ReportPage>
        {/* wrap-heads: on narrower screens a heading may wrap between words, as in the Course Schedule table */}
        <ListCard className="audit-list policy-table wrap-heads">
          <ListHead icon={<ClipboardCheck size={16} />} title="General Policy Acknowledgements">
            <Input
              allowClear
              aria-label="Search Policies"
              placeholder="Search policies..."
              prefix={<Search size={14} color="var(--shell-text-400)" aria-hidden="true" />}
              style={{ width: 320 }}
              value={term}
              onChange={(e) => { setTerm(e.target.value); if (!e.target.value && values.q) set({ q: '' }) }}
              onPressEnter={() => set({ q: term.trim() })}
            />
          </ListHead>
          {error && !data ? <ErrorBlock error={error} onRetry={refetch} /> : (
            <ContentTable<MyPolicy>
              rowKey="versionId"
              dataSource={rows}
              loading={loading}
              locale={{ emptyText: <EmptyBlock text={empty} /> }}
              // As the Course Schedule table: every column a share of the width, so the room is spread evenly on any
              // screen (no wide gap after Policy Name), one-line names ending in "…" (full text on hover), the secondary
              // figures muted, the status as a centred pill.
              scroll={{ x: 1100 }}
              pagination={false}
              rowClassName="report-row"
              onRow={(p) => ({ onClick: () => navigate(`/hr-policies/view/${p.versionId}`) })}
              columns={[
                { title: 'Policy Number', dataIndex: 'policyNumber', width: '12%', render: (v: string) => <TruncatedText>{v}</TruncatedText> },
                { title: 'Policy Name', dataIndex: 'policyName', width: '21%', render: (v: string) => <TruncatedText>{v}</TruncatedText> },
                { title: 'Category', dataIndex: 'category', width: '10%', render: (v: string | null) => <TruncatedText className="tenant-muted">{v || '-'}</TruncatedText> },
                { title: 'Version', dataIndex: 'versionNumber', width: '7%', render: (v: string) => <span className="tenant-muted">v{v}</span> },
                { title: 'Effective Date', dataIndex: 'effectiveDate', width: '11%', render: (v: string | null) => <span className="tenant-muted text-nowrap">{day(v)}</span> },
                { title: 'Status', key: 'status', width: '11%', className: 'col-center', render: () => <PolicyStatusBadge status="published" /> },
                { title: 'Type', dataIndex: 'isMandatory', width: '9%', render: (v: boolean) => (v ? <MandatoryBadge /> : <span className="tenant-muted">Optional</span>) },
                { title: 'Acknowledgement', key: 'ack', width: '19%', render: (_, p) => <Acknowledgement p={p} /> },
                {
                  // the button's click reaches the row, which opens the policy (opening it here too would add a second
                  // history entry, so Back would land on the same page)
                  title: 'Action', key: 'action', width: 90, className: 'col-center',
                  render: (_, p) => <RowAction kind="view" label={`View ${p.policyName}`} onClick={() => undefined} />,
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
      </ContentLook>
    )
  }
