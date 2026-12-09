const HAS_ANTD_TITLES = '.ant-select, .ant-select-dropdown, .ant-segmented'

/**
 * Antd puts a `title` on every dropdown row, on the chosen value and on every filter pill, which the browser shows as
 * its own black tooltip on hover. The text is already on screen, so the title is dropped as soon as the pointer reaches
 * it, before the browser's delay runs out. One listener covers the whole app. Returns a function that removes it.
 */
export function removeSelectTitlesOnHover(root: Document = document) {
  const onOver = (e: Event) => {
    const target = e.target as Element | null
    if (!target?.closest?.(HAS_ANTD_TITLES)) return
    let el = target.closest('[title]')
    while (el?.closest(HAS_ANTD_TITLES)) {
      el.removeAttribute('title')
      el = el.parentElement?.closest('[title]') ?? null
    }
  }
  root.addEventListener('mouseover', onOver, true)
  return () => root.removeEventListener('mouseover', onOver, true)
}
