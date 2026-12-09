import type { ReactNode } from 'react'
import { Modal, type ModalProps } from 'antd'

/**
 * Authoring popup with the platform's LMS Content look and size: brand-colour header with a 40px icon badge, a
 * 20px title and 14px subtitle, 860px wide, a 24px scrolling body (up to the window height less 190px, or 260px when
 * there is a footer bar). Everything else (okText, onOk, footer, ...) is antd's Modal.
 */
export function BrandModal({
  title, subtitle, icon, styles, width = 860, className, children, ...rest
}: Omit<ModalProps, 'title'> & { title: string; subtitle?: string; icon?: ReactNode; children?: ReactNode }) {
  const hasFooter = rest.footer !== null
  return (
    <Modal
      centered
      width={width}
      className={`brand-modal${className ? ` ${className}` : ''}`}
      {...rest}
      title={
        <div className="d-flex align-items-center gap-3" style={{ lineHeight: 1.3 }}>
          {icon && (
            <div className="brand-modal-icon d-flex align-items-center justify-content-center flex-shrink-0" style={{ width: 40, height: 40, borderRadius: 10, background: 'rgba(255,255,255,0.16)', color: '#fff' }} aria-hidden="true">
              {icon}
            </div>
          )}
          <div className="min-w-0">
            <div className="brand-modal-title fw-bold" style={{ fontSize: 20, lineHeight: 1.3, color: 'var(--shell-on-side)' }}>{title}</div>
            {subtitle && <div className="brand-modal-sub mt-1 fw-normal" style={{ fontSize: 14, lineHeight: 1.3, color: 'rgba(255,255,255,0.82)' }}>{subtitle}</div>}
          </div>
        </div>
      }
      styles={{
        container: { padding: 0, overflow: 'hidden', borderRadius: 16 },
        header: { margin: 0, padding: '16px 64px 16px 24px', background: 'var(--shell-side)', borderBottom: 'none' }, // the brand colour itself, in both modes
        close: { color: 'var(--shell-on-side)' },
        footer: { margin: 0, padding: '16px 24px', background: 'var(--shell-surface)', borderTop: '1px solid var(--shell-line-100)' },
        body: { padding: 24, maxHeight: `calc(100vh - ${hasFooter ? 260 : 190}px)`, overflowY: 'auto' },
        ...(styles as object),
      }}
    >
      {children}
    </Modal>
  )
}
