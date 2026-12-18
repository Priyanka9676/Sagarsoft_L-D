import { useState } from 'react'
import { Button, Form, Input, Segmented } from 'antd'
import { Flag, Megaphone, PenLine, Users } from 'lucide-react'
import { BrandModal } from '../../../components/ui/BrandModal'
import { ConfirmModal } from '../../../components/ui/ConfirmModal'
import { FieldLabel } from '../../../components/ui/FieldLabel'
import { getAudienceOptions, postAnnouncement, previewAudience } from '../../../api/announcements'
import type { Announcement, AnnouncementPriority } from '../../../api/types'
import { useNotify } from '../../../hooks/useNotify'
import { useQuery } from '../../../hooks/useQuery'
import { useDebounced } from '../../../hooks/useUrlFilters'
import { FormSection } from '../content/CourseFormLayout'
import '../content/courseForm.css'
import { AnnouncementPreview } from './AnnouncementPreview'
import { AudiencePicker } from './AudiencePicker'
import { audienceInput, audienceMissing, emptyAudience, peopleText } from './audience'
import './announcements.css'

const TITLE_MAX = 200
const MESSAGE_MAX = 5000
/** Posting to more people than this (or to everyone) asks "are you sure?" first: it cannot be taken back from e-mails. */
const CONFIRM_FROM = 20

interface FormValues { title: string; message: string }

/**
 * Posts an announcement: choose who it is for (and see how many people that is), write it, and check how it will look.
 * The recipients get it as a notification (in-app and / or e-mail, as set in Notification Settings).
 */
export function ComposeAnnouncementModal({ defaultCourse, onClose, onPosted }: {
  defaultCourse?: string
  onClose: () => void
  onPosted: (a: Announcement) => void
}) {
  const [form] = Form.useForm<FormValues>()
  const [audience, setAudience] = useState(() => emptyAudience(defaultCourse))
  const [priority, setPriority] = useState<AnnouncementPriority>('normal')
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const notify = useNotify()
  const title = Form.useWatch('title', form) ?? ''
  const message = Form.useWatch('message', form) ?? ''

  const options = useQuery(getAudienceOptions, 'announce-audience-options')
  const input = audienceInput(audience)
  const key = useDebounced(JSON.stringify(input), 250)
  const preview = useQuery((signal) => previewAudience(JSON.parse(key), signal), `announce-preview-${key}`, key !== 'null')
  const shown = input ? preview.data ?? null : null
  const count = shown?.count ?? 0
  const blocked = !input || (shown != null && (count === 0 || !shown.enabled))

  const send = async () => {
    if (!input) return
    const v = form.getFieldsValue()
    setBusy(true)
    try {
      onPosted(await postAnnouncement({ ...input, priority, title: v.title.trim(), message: v.message.trim() }))
    } catch (e) {
      setConfirming(false)
      if (!notify.fieldErrors(form, e)) notify.error(e, 'Could not post the announcement')
    } finally {
      setBusy(false)
    }
  }
  const submit = () => (audience.type === 'all' || count > CONFIRM_FROM ? setConfirming(true) : void send())

  const missing = audienceMissing(audience)
  return (
    <BrandModal
      open
      title="New Announcement"
      subtitle="Tell the right people, in the app and by e-mail"
      icon={<Megaphone size={20} />}
      footer={null}
      width={1120}
      className="cf-modal ann-modal"
      onCancel={busy ? undefined : onClose}
      destroyOnHidden
    >
      <Form<FormValues> form={form} layout="vertical" requiredMark={false} onFinish={submit}>
        <div className="cf-layout">
          <div className="cf-sections">
            <FormSection id="audience" icon={<Users size={18} />} title="Who is this for?" note="Everyone, some roles, a course or chosen people">
              <AudiencePicker value={audience} options={options.data} onChange={setAudience} />
            </FormSection>

            <FormSection id="message" icon={<PenLine size={18} />} title="Your message" note="A clear title and what they need to know">
              <div>
                <div className="ann-field-label"><FieldLabel label="Priority" hint="An important announcement starts its title with “Important:” in the bell and in the e-mail." /></div>
                <Segmented<AnnouncementPriority>
                  aria-label="Priority"
                  value={priority}
                  onChange={setPriority}
                  options={[
                    { value: 'normal', label: 'Normal' },
                    { value: 'important', label: <span className="d-inline-flex align-items-center gap-1"><Flag size={13} />Important</span> },
                  ]}
                />
              </div>
              <Form.Item name="title" className="mb-0" label={<FieldLabel label="Title" required />}
                rules={[{ required: true, whitespace: true, min: 3, message: 'Enter a title of 3 characters or more' }]}>
                <Input maxLength={TITLE_MAX} showCount placeholder="e.g. Live session moved to Friday" />
              </Form.Item>
              <Form.Item name="message" className="mb-0" label={<FieldLabel label="Message" required />}
                rules={[{ required: true, whitespace: true, message: 'Enter the message' }]}>
                <Input.TextArea rows={6} maxLength={MESSAGE_MAX} showCount placeholder="What do the learners need to know?" />
              </Form.Item>
            </FormSection>
          </div>

          <AnnouncementPreview preview={shown} loading={!!input && preview.loading} title={title} message={message} priority={priority} />
        </div>

        <div className="cf-footer">
          <div className="cf-progress" role="status">
            {missing ? 'Finish choosing who this is for' : shown ? `Sending to ${peopleText(count)}${shown.label ? ` · ${shown.label}` : ''}` : 'Checking who this reaches…'}
          </div>
          <div className="cf-footer-actions">
            <Button onClick={onClose} disabled={busy}>Cancel</Button>
            <Button type="primary" htmlType="submit" loading={busy && !confirming} disabled={busy || blocked}>Post Announcement</Button>
          </div>
        </div>
      </Form>

      <ConfirmModal
        open={confirming}
        title={`Send to ${peopleText(count)}?`}
        okText="Send now"
        onConfirm={send}
        onCancel={() => setConfirming(false)}
      >
        “{title.trim()}” goes to {shown?.label ?? 'the audience'}. It cannot be unsent from e-mails, but you can withdraw it from the app inboxes later.
      </ConfirmModal>
    </BrandModal>
  )
}
