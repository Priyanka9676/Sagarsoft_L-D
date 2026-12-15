import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App as AntApp } from 'antd'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import * as platform from '../api/platform'
import AuditLogPage from '../features/administration/AuditLogPage'
import CourseCategoriesPage from '../features/administration/course-categories'
import { saveBrand } from '../features/administration/branding/saveBrand'
import { draftOf } from '../features/administration/branding/previewModel'
import { visibleGroups } from '../layouts/navConfig'

vi.mock('../api/platform', async (original) => ({
  ...(await original<typeof platform>()),
  listAuditLog: vi.fn(), exportAuditLog: vi.fn(),
  listCategories: vi.fn(), createCategory: vi.fn(), updateCategory: vi.fn(), listMasters: vi.fn(), createMaster: vi.fn(), getLoginBrand: vi.fn(), saveLoginBrand: vi.fn(), uploadBrandImage: vi.fn(),
}))
const api = vi.mocked(platform)
const show = (page: ReactElement) => render(<AntApp><MemoryRouter>{page}</MemoryRouter></AntApp>)

beforeEach(() => vi.resetAllMocks())

describe('menu', () => {
  it('shows each administration page only to those with its own privilege', () => {
    const labels = (has: (p: string) => boolean) => visibleGroups(has).flatMap((g) => g.items.map((i) => i.label))
    const pages = ['Course Categories', 'Audit Log']
    expect(labels((p) => p === 'course_category.manage' || p === 'audit_log.view')).toEqual(pages)
    expect(labels((p) => p === 'settings.manage')).toEqual([])
    expect(labels((p) => p === 'learning.view')).toEqual(['My Learning'])
  })
})

describe('Audit Log', { timeout: 20000 }, () => {
  const entry = { id: 1, createdAt: '2026-12-02T10:00:00Z', action: 'course_created', entityType: 'course', entityId: '3', outcome: 'success', performedBy: 'Asha', role: 'admin', ipAddress: '10.0.0.1', details: { name: 'Safety', changed: ['code'] } }

  it('lists what was done in words, and exports the filtered list', async () => {
    api.listAuditLog.mockResolvedValue({ items: [entry], total: 1, page: 1, pageSize: 15, entityTypes: ['course'] })
    show(<AuditLogPage />)
    expect(await screen.findByText('Course created')).toBeInTheDocument()
    expect(screen.getByText('Asha')).toBeInTheDocument()
    expect(screen.getByText('Name: Safety; Changed: code')).toBeInTheDocument()
    await userEvent.type(screen.getByRole('textbox', { name: 'Search' }), 'asha')
    await waitFor(() => expect(api.listAuditLog.mock.lastCall?.[0]).toMatchObject({ q: 'asha' }))
    await userEvent.click(screen.getByRole('button', { name: /Export/ }))
    expect(api.exportAuditLog).toHaveBeenCalledWith(expect.objectContaining({ q: 'asha' }))
  })

  it('says so when there is nothing', async () => {
    api.listAuditLog.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 15, entityTypes: [] })
    show(<AuditLogPage />)
    expect(await screen.findByText('No entries match these filters.')).toBeInTheDocument()
  })
})

describe('Course Categories', { timeout: 20000 }, () => {
  const category = (id: number, name: string): platform.CourseCategory => ({ id, name, description: null, status: 'Active', courseCount: 0 })

  it('searches, and edits a category', async () => {
    api.listCategories.mockResolvedValue([category(1, 'Technical'), category(2, 'Support')])
    api.updateCategory.mockResolvedValue(category(2, 'Operations'))
    show(<CourseCategoriesPage />)
    await userEvent.type(await screen.findByRole('textbox', { name: 'Search' }), 'supp')
    expect(screen.queryByText('Technical')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Edit Category' }))
    const dialog = await screen.findByRole('dialog')
    const name = within(dialog).getByLabelText('Name')
    expect(name).toHaveValue('Support')
    await userEvent.clear(name)
    await userEvent.type(name, 'Operations')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.updateCategory).toHaveBeenCalledWith(2, { name: 'Operations', description: null, status: 'Active' }))
    await waitFor(() => expect(api.listCategories).toHaveBeenCalledTimes(2))
  })
})

describe('Grades and Bands', { timeout: 20000 }, () => {
  it('adds a band from its own tab', async () => {
    api.listCategories.mockResolvedValue([])
    api.listMasters.mockResolvedValue([])
    api.createMaster.mockResolvedValue({ id: 1, name: 'B1', status: 'Active' })
    show(<CourseCategoriesPage />)
    await userEvent.click(await screen.findByRole('tab', { name: 'Bands' }))
    await userEvent.click(await screen.findByRole('button', { name: /New Band/ }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Name'), ' B1 ')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(api.createMaster).toHaveBeenCalledWith('bands', { name: 'B1' }))
    await waitFor(() => expect(api.listMasters).toHaveBeenCalledTimes(2))
  })
})

describe('saving the brand', () => {
  const brand = { host: 'x', brandId: 5, displayName: 'Acme', shortName: 'A', logoUrl: 'logo.png', faviconUrl: 'icon.png', primaryColor: '#112233' }
  const stored = { logoUrl: '/api/brands/5?image=logo.png', faviconUrl: '/api/brands/5?image=icon.png', loginHeroImageUrl: null }
  const sent = () => api.saveLoginBrand.mock.lastCall?.[0]

  it('sends a picture left alone as the API gave it, and a removed one as null', async () => {
    api.getLoginBrand.mockResolvedValue({ id: 5, ...stored } as platform.LoginBrand)
    await saveBrand({ ...draftOf(brand), faviconUrl: null }, {})
    expect(sent()).toMatchObject({ logoUrl: stored.logoUrl, faviconUrl: null, loginHeroImageUrl: null, displayName: 'Acme' })
    expect(api.uploadBrandImage).not.toHaveBeenCalled()
  })

  it('uploads a picked picture first, also for the very first save', async () => {
    api.getLoginBrand.mockResolvedValue(null)
    api.uploadBrandImage.mockResolvedValue({ url: '/brands/images/new.png' })
    const file = new File(['x'], 'hero.png')
    await saveBrand({ ...draftOf(null), displayName: 'Acme', shortName: 'A', loginHeroImageUrl: 'blob:1' }, { loginHeroImageUrl: file })
    expect(api.uploadBrandImage).toHaveBeenCalledWith('hero', file)
    expect(sent()).toMatchObject({ loginHeroImageUrl: '/brands/images/new.png', logoUrl: null })
  })
})
