import { useEffect, useRef, type ReactNode } from 'react'
import { Tabs as AntTabs } from 'antd'

/**
 * Page tabs. The default is antd's underline bar; `variant="line"` is the same underline look with an icon before each
 * label (styles/screens/lms-content.css). On a narrow screen that bar scrolls sideways and the active tab is scrolled
 * into view.
 */
export function Tabs({
  tabs, active, onChange, variant = 'antd', icons,
}: {
  tabs: { key: string; label: string }[]
  active: string
  onChange: (key: string) => void
  variant?: 'antd' | 'line'
  icons?: Record<string, ReactNode>
}) {
  const barRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const bar = barRef.current
    const tab = bar?.querySelector<HTMLElement>('.is-active')
    if (!bar || !tab || bar.scrollWidth <= bar.clientWidth) return
    bar.scrollTo({ left: tab.offsetLeft - (bar.clientWidth - tab.offsetWidth) / 2, behavior: 'smooth' })
  }, [active])

  if (variant === 'line') {
    return (
      <div ref={barRef} className="line-tabs" role="tablist">
        {tabs.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={t.key === active} className={`line-tab${t.key === active ? ' is-active' : ''}`} onClick={() => onChange(t.key)}>
            {icons?.[t.key] && <span className="line-tab-icon" aria-hidden="true">{icons[t.key]}</span>}
            {t.label}
          </button>
        ))}
      </div>
    )
  }
  return <AntTabs activeKey={active} onChange={onChange} items={tabs} className="mb-2" />
}
