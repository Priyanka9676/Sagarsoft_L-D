import { Drawer } from 'antd'
import type { CourseSearchItem } from '../../api/types'
import { CatalogAdminLine } from '../enrollment-requests/components/CatalogAdminLine'
import { Cover, CourseActions, CourseState, day, hoursLabel, plural } from './catalogParts'

/** Everything about one course, read before asking for it. */
export function CatalogCourseDrawer({ item, onClose, onChanged, onKeyword }: {
  item: CourseSearchItem | null
  onClose: () => void
  onChanged: () => void
  onKeyword: (keyword: string) => void
}) {
  const facts: [string, string | null | undefined][] = item ? [
    ['Duration', hoursLabel(item.durationHours)],
    ['Delivery Mode', item.deliveryMode],
    ['Language', item.language],
    ['Instructor', item.instructorName],
    ['Modules', item.moduleCount ? String(item.moduleCount) : ''],
    ['Learners', plural(item.learnerCount, 'learner')],
    ['Rating', item.rating == null ? 'No ratings yet' : `${item.rating.toFixed(1)} out of 5 (${item.ratingCount})`],
    ['Published', day(item.publishedAt)],
    ['Bands', item.bands?.join(', ')],
    ['Grades', item.grades?.join(', ')],
  ] : []
  return (
    <Drawer open={!!item} onClose={onClose} size={520} title="Course Details" destroyOnHidden>
      {item && (
        <div className="catalog-detail">
          <div className="catalog-detail-cover"><Cover item={item} /></div>
          <div className="catalog-card-head">
            <span className="catalog-code">{item.code}</span>
            <CourseState item={item} always />
          </div>
          <h2 className="catalog-detail-name">{item.name}</h2>
          <div className="catalog-category">{item.category}{item.level && <span className="catalog-level">{item.level}</span>}</div>
          <CatalogAdminLine item={item} />
          <CourseActions item={item} onChanged={onChanged} />
          {item.description && <p className="catalog-detail-desc">{item.description}</p>}
          <dl className="catalog-detail-facts">
            {facts.filter(([, value]) => value).map(([label, value]) => (
              <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
            ))}
          </dl>
          {!!item.keywords?.length && (
            <div className="catalog-keywords" aria-label="Keywords">
              {item.keywords.map((k) => <button key={k} type="button" onClick={() => onKeyword(k)}>#{k}</button>)}
            </div>
          )}
        </div>
      )}
    </Drawer>
  )
}
