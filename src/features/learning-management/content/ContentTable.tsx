import { useState } from 'react'
import { Table } from 'antd'
import type { TableProps } from 'antd'

const ACTIONS_WIDTH = 160

/**
 * The app's one table (Ant Design Table), styled like the Tenants table (`tenant-table`): compact rows,
 * 10 per page with a footer (total on the left, page buttons on the right), horizontal scroll on narrow
 * screens, left-aligned header + cells (a column can still set its own `align`). Pass `serial` to add a leading
 * "S.No" row-number column that keeps counting across pages. Put it in a `<ListCard>` under a `<Toolbar>` for the standard
 * list look.
 */
export function ContentTable<T extends object>({
  pageSize = 10,
  columns,
  pagination,
  serial,
  ...props
}: TableProps<T> & { pageSize?: number; serial?: boolean }) {
  const [page, setPage] = useState(1)
  const paged = pagination !== false
  const pager = pagination === false ? undefined : pagination
  const size = pager?.pageSize ?? pageSize
  const current = pager?.current ?? page
  const showSerial = serial ?? false

  const serialColumn = {
    title: 'S.No',
    key: '__serial',
    width: 92,
    render: (_: unknown, __: T, i: number) => <span className="tenant-muted">{(current - 1) * size + i + 1}</span>,
  }

  // Every Actions column has the same width (room for 3 icon buttons) unless it sets its own (worded buttons need more),
  // and is centered (header and buttons); everything else stays left-aligned.
  const withActions = (cols: typeof columns) =>
    cols?.map((col) => ('title' in col && col.title === 'Actions' ? { ...col, width: col.width ?? ACTIONS_WIDTH, className: `${col.className ?? ''} col-center`.trim() } : col))

  // On phones the table turns into one card per row (see "tenant-table" in styles/theme.scss): every cell is labelled
  // with its column title, the first column is the card's heading, the S.No column is hidden.
  type Col = NonNullable<typeof columns>[number]
  const forCards = (cols: typeof columns) =>
    cols?.map((col: Col, i) => {
      const role = 'key' in col && col.key === '__serial' ? 'dt-serial' : i === (showSerial ? 1 : 0) ? 'dt-primary' : ''
      const label = typeof col.title === 'string' && col.title !== 'Actions' ? col.title : undefined
      return {
        ...col,
        onCell: (record: T, index?: number) => {
          const own = (col.onCell?.(record, index) ?? {}) as Record<string, unknown>
          return { ...own, 'data-label': label, className: [own.className, role].filter(Boolean).join(' ') || undefined } as ReturnType<NonNullable<Col['onCell']>>
        },
      }
    })

  const allColumns = forCards(withActions(showSerial ? [serialColumn, ...(columns ?? [])] : columns))
  // Scroll width = the fixed widths + at least 200px for each column without one, so a flexible column
  // (e.g. a name with an avatar) is never squeezed to nothing by its fixed-width neighbours.
  const scrollX = Math.max(720, (allColumns ?? []).reduce((sum, col) => sum + (typeof col.width === 'number' ? col.width : 200), 0))

  return (
    <Table<T>
      className="tenant-table"
      size="middle"
      // Fixed layout: columns keep their size when rows change (filters, paging), so headers never shift.
      // Columns without a `width` share the remaining space equally; the table scrolls sideways below ~150px a column.
      tableLayout="fixed"
      scroll={{ x: scrollX }}
      pagination={
        paged
          ? {
              pageSize: size,
              hideOnSinglePage: false,
              showSizeChanger: false,
              showTitle: false,
              showTotal: (total, [from, to]) => (total === 0 ? '0 items' : `Showing ${from}–${to} of ${total} ${total === 1 ? 'item' : 'items'}`),
              ...pager,
              onChange: (p, s) => {
                setPage(p)
                pager?.onChange?.(p, s)
              },
            }
          : false
      }
      columns={allColumns}
      {...props}
    />
  )
}
