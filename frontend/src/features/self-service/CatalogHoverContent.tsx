import { BookOpen, Clock, Layers, Award } from 'lucide-react'
import { getCourse } from '../../api/learning'
import type { CourseSearchItem } from '../../api/types'
import { useQuery } from '../../hooks/useQuery'
import { moduleTypeIcon } from '../learning-management/content/courseCover'
import { hoursLabel, plural } from './catalogParts'

const SHOWN = 5

/** The side popup of a catalog card, as on Course Content: the course's facts and its content. The modules are fetched
 *  when the popup opens. */
export function CatalogHoverContent({ item }: { item: CourseSearchItem }) {
  const detail = useQuery((signal) => getCourse(item.id, signal), `catalog-hover-${item.id}`)
  const modules = detail.data?.modules ?? []
  const passScore = detail.data?.hasFinalAssessment ? detail.data.passScore : null
  return (
    <div className="chp-body">
      <div className="chp-head">
        <span className="chp-kicker">{item.category} · {item.code}</span>
        <h3 className="chp-title">{item.name}</h3>
      </div>
      <div className="chp-main">
        <div className="chp-stats">
          {item.moduleCount > 0 && <span><Layers size={13} aria-hidden="true" />{plural(item.moduleCount, 'module')}</span>}
          {hoursLabel(item.durationHours) && <span><Clock size={13} aria-hidden="true" />{hoursLabel(item.durationHours)}</span>}
          {passScore != null && <span><Award size={13} aria-hidden="true" />{passScore}% pass</span>}
          {item.level && <span><BookOpen size={13} aria-hidden="true" />{item.level}</span>}
        </div>
        {item.description && <p className="chp-desc">{item.description}</p>}
        <div className="chp-block">
          <div className="chp-heading">Course Content</div>
          {!detail.data ? <p className="chp-desc">{detail.error ? 'The course content could not be loaded.' : 'Loading…'}</p> : modules.length === 0 ? <p className="chp-desc">No modules yet</p> : (
            <ul className="chp-modules">
              {modules.slice(0, SHOWN).map((m) => {
                const Icon = moduleTypeIcon(m.type)
                return (
                  <li key={m.id}>
                    <span className="chp-module-icon"><Icon size={15} aria-hidden="true" /></span>
                    <span className="chp-module-title">{m.title}</span>
                  </li>
                )
              })}
            </ul>
          )}
          {modules.length > SHOWN && <div className="chp-more">+{modules.length - SHOWN} more modules</div>}
        </div>
      </div>
    </div>
  )
}
