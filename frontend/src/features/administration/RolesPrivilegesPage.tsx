import { createElement, Fragment, useMemo, useState, type CSSProperties } from 'react'
import { Button, Checkbox, Tag } from 'antd'
import { ChevronDown, Lock } from 'lucide-react'
import { resetRolePrivileges, listPrivileges, listRoles, saveRolePrivileges } from '../../api/admin'
import type { Role } from '../../api/types'
import { canManageRole } from '../../auth/accountRank'
import { useAuth } from '../../auth/AuthContext'
import { ConfirmModal } from '../../components/ui/ConfirmModal'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import { allItems } from '../../layouts/navConfig'
import { privilegeSections, type PrivilegeRow, type PrivilegeSection } from './privilegeRows'
import './RolesPrivilegesPage.css'

/** The admin and Super Admin roles can never lose these (the server answers 409 too). Only the codes are known to the UI. */
const LOCKED_FOR_ADMIN = ['role.manage', 'user.manage']
const ADMIN_ROLES = ['admin', 'super_admin']
const isLocked = (role: Role, code: string) => ADMIN_ROLES.includes(role.code) && LOCKED_FOR_ADMIN.includes(code)
const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x))

/** Each screen wears the icon it has in the menu. */
const ICONS = new Map(allItems().map((item) => [item.label, item.icon]))

type Pending = { kind: 'save' | 'reset'; role: Role } | null
type Matrix = {
  roles: Role[]
  draft: Record<number, Set<string>>
  saved: Record<number, Set<string>>
  onToggle: (r: Role, codes: string[], on: boolean) => void
  /** false: a role ranked above the viewer's own, shown but not changeable */
  manages: (r: Role) => boolean
  /** what the viewer holds, and so may hand out */
  mine: Set<string>
}

export default function RolesPrivilegesPage() {
  const rolesQ = useQuery(listRoles, 'roles')
  const privsQ = useQuery(listPrivileges, 'privileges')
  const { user: me, reloadMe } = useAuth()
  const notify = useNotify()

  // Server truth comes from the API; savedLocal holds the answer of a save/reset, edits the unsaved checkbox changes.
  const [savedLocal, setSavedLocal] = useState<Record<number, Set<string>>>({})
  const [edits, setEdits] = useState<Record<number, Set<string>>>({})
  const [pending, setPending] = useState<Pending>(null)
  const [closed, setClosed] = useState<Set<string>>(new Set())
  const saved: Record<number, Set<string>> = {}
  for (const r of rolesQ.data ?? []) saved[r.id] = savedLocal[r.id] ?? new Set(r.privileges)
  const draft: Record<number, Set<string>> = {}
  for (const r of rolesQ.data ?? []) draft[r.id] = edits[r.id] ?? saved[r.id]

  const sections = useMemo(() => privilegeSections(privsQ.data ?? []), [privsQ.data])

  if ((rolesQ.loading && !rolesQ.data) || (privsQ.loading && !privsQ.data)) return <LoadingBlock />
  const err = rolesQ.error ?? privsQ.error
  if (err && (!rolesQ.data || !privsQ.data)) return <ErrorBlock error={err} onRetry={() => { rolesQ.refetch(); privsQ.refetch() }} />
  const roles = rolesQ.data ?? []
  const isDirty = (r: Role) => !sameSet(draft[r.id], saved[r.id])

  const toggle = (role: Role, codes: string[], on: boolean) =>
    setEdits((d) => {
      const next = new Set(d[role.id] ?? saved[role.id])
      for (const code of codes) {
        if (on) next.add(code)
        else next.delete(code)
      }
      return { ...d, [role.id]: next }
    })

  const toggleSection = (name: string) =>
    setClosed((c) => {
      const next = new Set(c)
      if (!next.delete(name)) next.add(name)
      return next
    })

  const apply = async () => {
    if (!pending) return
    const { kind, role } = pending
    try {
      const r = kind === 'save' ? await saveRolePrivileges(role.id, [...draft[role.id]]) : await resetRolePrivileges(role.id)
      const effective = new Set<string>('privileges' in r ? r.privileges : [])
      setSavedLocal((s) => ({ ...s, [role.id]: effective }))
      setEdits(({ [role.id]: _gone, ...rest }) => rest)
      notify.success(kind === 'save' ? `${role.name} privileges saved.` : `${role.name} reset to default.`)
      setPending(null)
      await reloadMe() // menu and guards come from /lms/auth/me
    } catch (e) {
      notify.error(e) // includes the server's 409 message, e.g. admin cannot lose role.manage
      setPending(null)
    }
  }

  const manages = (r: Role) => canManageRole(me?.role, r.code)
  const matrix: Matrix = { roles, draft, saved, onToggle: toggle, manages, mine: new Set(me?.privileges) }

  return (
    <>
      <div className="rp-matrix" style={{ '--rp-roles': roles.length } as CSSProperties}>
        <div className="rp-scroll scrollbar-thin">
          <table className="rp-table" aria-label="Roles and Privileges">
            <colgroup>
              <col className="rp-col-name" />
              {roles.map((r) => <col key={r.id} />)}
            </colgroup>
            <thead>
              <tr>
                <th scope="col" className="rp-name">Screen</th>
                {roles.map((r) => (
                  <th scope="col" key={r.id}>
                    <div className="rp-role">
                      <span className="rp-role-name" title={r.name}>{r.name}</span>
                      {!manages(r) && (
                        <span className="rp-role-locked" role="img" aria-label={`You cannot change the ${r.name} role`} title={`Only a higher role can change the ${r.name} role`}>
                          <Lock size={12} />
                        </span>
                      )}
                      {isDirty(r) && <Tag color="orange">Unsaved</Tag>}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sections.map((section) => {
                const open = !closed.has(section.name)
                return (
                  <Fragment key={section.name}>
                    <SectionLine section={section} open={open} onToggleOpen={() => toggleSection(section.name)} {...matrix} />
                    {open && section.rows.map((row) => <PermissionLine key={row.key} row={row} {...matrix} />)}
                  </Fragment>
                )
              })}
            </tbody>
            <tfoot>
              <tr>
                <td className="rp-name" />
                {roles.map((r) => (
                  <td key={r.id}>
                    <div className="rp-actions">
                      {isDirty(r) && <Button type="primary" size="small" onClick={() => setPending({ kind: 'save', role: r })}>Save {r.name}</Button>}
                      {manages(r) && <Button type="text" size="small" onClick={() => setPending({ kind: 'reset', role: r })}>Reset to Default</Button>}
                    </div>
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <ConfirmModal
        open={!!pending}
        title={pending?.kind === 'save' ? `Save privileges for ${pending.role.name}?` : `Reset ${pending?.role.name} to default?`}
        okText={pending?.kind === 'save' ? 'Save' : 'Reset'}
        danger={pending?.kind === 'reset'}
        onCancel={() => setPending(null)}
        onConfirm={apply}
      >
        {pending?.kind === 'save'
          ? 'These changes will affect all users assigned to this role and will take effect on their next request.'
          : 'Your changes to this role will be removed and the standard privileges restored.'}
      </ConfirmModal>
    </>
  )
}

/** One role's box for a set of codes: ticked when it has them all, a small square when it has only some. */
function Cell({ role, codes, label, draft, saved, onToggle, manages, mine }: Omit<Matrix, 'roles'> & { role: Role; codes: string[]; label: string }) {
  const granted = codes.filter((c) => draft[role.id].has(c)).length
  const changed = codes.some((c) => draft[role.id].has(c) !== saved[role.id].has(c))
  // what this role can never lose stays as it is
  const unlocked = codes.filter((c) => !isLocked(role, c))
  // the viewer can take away anything, but can only give what they hold themselves (or put back what the role has)
  const addable = unlocked.filter((c) => !draft[role.id].has(c) && (mine.has(c) || saved[role.id].has(c)))
  const removable = unlocked.filter((c) => draft[role.id].has(c))
  const editable = manages(role) && addable.length + removable.length > 0
  const notMine = manages(role) && !editable && unlocked.length > 0
  return (
    <td className={changed ? 'rp-check is-changed' : 'rp-check'} title={notMine ? 'You can only grant permissions that you have yourself' : undefined}>
      <span className="rp-cell">
        <Checkbox
          aria-label={`${label} for ${role.name}`}
          checked={granted === codes.length}
          indeterminate={granted > 0 && granted < codes.length}
          disabled={!editable}
          onChange={(e) => (e.target.checked && addable.length > 0 ? onToggle(role, addable, true) : onToggle(role, removable, false))}
        />
        {unlocked.length === 0 && <Lock className="rp-lock" size={12} aria-hidden="true" />}
      </span>
    </td>
  )
}

/** The section's name closes and opens it; its boxes turn the whole section on or off for a role. */
function SectionLine({ section, open, onToggleOpen, roles, ...cell }: Matrix & { section: PrivilegeSection; open: boolean; onToggleOpen: () => void }) {
  const codes = section.rows.flatMap((r) => r.codes)
  return (
    <tr className="rp-section">
      <th scope="row" className="rp-name">
        <button type="button" className="rp-section-label" aria-expanded={open} onClick={onToggleOpen}>
          <ChevronDown className={open ? 'rp-chevron' : 'rp-chevron is-closed'} size={14} aria-hidden="true" />
          {section.name}
        </button>
      </th>
      {roles.map((r) => <Cell key={r.id} role={r} codes={codes} label={`All ${section.name}`} {...cell} />)}
    </tr>
  )
}

function PermissionLine({ row, roles, ...cell }: Matrix & { row: PrivilegeRow }) {
  const icon = row.action ? undefined : ICONS.get(row.name)
  return (
    <tr className={row.action ? 'rp-action' : undefined}>
      <th scope="row" className="rp-name" title={row.hint}>
        <span className="rp-title">
          {icon && createElement(icon, { className: 'rp-icon', size: 15, 'aria-hidden': true })}
          {row.name}
        </span>
      </th>
      {roles.map((r) => <Cell key={r.id} role={r} codes={row.codes} label={row.name} {...cell} />)}
    </tr>
  )
}
