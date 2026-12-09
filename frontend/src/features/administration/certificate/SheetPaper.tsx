import { useEffect, useId, useLayoutEffect, useRef, useState, type Ref } from 'react'
import { CertificatePage, SHEET, type SheetData } from '../../self-service/CertificateSheet'

const FLASH_MS = 1600

/**
 * A certificate drawn on its page (780 x 551, the PDF's) and scaled to the width it is given; `pageRef` is the
 * unscaled page. `flash`: the setting just changed lights up where it shows; `changed`: the unsaved ones keep a
 * dashed outline (as Kanvas's CertificatePreview does).
 */
export function SheetPaper({
  data,
  size = 'full',
  pageRef,
  flash,
  changed,
}: {
  data: SheetData
  size?: 'full' | 'thumb'
  pageRef?: Ref<HTMLDivElement>
  flash?: { field: string; n: number } | null
  changed?: string[]
}) {
  const ref = useRef<HTMLDivElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const scope = useId()
  const [scale, setScale] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const fit = () => setScale(el.clientWidth / SHEET.width)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    const root = frameRef.current
    if (!flash || !root) return
    const parts = [...root.querySelectorAll<HTMLElement>(`[data-hl~="${flash.field}"]`)]
    for (const el of parts) {
      el.classList.remove('cp-flash')
      void el.offsetWidth // restart the animation while typing goes on
      el.classList.add('cp-flash')
    }
    const clear = () => parts.forEach((el) => el.classList.remove('cp-flash'))
    const off = window.setTimeout(clear, FLASH_MS)
    return () => {
      window.clearTimeout(off)
      clear()
    }
  }, [flash])
  const marks = (changed ?? []).map((f) => `[data-cert-preview="${scope}"] [data-hl~="${f}"]`).join(',')
  return (
    <div ref={frameRef} className={`cert-paper light-scope is-${size}`} data-cert-preview={scope} aria-hidden={size === 'thumb' || undefined}>
      {marks && <style>{`${marks}{outline:4px dashed #d97706;outline-offset:-4px}`}</style>}
      <div ref={ref} className="cert-paper-scaler" style={{ height: SHEET.height * scale }}>
        <div ref={pageRef} className="cert-paper-page" style={{ width: SHEET.width, height: SHEET.height, transform: `scale(${scale})` }}>
          <CertificatePage data={data} />
        </div>
      </div>
    </div>
  )
}
