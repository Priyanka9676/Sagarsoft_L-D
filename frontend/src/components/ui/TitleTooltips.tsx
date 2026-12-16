import { useEffect, useState } from 'react'
import { Tooltip } from 'antd'

/** Sooner than the browser shows its own tooltip, so that one never appears. */
const DELAY_MS = 300

interface Tip { text: string; top: number; left: number; width: number; height: number }

/**
 * Draws every plain `title="..."` of the app as the app's tooltip instead of the browser's own. While the bubble shows,
 * the attribute is taken off the element (so the browser draws nothing) and put back when the pointer leaves.
 */
export function TitleTooltips() {
  const [tip, setTip] = useState<Tip | null>(null)

  useEffect(() => {
    let el: Element | null = null
    let text = ''
    let timer: number | undefined

    const leave = () => {
      window.clearTimeout(timer)
      // unless the app has given it a new title meanwhile
      if (el && text && !el.hasAttribute('title')) el.setAttribute('title', text)
      el = null
      text = ''
      setTip(null)
    }
    const show = () => {
      const title = el?.getAttribute('title')?.trim()
      if (!el || !title || !el.isConnected) return
      text = title
      el.removeAttribute('title')
      const r = el.getBoundingClientRect()
      setTip({ text: title, top: r.top, left: r.left, width: r.width, height: r.height })
    }
    const over = (e: MouseEvent) => {
      const target = e.target instanceof Element ? e.target : null
      if (el && target && el.contains(target)) return
      leave()
      el = target?.closest('[title]:not([title=""]):not(iframe)') ?? null
      if (el) timer = window.setTimeout(show, DELAY_MS)
    }

    document.addEventListener('mouseover', over)
    document.addEventListener('mousedown', leave)
    window.addEventListener('scroll', leave, true)
    return () => {
      leave()
      document.removeEventListener('mouseover', over)
      document.removeEventListener('mousedown', leave)
      window.removeEventListener('scroll', leave, true)
    }
  }, [])

  if (!tip) return null
  return (
    <Tooltip open title={tip.text}>
      <span aria-hidden="true" style={{ position: 'fixed', top: tip.top, left: tip.left, width: tip.width, height: tip.height, pointerEvents: 'none' }} />
    </Tooltip>
  )
}
