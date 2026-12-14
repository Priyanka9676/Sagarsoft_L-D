import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App as AntApp } from 'antd'
import { CertificateModal } from '../features/self-service/CertificateModal'

const detail = vi.hoisted(() => vi.fn())
const savePdf = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../api/self', () => ({
  certificateDetail: detail,
  certificateImageUrl: (name: string) => `/covers/${name}`,
  isTemplatePicture: (value: string) => value.startsWith('/certificate-templates/'),
}))
vi.mock('../features/self-service/certificatePdf', () => ({ downloadCertificatePdf: savePdf }))

const issued = (number: string) => ({
  number, learnerName: 'Meera Iyer', courseName: 'Fire Safety', score: 92, issuedAt: '2026-11-02T10:00:00Z', validUntil: null,
  logo: null, backgroundImage: null, colors: ['#111111', '#222222', '#333333'], titleText: 'CERTIFICATE OF COMPLETION',
  introText: 'This is to certify that', showPassScore: true, signers: [{ title: 'Kanvas', name: '' }],
})

const ui = (id: number | null) => (
  <AntApp>
    <CertificateModal certificateId={id} onClose={() => {}} />
  </AntApp>
)

describe('CertificateModal', () => {
  beforeEach(() => {
    detail.mockReset()
    savePdf.mockClear()
    detail.mockRejectedValue(new Error('no details'))
  })

  it('draws the certificate from its details, with the template wording, logo and signer', async () => {
    detail.mockResolvedValue({
      number: 'KAN-1', learnerName: 'Meera Iyer', courseName: 'Fire Safety', score: 92, issuedAt: '2026-11-02T10:00:00Z', validUntil: null,
      logo: null, backgroundImage: null, colors: ['#111111', '#222222', '#333333'], titleText: 'CERTIFICATE OF COMPLETION',
      introText: 'This is to certify that', showPassScore: true, signers: [{ title: 'Kanvas', name: '' }],
    })
    render(<AntApp><CertificateModal certificateId={3} onClose={() => {}} /></AntApp>)
    expect(await screen.findByRole('heading', { name: 'CERTIFICATE OF COMPLETION' })).toBeInTheDocument()
    expect(screen.getByText('Meera Iyer')).toBeInTheDocument()
    expect(screen.getByText('92%')).toBeInTheDocument()
    expect(screen.getByAltText('Logo')).toHaveAttribute('src', '/sagarsoft-logo.png')
    expect(screen.getByText('KAN-1')).toBeInTheDocument()
    expect(document.querySelector('iframe')).toBeNull()
  })

  it.each([
    [undefined, 'classic', 1], // the gold seal
    ['classic', 'classic', 1],
    ['modern', 'modern', 1], // the round badge on the footer band
    ['elegant', 'elegant', 3], // the medal between two laurels
    ['corporate', 'corporate', 1], // the shield badge
    ['minimal', 'minimal', 1], // the shield badge
    ['sidebar', 'sidebar', 1], // the seal in the side panel
  ] as const)('draws the template design %s as %s', async (layout, design, ornaments) => {
    detail.mockResolvedValue({
      number: 'KAN-2', learnerName: 'Ravi Kumar', courseName: 'First Aid', score: null, issuedAt: '2026-11-02T10:00:00Z', validUntil: null,
      logo: null, backgroundImage: null, colors: ['#111111', '#222222', '#333333'], titleText: 'CERTIFICATE OF COMPLETION',
      introText: 'This is to certify that', showPassScore: true, signers: [{ title: 'Kanvas', name: '' }], ...(layout ? { layout } : {}),
    })
    render(<AntApp><CertificateModal certificateId={4} onClose={() => {}} /></AntApp>)
    await screen.findByText('Ravi Kumar')
    const sheet = document.querySelector('[data-design]')!
    expect(sheet).toHaveAttribute('data-design', design)
    expect(sheet.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(ornaments)
  })

  it("puts the tenant's own logo top-right and the template's logo top-left, as the PDF does", async () => {
    detail.mockResolvedValue({
      number: 'KAN-3', learnerName: 'Sara Khan', courseName: 'POSH', score: 80, issuedAt: '2026-11-02T10:00:00Z', validUntil: null,
      logo: null, backgroundImage: null, colors: ['#111111', '#222222', '#333333'], titleText: 'CERTIFICATE OF COMPLETION',
      introText: 'This is to certify that', showPassScore: false, signers: [{ title: 'HR', name: 'Asha' }], layout: 'modern',
      tenantLogoUrl: '/lms/branding/logo/acme.png',
    })
    render(<AntApp><CertificateModal certificateId={5} onClose={() => {}} /></AntApp>)
    await screen.findByText('Sara Khan')
    expect(screen.getByAltText('Partner logo').getAttribute('src')).toMatch(/\/lms\/branding\/logo\/acme\.png$/)
    expect(screen.getByAltText('Logo')).toHaveAttribute('src', '/sagarsoft-logo.png')
    expect(screen.queryByText(/with a score of/)).toBeNull() // the template hides the score
    expect(screen.getByRole('img', { name: 'Certificate of Sara Khan for POSH' })).toBeInTheDocument()
  })

  it('says so when the certificate cannot be read, with nothing to download', async () => {
    render(ui(7))
    expect(await screen.findByText('no details')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Download PDF/ })).toBeNull()
    expect(document.querySelector('iframe')).toBeNull()
  })

  it('reopening the certificate loads it again', async () => {
    detail.mockResolvedValue(issued('KAN-7'))
    const { rerender } = render(ui(7))
    await screen.findByText('Meera Iyer')
    rerender(ui(null))
    rerender(ui(7))
    await screen.findByText('Meera Iyer')
    expect(detail).toHaveBeenCalledTimes(2)
  })

  it('has the platform popup: course title, "Certificate preview", Close and Download PDF of the drawn sheet', async () => {
    detail.mockResolvedValue(issued('KAN-9'))
    const onClose = vi.fn()
    render(<AntApp><CertificateModal certificateId={9} title="Fire Safety" onClose={onClose} /></AntApp>)
    expect(screen.getByText('Fire Safety')).toBeInTheDocument()
    expect(screen.getByText('Certificate preview')).toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: /Download PDF/ }))
    expect(savePdf).toHaveBeenCalledWith(expect.any(HTMLElement), 'certificate-KAN-9.pdf')
    const [page] = savePdf.mock.calls[0] as unknown as [HTMLElement]
    expect(page).toHaveClass('cert-paper-page') // the unscaled page, not the scaled frame around it
    expect(page.querySelector('[data-design]')).not.toBeNull()
    await userEvent.click(screen.getByText('Close'))
    expect(onClose).toHaveBeenCalled()
  })

  it('tells the user when the PDF cannot be made', async () => {
    detail.mockResolvedValue(issued('KAN-10'))
    savePdf.mockRejectedValueOnce(new Error('canvas tainted'))
    render(ui(10))
    await userEvent.click(await screen.findByRole('button', { name: /Download PDF/ }))
    expect(await screen.findByText('The certificate PDF could not be made. Please try again.')).toBeInTheDocument()
  })
})
