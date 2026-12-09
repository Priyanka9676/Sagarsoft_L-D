import { useState } from 'react'
import { Plus } from 'lucide-react'
import { ListCard } from '../../../components/ui/ListCard'
import { ErrorBlock, LoadingBlock } from '../../../components/ui/State'
import { PillToolbar } from '../../../components/ui/Toolbar'
import { CategoryModal } from './components/CategoryModal'
import { CategoryTable } from './components/CategoryTable'
import { useCourseCategories } from './hooks/useCourseCategories'
import { CATEGORY_FILTERS, type CategoryEditing } from './types'

/** Admin Panel > Course Categories. Puts the pieces together: data from the hook, the table, the dialog. */
export default function CourseCategoriesPage() {
  const categories = useCourseCategories()
  const [editing, setEditing] = useState<CategoryEditing>(null)

  if (categories.loading && !categories.data) return <LoadingBlock />
  if (categories.error && !categories.data) return <ErrorBlock error={categories.error} onRetry={categories.refetch} />

  return (
    <ListCard>
      <PillToolbar
        query={categories.query}
        onQueryChange={categories.setQuery}
        searchPlaceholder="Search name or code"
        filters={CATEGORY_FILTERS}
        activeFilter={categories.filter}
        onFilterChange={categories.setFilter}
        filterLabel="Filter by Type"
        newLabel="New Category"
        newIcon={<Plus size={15} />}
        onNew={() => setEditing('new')}
      />
      <CategoryTable rows={categories.visible} loading={categories.loading} onEdit={setEditing} />
      {editing && (
        <CategoryModal
          category={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            categories.refetch()
          }}
        />
      )}
    </ListCard>
  )
}
