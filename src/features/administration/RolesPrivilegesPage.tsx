import { useMemo, useState, type CSSProperties } from 'react'
import { Button, Checkbox, Tag } from 'antd'
import { ChevronDown, Lock } from 'lucide-react'
import { resetRolePrivileges, listPrivileges, listRoles, saveRolePrivileges } from '../../api/admin'
import type { Privilege, Role } from '../../api/types'
import { useAuth } from '../../auth/AuthContext'
import { ConfirmModal } from '../../components/ui/ConfirmModal'
import { ErrorBlock, LoadingBlock } from '../../components/ui/State'
import { useNotify } from '../../hooks/useNotify'
import { useQuery } from '../../hooks/useQuery'
import './RolesPrivilegesPage.css'

/** The admin role can never lose these (the server answers 409 too). Only the codes are known to the UI. */
const LOCKED_FOR_ADMIN = ['role.manage', 'user.manage']
const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x))
const humanize = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())

type Pending = { kind: 'save' | 'reset'; role: Role } | null

export default function RolesPrivilegesPage() {
  const rolesQ = useQuery(listRoles, 'roles')
  const privsQ = useQuery(listPrivileges, 'privileges')
  const { reloadMe } = useAuth()
  const notify = useNotify()

  // Server truth comes from the API; savedLocal holds the answer of a save/reset, edits the unsaved checkbox changes.
  const [savedLocal, setSavedLocal] = useState<Record<number, Set<string>>>({})
  const [edits, setEdits] = useState<Record<number, Set<string>>>({})
  const [pending, setPending] = useState<Pending>(null)
  const [closedModules, setClosedModules] = useState<Set<string>>(new Set())
  const saved: Record<number, Set<string>> = {}
  for (const r of rolesQ.data ?? []) saved[r.id] = savedLocal[r.id] ?? new Set(r.privileges)
  const draft: Record<number, Set<string>> = {}
  for (const r of rolesQ.data ?? []) draft[r.id] = edits[r.id] ?? saved[r.id]

  const groups = useMemo(() => {
    const m = new Map<string, Privilege[]>()
    for (const p of privsQ.data ?? []) m.set(p.module, [...(m.get(p.module) ?? []), p])
    return [...m.entries()]
  }, [privsQ.data])

  if ((rolesQ.loading && !rolesQ.data) || (privsQ.loading && !privsQ.data)) return <LoadingBlock />
  const err = rolesQ.error ?? privsQ.error
  if (err && (!rolesQ.data || !privsQ.data)) return <ErrorBlock error={err} onRetry={() => { rolesQ.refetch(); privsQ.refetch() }} />
  const roles = rolesQ.data ?? []

  const toggle = (role: Role, code: string, on: boolean) =>
    setEdits((d) => {
      const next = new Set(d[role.id] ?? saved[role.id])
      if (on) next.add(code)
      else next.delete(code)
      return { ...d, [role.id]: next }
    })

  const toggleModule = (module: string) =>
    setClosedModules((c) => {
      const next = new Set(c)
      if (!next.delete(module)) next.add(module)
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
                <th scope="col" className="rp-name">Privilege</th>
                {roles.map((r) => (
                  <th scope="col" key={r.id}>
                    <div className="rp-role">
                      <span className="rp-role-name" title={r.name}>{r.name}</span>
                      {draft[r.id] && saved[r.id] && !sameSet(draft[r.id], saved[r.id]) && <Tag color="orange">Unsaved</Tag>}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map(([module, items]) => (
                <GroupRows key={module} module={module} items={items} roles={roles} draft={draft} saved={saved} open={!closedModules.has(module)} onToggleOpen={() => toggleModule(module)} onToggle={toggle} />
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td className="rp-name" />
                {roles.map((r) => {
                  const dirty = !!draft[r.id] && !!saved[r.id] && !sameSet(draft[r.id], saved[r.id])
                  return (
                    <td key={r.id}>
                      <div className="rp-actions">
                        {dirty && <Button type="primary" size="small" onClick={() => setPending({ kind: 'save', role: r })}>Save {r.name}</Button>}
                        <Button type="text" size="small" onClick={() => setPending({ kind: 'reset', role: r })}>Reset to Default</Button>
                      </div>
                    </td>
                  )
                })}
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
          ? 'These changes will affect all users assigned to this role in your organisation and will take effect on their next request.'
          : 'Your organisation-specific changes for this role will be removed and the standard privileges restored.'}
      </ConfirmModal>
    </>
  )
}

function GroupRows({ module, items, roles, draft, saved, open, onToggleOpen, onToggle }: { module: string; items: Privilege[]; roles: Role[]; draft: Record<number, Set<string>>; saved: Record<number, Set<string>>; open: boolean; onToggleOpen: () => void; onToggle: (r: Role, code: string, on: boolean) => void }) {
  return (
    <>
      <tr>
        <th colSpan={roles.length + 1} scope="colgroup" className="rp-section">
          <button type="button" className="rp-section-label" aria-expanded={open} onClick={onToggleOpen}>
            {humanize(module)}
            <ChevronDown className={open ? 'rp-chevron' : 'rp-chevron is-closed'} size={13} aria-hidden="true" />
          </button>
        </th>
      </tr>
      {open && items.map((p) => (
        <tr key={p.code}>
          <td className="rp-name" title={p.description}>{p.name}</td>
          {roles.map((r) => {
            const locked = r.code === 'admin' && LOCKED_FOR_ADMIN.includes(p.code)
            const checked = !!draft[r.id]?.has(p.code)
            return (
              <td key={r.id} className={checked !== !!saved[r.id]?.has(p.code) ? 'rp-check is-changed' : 'rp-check'}>
                <span className="rp-cell">
                  <Checkbox
                    aria-label={`${p.name} for ${r.name}`}
                    checked={checked}
                    disabled={locked}
                    onChange={(e) => onToggle(r, p.code, e.target.checked)}
                  />
                  {locked && <Lock className="rp-lock" size={12} aria-hidden="true" />}
                </span>
              </td>
            )
          })}
        </tr>
      ))}
    </>
  )
}
