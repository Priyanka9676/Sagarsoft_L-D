import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App as AntApp } from 'antd'
import type { CourseDetail } from '../api/types'
import { CourseCertificate } from '../features/learning-management/content/CourseCertificate'
import { certificateIdOf } from '../features/learning-management/content/useTemplateName'

const sample = vi.hoisted(() => vi.fn())
const download = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('../api/learning', () => ({ getContentCertificateSample: sample }))
// a course carries the template's certificateId (its own, or the organisation's); the name is read from the organisation's template list
vi.mock('../api/admin', () => ({ listCertificateTemplates: vi.fn(async () => [{ id: 5, certificateId: '00000000-0000-4000-8000-000000000005', name: 'Safety Certificate', status: 'Active' }]) }))
vi.mock('../features/self-service/certificatePdf', () => ({ downloadCertificatePdf: download }))

const OWN = '00000000-0000-4000-8000-000000000005'
const TENANT = '00000000-0000-4000-8000-000000000009'
// a course the organisation made itself: it issues the course's own certificate
const course = { id: 7, code: 'C007', name: 'Fire Safety', isTenantCreation: true, courseCertificateId: OWN, tenantCertificateId: TENANT, certValidMonths: 12 } as unknown as CourseDetail
// a course the platform made: it issues the organisation's certificate, which may be a platform template the own list does not hold
const assigned = { ...course, id: 8, isTenantCreation: false, courseCertificateId: OWN, tenantCertificateName: 'Platform Gold' } as unknown as CourseDetail
const detail = (layout?: string) => ({
  number: 'SAMPLE', learnerName: 'Sample Learner', courseName: 'Fire Safety', score: 80, issuedAt: '2026-11-12T10:00:00Z', validUntil: null,
  logo: null, backgroundImage: null, colors: ['#7f1d1d', '#d4a93c', '#fbf6f1'], titleText: 'Certificate of Excellence',
  introText: 'This certificate is awarded to', showPassScore: true, signers: [{ title: 'Dean', name: 'Kavya Nair' }], ...(layout ? { layout } : {}),
})

describe('certificateIdOf', () => {
  it('is the own certificate of a course the organisation made, and the organisation certificate of an assigned one', () => {
    expect(certificateIdOf(course)).toBe(OWN)
    expect(certificateIdOf(assigned)).toBe(TENANT)
    expect(certificateIdOf(null)).toBeUndefined()
  })
  it('falls back to certificateId (the create or edit response) for the own certificate', () => {
    expect(certificateIdOf({ isTenantCreation: true, certificateId: OWN })).toBe(OWN)
  })
})

describe('Course content: the certificate a course issues', () => {
  it('shows the course certificate small, with its template and design', async () => {
    sample.mockResolvedValue(detail('elegant'))
    render(<AntApp><CourseCertificate course={course} /></AntApp>)
    expect(await screen.findByRole('img', { name: 'Sample certificate for Fire Safety' })).toBeInTheDocument()
    expect(sample).toHaveBeenCalledWith(7, expect.anything())
    expect(screen.getByText('Safety Certificate')).toBeInTheDocument()
    expect(screen.getByText('Elegant')).toBeInTheDocument()
    expect(document.querySelector('[data-design="elegant"]')).not.toBeNull()
  })

  it('opens the certificate full size, and downloads that drawing as the PDF', async () => {
    sample.mockResolvedValue(detail())
    render(<AntApp><CourseCertificate course={course} /></AntApp>)
    await userEvent.click(await screen.findByRole('button', { name: 'View the Safety Certificate certificate' }))
    expect(await screen.findByText('Certificate · Classic design · Safety Certificate')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Download PDF/ }))
    expect(download).toHaveBeenCalledWith(expect.any(HTMLElement), 'certificate-sample-C007.pdf')
    const [page] = download.mock.calls[0] as unknown as [HTMLElement]
    expect(page).toHaveClass('cert-paper-page')
    expect(page.querySelector('[data-design="classic"]')).not.toBeNull()
  })

  it('names an assigned course by the organisation certificate, not the course own one', async () => {
    sample.mockResolvedValue(detail())
    render(<AntApp><CourseCertificate course={assigned} /></AntApp>)
    expect(await screen.findByText('Platform Gold')).toBeInTheDocument()
    expect(screen.queryByText('Safety Certificate')).toBeNull() // the course's own certificate is not the one issued
  })

  it('shows the default label when the organisation certificate of an assigned course is the default', async () => {
    sample.mockResolvedValue(detail())
    render(<AntApp><CourseCertificate course={{ ...assigned, tenantCertificateName: null } as CourseDetail} /></AntApp>)
    expect(await screen.findByText('Default template')).toBeInTheDocument()
  })

  it('says so when the certificate cannot be drawn', async () => {
    sample.mockRejectedValue(new Error('nope'))
    render(<AntApp><CourseCertificate course={course} /></AntApp>)
    expect(await screen.findByText('Preview not available')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'View the Safety Certificate certificate' })).toBeDisabled()
  })
})
