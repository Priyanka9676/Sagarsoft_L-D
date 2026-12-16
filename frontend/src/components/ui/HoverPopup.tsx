import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

// Only one hover popup is open at a time: opening one closes whichever is still showing.
let activePopup: { owner: HTMLElement | null; close: () => void } | null = null

/**
 * Hovering `children` (a list row's thumbnail) opens `content` beside it, in the course hover popup's look
 * (.course-hover-popup and .chp-* in theme.scss): on the right when it fits, else on the left, with an arrow pointing
 * at the thumbnail. It stays open while the pointer is on it, and closes when the page scrolls. Copied from
 * kavas_frontend src/components/ui/HoverPopup.tsx (the Certificates list's hover card uses it); keep the two in step.
 */
export function HoverPopup({
  content,
  className = '',
  anchorClassName = '',
  accent,
  width = 380,
  rise = 40,
  children,
}: {
  content: () => ReactNode
  className?: string
  anchorClassName?: string
  /** the popup's accent colour (--accent) */
  accent?: string
  width?: number
  /** how far above the hovered element's top the popup starts (a small thumbnail needs some; a card none) */
  rise?: number
  children: ReactNode
}) {
  const anchorRef = useRef<HTMLSpanElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)
  const [popup, setPopup] = useState<{ top: number; left: number; side: 'right' | 'left'; anchor: number } | null>(null)
  const closeTimer = useRef<number | undefined>(undefined)

  const keepOpen = () => window.clearTimeout(closeTimer.current)
  const scheduleClose = () => {
    window.clearTimeout(closeTimer.current)
    closeTimer.current = window.setTimeout(() => setPopup(null), 200)
  }
  const hide = () => {
    window.clearTimeout(closeTimer.current)
    setPopup(null)
  }
  useEffect(() => () => window.clearTimeout(closeTimer.current), [])

  const show = () => {
    keepOpen()
    const el = anchorRef.current
    if (!el) return
    if (activePopup && activePopup.owner !== el) activePopup.close()
    activePopup = { owner: el, close: hide }
    const r = el.getBoundingClientRect()
    const side = r.right + 14 + width <= window.innerWidth - 8 ? 'right' : 'left'
    const left = side === 'right' ? r.right + 14 : Math.max(8, r.left - 14 - width)
    setPopup({ top: r.top - rise, left, side, anchor: r.top + r.height / 2 })
  }

  // Once its height is known, keep the popup under the app's top bar and above the bottom of the window.
  useLayoutEffect(() => {
    const el = popupRef.current
    if (!popup || !el) return
    const header = document.querySelector('.lms-topbar')?.getBoundingClientRect().bottom ?? 64
    const fitted = Math.max(header + 8, Math.min(popup.top, window.innerHeight - 12 - el.offsetHeight))
    if (fitted !== popup.top) setPopup({ ...popup, top: fitted })
  }, [popup])

  // Scrolling the page moves the row away: the popup closes rather than float over something else.
  const open = popup !== null
  useEffect(() => {
    if (!open) return
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [open])

  return (
    <span ref={anchorRef} className={anchorClassName} onMouseEnter={show} onMouseLeave={scheduleClose}>
      {children}
      {popup &&
        createPortal(
          <div
            ref={popupRef}
            className={`course-hover-popup ${className} is-${popup.side}`}
            style={{
              ...(accent ? { ['--accent' as string]: accent } : null),
              top: popup.top,
              left: popup.left,
              width,
              ['--arrow-top' as string]: `${Math.max(18, popup.anchor - popup.top - 7)}px`,
            }}
            onMouseEnter={keepOpen}
            onMouseLeave={scheduleClose}
            onClick={(e) => e.stopPropagation()}
          >
            {content()}
          </div>,
          document.body,
        )}
    </span>
  )
}
