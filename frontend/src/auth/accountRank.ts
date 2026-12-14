import type { RoleCode } from '../api/types'

// The same rule as the API (backend services/account_rank.py): Super Admin accounts are managed only by a Super Admin,
// Admin accounts only by an Admin or a Super Admin. The screens use it so they offer only what the API will accept.
export const ROLE_NAMES: Record<RoleCode, string> = {
  super_admin: 'Super Admin', admin: 'Admin', l_and_d: 'L&D', hr: 'HR', manager: 'Manager', employee: 'Employee',
}

const RANK: Partial<Record<RoleCode, number>> = { super_admin: 2, admin: 1 }

export const canManageRole = (actor: RoleCode | undefined, target: RoleCode) =>
  (RANK[target] ?? 0) <= ((actor && RANK[actor]) ?? 0)
