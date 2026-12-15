import { useState } from 'react'
import { Tag } from 'antd'
import { Pencil, Plus } from 'lucide-react'
import type { CourseMaster, MasterKind } from '../../../../api/platform'
import { IconButton } from '../../../../components/ui/IconButton'
import { ListCard } from '../../../../components/ui/ListCard'
import { ErrorBlock, LoadingBlock } from '../../../../components/ui/State'
import { PillToolbar } from '../../../../components/ui/Toolbar'
import { ContentTable } from '../../../learning-management/content/ContentTable'
import { useCourseMasters } from '../hooks/useCourseMasters'
import { MASTER_WORDS } from '../types'
import { MasterModal } from './MasterModal'

/** The Grades or the Bands tab: the list, and adding / editing one. */
export function MasterList({ kind }: { kind: MasterKind }) {
  const rows = useCourseMasters(kind)
  const [editing, setEditing] = useState<CourseMaster | 'new' | null>(null)
  const word = MASTER_WORDS[kind]

  if (rows.loading && !rows.data) return <LoadingBlock />
  if (rows.error && !rows.data) return <ErrorBlock error={rows.error} onRetry={rows.refetch} />

  return (
    <ListCard>
      <PillToolbar
        query={rows.query}
        onQueryChange={rows.setQuery}
        searchPlaceholder={`Search ${kind}`}
        newLabel={`New ${word}`}
        newIcon={<Plus size={15} />}
        onNew={() => setEditing('new')}
      />
      <ContentTable<CourseMaster>
        rowKey="id"
        dataSource={rows.visible}
        loading={rows.loading}
        locale={{ emptyText: rows.query ? `No ${kind} match.` : `No ${kind} yet.` }}
        columns={[
          { title: 'Name', dataIndex: 'name' },
          {
            title: 'Status', width: 140, dataIndex: 'status',
            render: (s: CourseMaster['status']) => <Tag color={s === 'Active' ? 'green' : 'default'}>{s}</Tag>,
          },
          {
            title: 'Actions', width: 120,
            render: (_, row) => <IconButton icon={<Pencil size={14} />} title={`Edit ${word}`} tone="blue" onClick={() => setEditing(row)} />,
          },
        ]}
      />
      {editing && (
        <MasterModal
          kind={kind}
          row={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            rows.refetch()
          }}
        />
      )}
    </ListCard>
  )
}
