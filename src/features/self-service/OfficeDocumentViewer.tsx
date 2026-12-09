import { useEffect, useRef, useState } from 'react'

export type OfficeFormat = 'docx' | 'pptx'

interface Props {
  url: string
  format: OfficeFormat
  title: string
  /** fill the space the parent gives it (course player) instead of the fixed 640px / 960px preview */
  fill?: boolean
}

const MAX_SLIDE_WIDTH = 960

/**
 * Read-only in-browser preview of a .docx (continuous pages) or .pptx (one slide at a time with prev/next).
 * Default export so it can be code-split with React.lazy: both renderers are heavy and rarely needed.
 */
export default function OfficeDocumentViewer({ url, format, title, fill = false }: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const ctrl = new AbortController()
    let destroy: (() => void) | undefined
    setState('loading')
    host.replaceChildren()

    ;(async () => {
      const res = await fetch(url, { signal: ctrl.signal })
      if (!res.ok) throw new Error(`Failed to load document (${res.status})`)
      const buffer = await res.arrayBuffer()
      if (ctrl.signal.aborted) return

      if (format === 'pptx') {
        const { init } = await import('pptx-preview')
        if (ctrl.signal.aborted) return
        // fill: the largest 16:9 slide that fits the space the host was given (width and height); otherwise the 960px cap
        const fitsHeight = fill && host.clientHeight > 0 ? Math.round((host.clientHeight * 16) / 9) : MAX_SLIDE_WIDTH
        const width = Math.min(host.clientWidth || MAX_SLIDE_WIDTH, fitsHeight)
        const previewer = init(host, { width, height: Math.round((width * 9) / 16), mode: 'slide' })
        destroy = () => previewer.destroy()
        await previewer.preview(buffer)
      } else {
        const { renderAsync } = await import('docx-preview')
        if (ctrl.signal.aborted) return
        await renderAsync(buffer, host, undefined, { className: 'docx-preview', inWrapper: true, ignoreLastRenderedPageBreak: true, renderAltChunks: false })
      }
      if (!ctrl.signal.aborted) setState('ready')
    })().catch((err: unknown) => {
      if (ctrl.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return
      setState('error')
    })

    return () => {
      ctrl.abort()
      try { destroy?.() } catch { /* previewer may not have finished initialising */ }
      host.replaceChildren()
    }
  }, [url, format, fill])

  return (
    <div style={fill ? { flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column' } : undefined}>
      {state === 'loading' && <p className="text-muted mb-2" role="status">Loading preview…</p>}
      {state === 'error' && (
        <p className="text-danger mb-2" role="alert">
          This document could not be previewed.
        </p>
      )}
      <div
        ref={hostRef}
        className="light-scope"
        role="document"
        aria-label={title}
        style={{
          width: '100%',
          ...(fill ? { flex: '1 1 auto', minHeight: 0, ...(format === 'pptx' ? { display: 'flex', justifyContent: 'center', alignItems: 'center' } : {}) } : { maxHeight: 640 }),
          overflow: 'auto',
          border: '1px solid var(--shell-line-100)',
          borderRadius: 8,
          ...(state === 'error' ? { display: 'none' } : {}),
        }}
      />
    </div>
  )
}
