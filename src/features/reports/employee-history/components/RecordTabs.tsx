import type { ReactNode } from 'react'
import { Segmented } from 'antd'
import { Award, BookOpenCheck, FileCheck2 } from 'lucide-react'
import { Tabs } from '../../../../components/ui/Tabs'
import { TRAINING_FILTERS } from '../mappers'
import type { RecordTab, TrainingFilter } from '../types'

const ICONS: Record<RecordTab, ReactNode> = {
  trainings: <BookOpenCheck />,
  certificates: <Award />,
  policies: <FileCheck2 />,
}

/** The record's tab bar, with each tab's count, and on the trainings tab the quick filter (each choice with its count). */
export function RecordTabs({ tab, onTab, counts, policies, show, onShow, filterCounts }: {
  tab: RecordTab
  onTab: (tab: RecordTab) => void
  counts: { trainings: number; certificates: number; policies: string }
  /** false: the organisation has no Policy Documents, so there is no policies tab */
  policies: boolean
  show: TrainingFilter
  onShow: (f: TrainingFilter) => void
  filterCounts: Record<TrainingFilter, number>
}) {
  const tabs: { key: RecordTab; label: string }[] = [
    { key: 'trainings', label: `Trainings (${counts.trainings})` },
    { key: 'certificates', label: `Certificates (${counts.certificates})` },
    ...(policies ? [{ key: 'policies' as const, label: `Policy Acknowledgements (${counts.policies})` }] : []),
  ]
  return (
    <>
      <div className="erd-tabs">
        <Tabs variant="line" tabs={tabs} active={tab} onChange={(k) => onTab(k as RecordTab)} icons={ICONS} />
      </div>
      {tab === 'trainings' && (
        <div className="report-filters">
          <Segmented
            className="pill-filters"
            aria-label="Show Trainings"
            value={show}
            onChange={(v) => onShow(v as TrainingFilter)}
            options={TRAINING_FILTERS.map((f) => ({ value: f.value, label: `${f.label} (${filterCounts[f.value]})` }))}
          />
        </div>
      )}
    </>
  )
}
