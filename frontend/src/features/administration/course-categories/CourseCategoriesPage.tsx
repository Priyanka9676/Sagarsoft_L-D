import { useState } from 'react'
import { Tabs } from '../../../components/ui/Tabs'
import { CategoryList } from './components/CategoryList'
import { MasterList } from './components/MasterList'

const TABS = [
  { key: 'categories', label: 'Categories' },
  { key: 'grades', label: 'Grades' },
  { key: 'bands', label: 'Bands' },
] as const
type TabKey = (typeof TABS)[number]['key']

/** Admin Panel > Course Categories: the lists courses are tagged from. */
export default function CourseCategoriesPage() {
  const [tab, setTab] = useState<TabKey>('categories')
  return (
    <>
      <Tabs tabs={[...TABS]} active={tab} onChange={(key) => setTab(key as TabKey)} />
      {tab === 'categories' ? <CategoryList /> : <MasterList key={tab} kind={tab} />}
    </>
  )
}
