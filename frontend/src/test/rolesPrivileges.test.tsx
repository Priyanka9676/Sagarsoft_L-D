import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App as AntApp } from 'antd'
import { listPrivileges, listRoles, saveRolePrivileges } from '../api/admin'
import { P } from '../auth/privileges'
import { privilegeSections } from '../features/administration/privilegeRows'
import RolesPrivilegesPage from '../features/administration/RolesPrivilegesPage'
import { allItems } from '../layouts/navConfig'

vi.mock('../api/admin', () => ({ listRoles: vi.fn(), listPrivileges: vi.fn(), saveRolePrivileges: vi.fn(), resetRolePrivileges: vi.fn() }))
const viewer = vi.hoisted(() => ({ role: 'super_admin', privileges: [] as string[] }))
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: viewer, reloadMe: vi.fn() }) }))

const codes = ['batch.manage', 'enrollment.manage', 'user.manage', 'role.manage', 'ticket.queue.view', 'brand_new.code']
vi.mocked(listPrivileges).mockResolvedValue(codes.map((code, i) => ({ id: i + 1, code, name: code, module: 'x' })) as never)
vi.mocked(listRoles).mockResolvedValue([
  { id: 1, code: 'super_admin', name: 'Super Admin', privileges: ['user.manage', 'role.manage'] },
  { id: 2, code: 'manager', name: 'Manager', privileges: ['batch.manage'] },
] as never)

viewer.privileges = codes

const box = (name: string) => screen.getByRole('checkbox', { name })

describe('Roles & Privileges rows', () => {
  it('lists every menu screen under its menu name', () => {
    const catalog = Object.values(P).map((code, i) => ({ id: i + 1, code, name: code, module: 'x' }))
    const rows = privilegeSections(catalog).flatMap((s) => s.rows)
    for (const item of allItems()) expect(rows.find((r) => r.name === item.label)?.codes).toContain(item.privilege)
    expect(privilegeSections(catalog).map((s) => s.name)).not.toContain('Other')
  })

  it('groups related codes, hides retired ones, keeps unknown ones and saves every code of a row', async () => {
    vi.mocked(saveRolePrivileges).mockResolvedValue({ privileges: ['batch.manage', 'enrollment.manage'] } as never)
    render(<AntApp><RolesPrivilegesPage /></AntApp>)

    expect(await screen.findByText('Course Schedule')).toBeInTheDocument()
    expect(screen.queryByText('ticket.queue.view')).not.toBeInTheDocument()
    expect(screen.getByText('brand_new.code')).toBeInTheDocument()
    expect(box('Roles & Privileges for Super Admin')).toBeDisabled()
    expect(box('Course Schedule for Manager')).toBePartiallyChecked()
    expect(box('All Learning Management for Manager')).toBePartiallyChecked()

    await userEvent.click(box('All Learning Management for Manager'))
    expect(box('Course Schedule for Manager')).toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: 'Save Manager' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }))
    await waitFor(() => expect(saveRolePrivileges).toHaveBeenCalledWith(2, ['batch.manage', 'enrollment.manage']))
  })

  it('offers only what the viewer may change: no higher roles, and no permission the viewer does not hold', async () => {
    Object.assign(viewer, { role: 'hr', privileges: ['role.manage', 'batch.manage'] })
    render(<AntApp><RolesPrivilegesPage /></AntApp>)

    expect(await screen.findByText('Course Schedule')).toBeInTheDocument()
    expect(box('Course Schedule for Super Admin')).toBeDisabled()
    expect(screen.getByRole('img', { name: 'You cannot change the Super Admin role' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Reset to Default' })).toHaveLength(1)
    expect(box('brand_new.code for Manager')).toBeDisabled()
    // the one code of the row the role has can still be taken away
    expect(box('Course Schedule for Manager')).toBeEnabled()
    await userEvent.click(box('Course Schedule for Manager'))
    expect(box('Course Schedule for Manager')).not.toBeChecked()
    expect(box('Course Schedule for Manager')).toBeEnabled()
  })
})
