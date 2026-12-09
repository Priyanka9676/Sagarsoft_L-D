import { Tag } from 'antd'
import { Pencil } from 'lucide-react'
import type { CourseCategory } from '../../../../api/platform'
import { IconButton } from '../../../../components/ui/IconButton'
import { ContentTable } from '../../../learning-management/content/ContentTable'

interface Props {
  rows: CourseCategory[]
  loading: boolean
  onEdit: (category: CourseCategory) => void
}

/** The categories table. Display only: the rows come in, the edit click goes out. */
export function CategoryTable({ rows, loading, onEdit }: Props) {
  return (
    <ContentTable<CourseCategory>
      rowKey="id"
      dataSource={rows}
      loading={loading}
      locale={{ emptyText: 'No categories match.' }}
      columns={[
        { title: 'Code', width: 100, dataIndex: 'code' },
        { title: 'Name', dataIndex: 'name' },
        { title: 'Type', width: 190, dataIndex: 'type' },
        { title: 'Description', dataIndex: 'description' },
        {
          title: 'Status', width: 120, dataIndex: 'status',
          render: (s: CourseCategory['status']) => <Tag color={s === 'Active' ? 'green' : 'default'}>{s}</Tag>,
        },
        {
          title: 'Actions',
          render: (_, c) => <IconButton icon={<Pencil size={14} />} title="Edit Category" tone="blue" onClick={() => onEdit(c)} />,
        },
      ]}
    />
  )
}
