import { useEffect, useRef, useState } from 'react'
import { Form, Input, Segmented, Spin, Tooltip } from 'antd'
import type { FormInstance, InputRef } from 'antd'
import type { TextAreaRef } from 'antd/es/input/TextArea'
import { Bell, Mail } from 'lucide-react'
import DOMPurify from 'dompurify'
import { previewNotificationType } from '../../../api/notifications'
import { errorMessage } from '../../../api/client'
import type { NotificationPreview, NotificationType } from '../../../api/types'
import { useDebounced } from '../../../hooks/useUrlFilters'
import { NotificationItem } from '../../notifications/NotificationItem'
import { placeholderLabel } from './meta'

type Channel = 'inapp' | 'email'
type TextField = 'subject' | 'bodyHtml' | 'inappTitle' | 'inappBody'
const MAIN_FIELD: Record<Channel, TextField> = { inapp: 'inappBody', email: 'bodyHtml' }

/**
 * The texts of one notification type, next to a live preview: the in-app title and message, and - when e-mail
 * notifications are on (`email`) - the e-mail subject and body. The preview is rendered by the server (its sandboxed
 * renderer, with sample values) a moment after typing stops, and only while this tab is open. An e-mail body is sanitised
 * again here and shown in a script-less sandboxed iframe.
 */
export function MessageEditor({ type, form, active, email }: { type: NotificationType; form: FormInstance; active: boolean; email: boolean }) {
  const [picked, setChannel] = useState<Channel>('inapp')
  const channel: Channel = email ? picked : 'inapp'
  const lastField = useRef<TextField | null>(null)
  const subjectRef = useRef<InputRef>(null)
  const inappTitleRef = useRef<InputRef>(null)
  const bodyRef = useRef<TextAreaRef>(null)
  const inappBodyRef = useRef<TextAreaRef>(null)

  const watched = {
    subject: Form.useWatch('subject', form) ?? type.subject,
    bodyHtml: Form.useWatch('bodyHtml', form) ?? type.bodyHtml,
    inappTitle: Form.useWatch('inappTitle', form) ?? type.inappTitle,
    inappBody: Form.useWatch('inappBody', form) ?? type.inappBody,
  }
  const texts = email ? watched : { inappTitle: watched.inappTitle, inappBody: watched.inappBody }
  const key = JSON.stringify(texts)
  const debouncedKey = useDebounced(key, 600)
  const [preview, setPreview] = useState<{ key: string; data?: NotificationPreview; at?: string; error?: string } | null>(null)

  useEffect(() => {
    if (!active) return
    const ac = new AbortController()
    previewNotificationType(type.eventType, JSON.parse(debouncedKey)).then(
      (data) => { if (!ac.signal.aborted) setPreview({ key: debouncedKey, data, at: new Date().toISOString() }) },
      (e: Error) => { if (!ac.signal.aborted && e.name !== 'AbortError') setPreview({ key: debouncedKey, error: errorMessage(e) }) },
    )
    return () => ac.abort()
  }, [active, debouncedKey, type.eventType])

  const insert = (name: string) => {
    const field = lastField.current ?? MAIN_FIELD[channel]
    const el =
      field === 'subject' ? subjectRef.current?.input :
      field === 'inappTitle' ? inappTitleRef.current?.input :
      (field === 'bodyHtml' ? bodyRef : inappBodyRef).current?.resizableTextArea?.textArea
    const token = `{{ ${name} }}`
    const current: string = form.getFieldValue(field) ?? ''
    const start = el?.selectionStart ?? current.length
    const end = el?.selectionEnd ?? current.length
    form.setFieldValue(field, current.slice(0, start) + token + current.slice(end))
    form.validateFields([field]).catch(() => undefined)
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + token.length, start + token.length) })
  }
  const focus = (f: TextField) => ({ onFocus: () => { lastField.current = f } })
  const stale = !preview || preview.key !== key
  const shown = preview?.data

  return (
    <div className="ns-message">
      <div className="ns-message-edit">
        {email && (
          <Segmented<Channel>
            aria-label="Message for"
            value={channel}
            onChange={(c) => { setChannel(c); lastField.current = null }}
            options={[
              { value: 'inapp', label: <span className="d-inline-flex align-items-center gap-2"><Bell size={14} /> In-app</span> },
              { value: 'email', label: <span className="d-inline-flex align-items-center gap-2"><Mail size={14} /> E-mail</span> },
            ]}
          />
        )}

        <div className="ns-chips" aria-label="Insert a placeholder">
          <span className="ns-chips-label">Insert</span>
          {type.placeholders.map((p) => (
            <Tooltip key={p} title={`{{ ${p} }}`}>
              <button
                type="button"
                className="ns-chip"
                onMouseDown={(e) => e.preventDefault() /* keep the cursor where it was */}
                onClick={() => insert(p)}
              >
                {placeholderLabel(p)}
              </button>
            </Tooltip>
          ))}
        </div>

        {/* both channels stay mounted, so the form keeps every field */}
        <div hidden={channel !== 'inapp'}>
          <Form.Item name="inappTitle" label="Title" rules={[{ required: true, whitespace: true, message: 'Title is required' }]}>
            <Input ref={inappTitleRef} maxLength={200} {...focus('inappTitle')} />
          </Form.Item>
          <Form.Item name="inappBody" label="Message" extra="Plain text; line breaks are kept."
            rules={[{ required: true, whitespace: true, message: 'Message is required' }]}>
            <Input.TextArea ref={inappBodyRef} autoSize={{ minRows: 4, maxRows: 10 }} maxLength={2000} showCount {...focus('inappBody')} />
          </Form.Item>
        </div>
        {email && (
          <div hidden={channel !== 'email'}>
            <Form.Item name="subject" label="Subject" rules={[{ required: true, whitespace: true, message: 'Subject is required' }]}>
              <Input ref={subjectRef} maxLength={300} {...focus('subject')} />
            </Form.Item>
            <Form.Item name="bodyHtml" label="Body (HTML)" extra="Simple HTML: paragraphs, bold, links, lists."
              rules={[{ required: true, whitespace: true, message: 'Body is required' }]}>
              <Input.TextArea ref={bodyRef} autoSize={{ minRows: 8, maxRows: 18 }} spellCheck className="ns-code" {...focus('bodyHtml')} />
            </Form.Item>
          </div>
        )}
      </div>

      <aside className="ns-preview" aria-label="Preview" aria-busy={stale}>
        <div className="ns-preview-head">
          <span>Preview</span>
          {stale ? <Spin size="small" /> : <span className="ns-preview-note">with sample values</span>}
        </div>
        {preview?.error ? (
          <div className="ns-preview-error" role="alert">{preview.error}</div>
        ) : !shown ? (
          <div className="ns-preview-empty"><Spin /></div>
        ) : channel === 'inapp' ? (
          <div className="ns-bell-mock">
            <div className="ns-bell-mock-head"><Bell size={14} /> Notifications</div>
            <NotificationItem
              item={{ id: 0, eventType: type.eventType, eventName: type.name, title: shown.inappTitle, message: shown.inappBody,
                isRead: false, createdAt: preview?.at ?? '' }}
              onOpen={() => undefined}
            />
          </div>
        ) : (
          <div className="ns-mail-mock">
            <div className="ns-mail-mock-bar"><span /><span /><span /></div>
            <div className="ns-mail-mock-meta">
              <div className="ns-mail-subject">{shown.subject}</div>
              <div className="ns-mail-to">To: the learner’s e-mail address</div>
            </div>
            <iframe title="E-mail Preview" sandbox="" srcDoc={DOMPurify.sanitize(shown.html)} />
          </div>
        )}
      </aside>
    </div>
  )
}
