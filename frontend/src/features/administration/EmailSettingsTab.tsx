import { useState } from 'react'
import { Alert, Button, Col, Form, Input, InputNumber, Radio, Row, Switch, Tag } from 'antd'
import type { Rule } from 'antd/es/form'
import { AtSign, KeyRound, MailCheck, MailOpen, MailWarning, Pencil, Send, Server, Zap } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { getEmailSettings, saveEmailSettings, sendTestEmail } from '../../api/notifications'
import type { EmailSettings, EmailSettingsInput } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { P } from '../../auth/privileges'
import { FieldLabel } from '../../components/ui/FieldLabel'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { useMutation } from '../../hooks/useMutation'
import { useQuery } from '../../hooks/useQuery'
import EmailLogCard from './EmailLogCard'
import './EmailSettingsTab.css'

const EMAIL = /^[^@\s<>,;"]+@[^@\s<>,;"]+\.[^@\s<>,;"]+$/
const emailRule: Rule = { pattern: EMAIL, message: 'Enter a valid e-mail address, like name@sagarsoft.in' }
const required = (message: string): Rule => ({ required: true, whitespace: true, message })

/** Common mail services: one click fills the server, port and STARTTLS. */
const PRESETS = [
  { name: 'Office 365', smtpHost: 'smtp.office365.com', smtpPort: 587, smtpStarttls: true },
  { name: 'Gmail', smtpHost: 'smtp.gmail.com', smtpPort: 587, smtpStarttls: true },
  { name: 'Brevo SMTP', smtpHost: 'smtp-relay.brevo.com', smtpPort: 587, smtpStarttls: true },
]

/** What the saved settings look like in the form: secrets are never sent to the browser, so they start empty. */
const valuesOf = (s: EmailSettings): EmailSettingsInput => ({
  provider: s.provider,
  brevoApiKey: '',
  senderEmail: s.senderEmail,
  senderName: s.senderName,
  smtpHost: s.smtpHost,
  smtpPort: s.smtpPort,
  smtpUsername: s.smtpUsername,
  smtpPassword: '',
  smtpFrom: s.smtpFrom,
  smtpStarttls: s.smtpStarttls,
})

/** Why a test failed, in words (the server reports only the kind of error and its code). */
function explain(error: string | null) {
  const e = error ?? ''
  if (e.startsWith('SMTPAuthenticationError')) return 'The mail server refused the username or password. Office 365 and Gmail may need an app password, or SMTP sign-in switched on.'
  if (e.startsWith('SMTPNotSupportedError')) return 'The server does not accept sign-in this way. Check the port and switch STARTTLS on.'
  if (e.startsWith('SMTPSenderRefused')) return 'The mail server refused the From Address. Use an address this account may send as.'
  if (e.startsWith('SMTPRecipientsRefused')) return 'The mail server refused the recipient address.'
  if (e.startsWith('HTTPError 401')) return 'Brevo rejected the API key.'
  if (e.startsWith('HTTPError')) return 'Brevo rejected the message. Check that the sender email is verified in Brevo.'
  if (/^(SMTPConnectError|SMTPServerDisconnected|TimeoutError|ConnectionRefusedError|gaierror|URLError|OSError)/.test(e))
    return 'Could not reach the mail server. Check the host, the port and the firewall.'
  return 'The e-mail could not be sent. Check the settings and try again.'
}

/** Admin Panel > Email Settings: the provider every notification e-mail goes through, a test send, and the recent log. */
export default function EmailSettingsTab() {
  const { data, error, loading, refetch } = useQuery(getEmailSettings, 'email-settings')
  if (loading && !data) return <LoadingBlock />
  if (error && !data) return <ErrorBlock error={error} onRetry={refetch} />
  return data ? <Settings initial={data} /> : null
}

function Settings({ initial }: { initial: EmailSettings }) {
  const { has } = useAuth()
  const navigate = useNavigate()
  const [saved, setSaved] = useState(initial)
  const [dirty, setDirty] = useState(false)
  const [logVersion, setLogVersion] = useState(0)

  return (
    <div className="es-page">
      <Status settings={saved} />
      <Row gutter={[16, 16]}>
        <Col xs={24} xl={15}>
          <Provider
            saved={saved}
            dirty={dirty}
            onDirty={setDirty}
            onSaved={(next) => {
              setSaved(next)
              setDirty(false)
            }}
          />
        </Col>
        <Col xs={24} xl={9}>
          <TestCard dirty={dirty} onSent={() => setLogVersion((v) => v + 1)} />
          {has(P.templateManage) && (
            <section className="es-card es-templates">
              <div>
                <h3><MailOpen size={16} />Notification Templates</h3>
                <p>Change the wording of each notification email.</p>
              </div>
              <Button icon={<Pencil size={14} />} onClick={() => navigate('/admin/notification-settings')}>Edit Templates</Button>
            </section>
          )}
        </Col>
      </Row>
      {has(P.logView) && <EmailLogCard key={logVersion} />}
    </div>
  )
}

/** Where e-mail stands right now, at a glance. */
function Status({ settings }: { settings: EmailSettings }) {
  const on = settings.emailOn && settings.configured
  const via = settings.provider === 'brevo' ? 'Brevo API' : `SMTP${settings.smtpHost ? ` (${settings.smtpHost})` : ''}`
  const title = on ? 'Email is on' : settings.emailOn ? 'Email is not set up yet' : 'Email is off'
  const text = on
    ? `Notification emails are sent through ${via}.`
    : settings.emailOn
      ? 'Complete the provider details below and save. Until then, emails are not sent.'
      : 'Notifications appear inside the app only. Saving the settings below switches email on.'
  return (
    <div className={`es-status${on ? ' is-on' : ''}`} role="status">
      <span className="es-status-icon">{on ? <MailCheck size={20} /> : <MailWarning size={20} />}</span>
      <div>
        <strong>{title}</strong>
        <span>{text}</span>
      </div>
      <Tag color={settings.saved ? 'blue' : 'default'}>{settings.saved ? 'Saved here' : 'From server settings'}</Tag>
    </div>
  )
}

function Provider({ saved, dirty, onDirty, onSaved }: {
  saved: EmailSettings; dirty: boolean; onDirty: (dirty: boolean) => void; onSaved: (next: EmailSettings) => void
}) {
  const [form] = Form.useForm<EmailSettingsInput>()
  const provider = Form.useWatch('provider', form) ?? saved.provider
  const host = Form.useWatch('smtpHost', form) ?? saved.smtpHost
  const port = Form.useWatch('smtpPort', form) ?? saved.smtpPort
  const starttls = Form.useWatch('smtpStarttls', form) ?? saved.smtpStarttls
  const username = Form.useWatch('smtpUsername', form) ?? saved.smtpUsername
  // a stored password goes only to the server and username it was entered for
  const keepsPassword = saved.hasSmtpPassword && host === saved.smtpHost && username === saved.smtpUsername
  const needsPassword = !!username && !keepsPassword

  const save = useMutation((v: EmailSettingsInput) => saveEmailSettings(v), {
    form,
    success: 'Email settings saved.',
    onSuccess: (next) => {
      form.setFieldsValue(valuesOf(next))
      onSaved(next)
    },
  })

  const applyPreset = ({ smtpHost, smtpPort, smtpStarttls }: (typeof PRESETS)[number]) => {
    form.setFieldsValue({ smtpHost, smtpPort, smtpStarttls })
    onDirty(true)
    void form.validateFields(['smtpHost', 'smtpPort'])
  }

  const discard = () => {
    form.resetFields()
    form.setFieldsValue(valuesOf(saved))
    onDirty(false)
  }

  return (
    <section className="es-card">
      <h3><AtSign size={16} />Email Provider</h3>
      <p>Choose how the app sends every notification email. One provider is active at a time.</p>
      <Form
        form={form}
        layout="vertical"
        requiredMark={false}
        initialValues={valuesOf(saved)}
        onValuesChange={() => onDirty(true)}
        onFinish={(v) => save.run(v)}
        scrollToFirstError
      >
        <Form.Item name="provider">
          <Radio.Group className="es-providers">
            <Radio value="smtp">
              <Server size={18} />
              <span><b>SMTP</b><small>Office 365, Gmail or your own mail server</small></span>
            </Radio>
            <Radio value="brevo">
              <Zap size={18} />
              <span><b>Brevo API</b><small>Send with a Brevo account and API key</small></span>
            </Radio>
          </Radio.Group>
        </Form.Item>

        {provider === 'brevo' ? (
          <>
            <Form.Item
              name="brevoApiKey"
              label={<FieldLabel label="Brevo API Key" required={!saved.hasBrevoApiKey} hint="In Brevo: SMTP & API > API Keys." />}
              extra={saved.hasBrevoApiKey ? 'An API key is currently configured.' : 'It is stored encrypted and never shown again.'}
              rules={[
                ...(saved.hasBrevoApiKey ? [] : [required('Enter the Brevo API key')]),
                {
                  validator: (_, value?: string) => {
                    const key = (value ?? '').trim()
                    if (!key) return Promise.resolve()
                    if (key.startsWith('xsmtpsib-')) return Promise.reject(new Error('This is a Brevo SMTP key. Use an API key (xkeysib-), or choose SMTP above.'))
                    return /^xkeysib-\S+$/.test(key) ? Promise.resolve() : Promise.reject(new Error('A Brevo API key starts with xkeysib- and has no spaces'))
                  },
                },
              ]}
            >
              <Input.Password
                prefix={<KeyRound size={14} />}
                maxLength={300}
                autoComplete="new-password"
                placeholder={saved.hasBrevoApiKey ? 'Saved. Leave blank to keep it' : 'xkeysib-…'}
              />
            </Form.Item>
            <Row gutter={14}>
              <Col xs={24} md={12}>
                <Form.Item
                  name="senderEmail"
                  label={<FieldLabel label="Sender Email" required hint="Must be a sender verified in Brevo." />}
                  rules={[required('Enter the sender email'), emailRule]}
                >
                  <Input maxLength={254} placeholder="no-reply@sagarsoft.in" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item name="senderName" label={<FieldLabel label="Sender Name" optional />}>
                  <Input maxLength={120} placeholder="Sagarsoft Learning Hub" />
                </Form.Item>
              </Col>
            </Row>
          </>
        ) : (
          <>
            <div className="es-presets">
              <span>Quick setup:</span>
              {PRESETS.map((p) => (
                <Button key={p.name} size="small" shape="round" type={host === p.smtpHost ? 'primary' : 'default'} onClick={() => applyPreset(p)}>
                  {p.name}
                </Button>
              ))}
            </div>
            <Row gutter={14}>
              <Col xs={24} md={16}>
                <Form.Item
                  name="smtpHost"
                  dependencies={['smtpUsername']}
                  label={<FieldLabel label="SMTP Host" required />}
                  rules={[
                    required('Enter the SMTP host'),
                    { pattern: /^[A-Za-z0-9._-]+$/, message: 'Enter only the server name, like smtp.office365.com' },
                    {
                      validator: (_, value?: string) =>
                        /^smtp(\.office365|-mail\.outlook)\.com$/i.test(value ?? '') && /@gmail\.com$/i.test(username)
                          ? Promise.reject(new Error('A Gmail address cannot sign in to Outlook. Choose Gmail above.'))
                          : Promise.resolve(),
                    },
                  ]}
                >
                  <Input maxLength={253} placeholder="smtp.office365.com" />
                </Form.Item>
              </Col>
              <Col xs={24} md={8}>
                <Form.Item
                  name="smtpPort"
                  label={<FieldLabel label="Port" required hint="587 for almost every provider." />}
                  rules={[
                    { required: true, message: 'Enter the port' },
                    {
                      validator: (_, value?: number | null) => {
                        if (value === undefined || value === null) return Promise.resolve()
                        if (!Number.isInteger(value) || value < 1 || value > 65535) return Promise.reject(new Error('Enter a port from 1 to 65535'))
                        return value === 465 ? Promise.reject(new Error('Port 465 is not supported. Use 587')) : Promise.resolve()
                      },
                    },
                  ]}
                >
                  <InputNumber controls={false} style={{ width: '100%' }} placeholder="587" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item
                  name="smtpUsername"
                  label={<FieldLabel label="Username" optional hint="Leave empty only if your server sends without sign-in." />}
                  rules={[{ pattern: /^\S*$/, message: 'A username has no spaces' }]}
                >
                  <Input maxLength={254} autoComplete="off" placeholder="name@sagarsoft.in" />
                </Form.Item>
              </Col>
              <Col xs={24} md={12}>
                <Form.Item
                  name="smtpPassword"
                  dependencies={['smtpHost', 'smtpUsername']}
                  label={<FieldLabel label="Password" required={needsPassword} hint="Stored encrypted and never shown again." />}
                  extra={saved.hasSmtpPassword && needsPassword ? 'The host or username changed, so enter the password again.' : undefined}
                  rules={needsPassword ? [{ required: true, message: 'Enter the password for this server and username' }] : []}
                >
                  <Input.Password
                    prefix={<KeyRound size={14} />}
                    maxLength={300}
                    autoComplete="new-password"
                    placeholder={keepsPassword ? 'Saved. Leave blank to keep it' : 'Mailbox or app password'}
                  />
                </Form.Item>
              </Col>
              <Col xs={24}>
                <Form.Item
                  name="smtpFrom"
                  dependencies={['smtpUsername']}
                  label={<FieldLabel label="From Address" required={!EMAIL.test(username)} hint="Who the email is from. Left empty, the username is used." />}
                  rules={[...(EMAIL.test(username) ? [] : [required('Enter the from address')]), emailRule]}
                >
                  <Input maxLength={254} placeholder="no-reply@sagarsoft.in" />
                </Form.Item>
              </Col>
            </Row>
            <div className="es-switch">
              <Form.Item name="smtpStarttls" valuePropName="checked" noStyle>
                <Switch id="es-starttls" />
              </Form.Item>
              <label htmlFor="es-starttls">
                <b>Use STARTTLS</b>
                <small>Encrypts the connection. Keep it on for port 587.</small>
              </label>
            </div>
            {!starttls && port === 587 && (
              <Alert
                className="es-alert"
                type="warning"
                showIcon
                title="Port 587 normally needs STARTTLS. Without it the password is sent unencrypted and most servers refuse the sign-in."
              />
            )}
          </>
        )}

        <div className="es-actions">
          {dirty && <span>You have unsaved changes</span>}
          {dirty && <Button onClick={discard}>Discard</Button>}
          <Button type="primary" htmlType="submit" loading={save.busy}>Save Email Settings</Button>
        </div>
      </Form>
    </section>
  )
}

function TestCard({ dirty, onSent }: { dirty: boolean; onSent: () => void }) {
  const [form] = Form.useForm<{ to: string }>()
  const [result, setResult] = useState<{ ok: boolean; title: string; detail?: string } | null>(null)
  const test = useMutation(sendTestEmail, { errorTitle: 'Test Email Failed' })

  const send = async ({ to }: { to: string }) => {
    setResult(null)
    const address = to.trim()
    const r = await test.run(address)
    if (!r) return
    if (r.status === 'sent') setResult({ ok: true, title: `Test email sent to ${address}`, detail: 'Check the inbox and the spam folder.' })
    else if (r.status === 'skipped_not_configured') setResult({ ok: false, title: 'No provider is set up', detail: 'Save the settings first.' })
    else setResult({ ok: false, title: 'Test email failed', detail: `${explain(r.error)}${r.error ? ` (${r.error})` : ''}` })
    onSent()
  }

  return (
    <section className="es-card">
      <h3><Send size={16} />Send Test Email</h3>
      <p>Uses the saved settings, so save first and then test.</p>
      <Form form={form} layout="vertical" requiredMark={false} onFinish={send}>
        <Form.Item
          name="to"
          label={<FieldLabel label="Send To" required />}
          rules={[
            required('Enter the address to send the test to'),
            { transform: (v?: string) => v?.trim(), ...emailRule },
          ]}
        >
          <Input maxLength={254} placeholder="name@sagarsoft.in" />
        </Form.Item>
        <Button block icon={<Send size={14} />} htmlType="submit" loading={test.busy}>Send Test Email</Button>
      </Form>
      {dirty && <Alert className="es-alert" type="info" showIcon title="Unsaved changes are not used by the test." />}
      {result && (
        <Alert className="es-alert" type={result.ok ? 'success' : 'error'} showIcon title={result.title} description={result.detail} />
      )}
    </section>
  )
}
