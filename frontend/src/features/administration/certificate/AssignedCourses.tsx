import { Popover } from 'antd'
import { BookOpen } from 'lucide-react'
import { TruncatedText } from '../../../components/ui/TruncatedText'

/**
 * The courses a template is assigned to, as a "9 courses" chip; hovering (or clicking) it lists them, one per line
 * (as on Kanvas's Certificates page). The list's Assigned Courses column and the editor's header both use it.
 */
export function AssignedCoursesChip({ names, placement = 'bottom' }: { names: string[]; placement?: 'bottom' | 'bottomLeft' }) {
  const label = `${names.length} ${names.length === 1 ? 'course' : 'courses'}`
  return (
    <Popover
      placement={placement}
      trigger={['hover', 'click']}
      arrow={false}
      content={
        // the popup opens outside the tab, so it carries the .kce wrapper its styles are scoped to; a click inside
        // stays here (the list row around the chip opens the editor)
        <div className="kce">
          <div className="cert-courses-pop" onClick={(e) => e.stopPropagation()}>
            <div className="cert-courses-pop-head">Assigned to {label}</div>
            <ul>
              {names.map((name, i) => (
                <li key={`${i}-${name}`}>
                  <BookOpen size={13} />
                  <TruncatedText>{name}</TruncatedText>
                </li>
              ))}
            </ul>
          </div>
        </div>
      }
    >
      <span className="cert-courses" onClick={(e) => e.stopPropagation()}>
        <BookOpen size={13} />
        {label}
      </span>
    </Popover>
  )
}
