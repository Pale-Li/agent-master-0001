import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  Bot,
  BookOpen,
  Check,
  Cpu,
  FileText,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Trash2,
  Users,
  Wrench,
  Boxes,
  type LucideIcon,
} from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { Pagination } from '@/components/dawn/Pagination'
import { EmptyState } from '@/components/dawn/EmptyState'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { Modal } from '@/components/dawn/Modal'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { USE_MOCK } from '@/services/config'
import { apiSystemService } from '@/services/api/system'
import type { BackendPermission, BackendRole } from '@/services/api/system'
import { PERMISSION_GROUPS } from '@/config/permissions'

const PAGE_SIZE = 10

const RESOURCE_ICONS: Record<string, LucideIcon> = {
  user: Users,
  role: ShieldCheck,
  permission: KeyRound,
  provider: Server,
  model: Cpu,
  prompt: FileText,
  knowledge: BookOpen,
  tool: Wrench,
  agent: Bot,
}

function resourceIcon(resource: string): LucideIcon {
  return RESOURCE_ICONS[resource] ?? Boxes
}

function errText(err: unknown): string {
  return err instanceof Error && err.message ? err.message : '操作失败，请稍后重试'
}

function roleBadge(role: BackendRole): { className: string; text: string } {
  if (role.code === 'admin') return { className: 'badge badge--azure', text: '内置' }
  if (role.code === 'operator') return { className: 'badge badge--teal', text: '默认角色' }
  return { className: 'badge badge--slate', text: '自定义' }
}

interface RoleFormModalProps {
  open: boolean
  role: BackendRole | null
  onClose: () => void
  onSaved: () => void
}

function RoleFormModal({ open, role, onClose, onSaved }: RoleFormModalProps) {
  const toast = useToast()
  const [form, setForm] = useState({ code: '', name: '', description: '' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (open) {
      setForm({
        code: role?.code ?? '',
        name: role?.name ?? '',
        description: role?.description ?? '',
      })
      setError('')
    }
  }, [open, role])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!role && !form.code.trim()) {
      setError('请填写角色编码')
      return
    }
    if (!form.name.trim()) {
      setError('请填写角色名称')
      return
    }
    setSaving(true)
    setError('')
    try {
      if (role) {
        await apiSystemService.updateRole(role.id, {
          name: form.name.trim(),
          description: form.description.trim() || undefined,
        })
        toast('角色已更新')
      } else {
        await apiSystemService.createRole({
          code: form.code.trim(),
          name: form.name.trim(),
          description: form.description.trim() || undefined,
        })
        toast('角色已创建')
      }
      onSaved()
      onClose()
    } catch (err) {
      setError(errText(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={role ? '编辑角色' : '创建角色'}
      sub={role ? '角色编码不可修改，仅可修改名称与描述' : '角色编码创建后不可修改，新角色初始无权限'}
      footer={
        <>
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={saving}>
            取消
          </button>
          <button className="btn btn-primary" type="submit" form="role-form" disabled={saving}>
            <Check className="icon" aria-hidden="true" />
            <span>{saving ? '保存中...' : role ? '保存修改' : '创建角色'}</span>
          </button>
        </>
      }
    >
      <form id="role-form" className="form-grid" onSubmit={handleSubmit}>
        <div className="field">
          <label className="label" htmlFor="role-code">
            角色编码{role ? null : <span className="req">*</span>}
          </label>
          <input
            className="input"
            id="role-code"
            type="text"
            placeholder="如 auditor"
            value={form.code}
            onChange={(event) => setForm((current) => ({ ...current, code: event.target.value }))}
            disabled={saving || Boolean(role)}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="role-name">
            角色名称<span className="req">*</span>
          </label>
          <input
            className="input"
            id="role-name"
            type="text"
            placeholder="如 审计只读"
            value={form.name}
            onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
            disabled={saving}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="role-desc">
            描述
          </label>
          <input
            className="input"
            id="role-desc"
            type="text"
            placeholder="可选"
            value={form.description}
            onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
            disabled={saving}
          />
        </div>
        {error ? <p className="hint" style={{ color: 'var(--amber)' }}>{error}</p> : null}
      </form>
    </Modal>
  )
}

interface AssignPermissionsModalProps {
  open: boolean
  role: BackendRole | null
  onClose: () => void
  onSaved: () => void
}

function AssignPermissionsModal({ open, role, onClose, onSaved }: AssignPermissionsModalProps) {
  const toast = useToast()
  const [allPerms, setAllPerms] = useState<BackendPermission[]>([])
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open || !role) return
    let cancelled = false
    setLoading(true)
    setError('')
    apiSystemService
      .getPermissions()
      .then((permissions) => {
        if (cancelled) return
        setAllPerms(permissions)
        setSelected(new Set(role.permissions.map((permission) => permission.id)))
      })
      .catch((err) => {
        if (!cancelled) setError(errText(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, role])

  const permByCode = useMemo(
    () => new Map(allPerms.map((permission) => [permission.code, permission] as const)),
    [allPerms],
  )

  const groups = useMemo(
    () =>
      PERMISSION_GROUPS.map((group) => {
        const items = group.permissions
          .map((definition) => permByCode.get(definition.code))
          .filter((permission): permission is BackendPermission => Boolean(permission))
        return { resource: group.resource, label: group.label, items }
      }).filter((group) => group.items.length > 0),
    [permByCode],
  )

  const allIds = useMemo(() => allPerms.map((permission) => permission.id), [allPerms])
  const allChecked = allIds.length > 0 && allIds.every((id) => selected.has(id))

  const toggleOne = (id: number) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleGroup = (ids: number[], checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current)
      ids.forEach((id) => {
        if (checked) next.delete(id)
        else next.add(id)
      })
      return next
    })
  }

  const handleSave = async () => {
    if (!role) return
    setSaving(true)
    try {
      await apiSystemService.assignRolePermissions(role.id, Array.from(selected))
      toast('角色权限已更新')
      onSaved()
      onClose()
    } catch (err) {
      toast(errText(err), 'warn')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={role ? `分配权限 · ${role.name}` : '分配权限'}
      sub="勾选后保存将覆盖该角色当前权限，权限调整在下一次请求立即生效"
      footer={
        <>
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={saving}>
            取消
          </button>
          <button className="btn btn-primary" type="button" onClick={handleSave} disabled={saving || loading}>
            <Check className="icon" aria-hidden="true" />
            <span>{saving ? '保存中...' : '保存权限'}</span>
          </button>
        </>
      }
    >
      {loading ? (
        <p className="muted">正在加载权限清单…</p>
      ) : error ? (
        <InfoBanner tone="warn">{error}</InfoBanner>
      ) : (
        <>
          <label className="option-row">
            <span className="inline">
              <input type="checkbox" checked={allChecked} onChange={() => {
                setSelected(allChecked ? new Set<number>() : new Set(allIds))
              }} />
              <strong>全选</strong>
            </span>
            <span className="hint">已选 {selected.size} / {allPerms.length} 项</span>
          </label>
          <div className="perm-assign-grid">
            {groups.map((group) => {
              const Icon = resourceIcon(group.resource)
              const ids = group.items.map((permission) => permission.id)
              const groupChecked = ids.length > 0 && ids.every((id) => selected.has(id))
              const groupPartial = !groupChecked && ids.some((id) => selected.has(id))
              return (
                <div className="perm-assign-group" key={group.resource}>
                  <h4 className="form-section-title">
                    <span className="inline">
                      <input
                        type="checkbox"
                        checked={groupChecked}
                        ref={(element) => {
                          if (element) element.indeterminate = groupPartial
                        }}
                        onChange={() => toggleGroup(ids, groupChecked)}
                      />
                      <Icon className="icon" aria-hidden="true" />
                      {group.label}
                    </span>
                    <span className="hint">{ids.length} 项</span>
                  </h4>
                  <div className="option-list">
                    {group.items.map((permission) => (
                      <label className="option-row" key={permission.id}>
                        <span className="inline">
                          <input
                            type="checkbox"
                            checked={selected.has(permission.id)}
                            onChange={() => toggleOne(permission.id)}
                          />
                          <span className="code">{permission.code}</span>
                        </span>
                        <span className="hint">{permission.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
          <InfoBanner>
            分配权限需要 <span className="code">role:assign</span> 权限，并需要{' '}
            <span className="code">permission:list</span> 权限加载权限清单。
          </InfoBanner>
        </>
      )}
    </Modal>
  )
}

interface DeleteRoleModalProps {
  open: boolean
  target: BackendRole | null
  onClose: () => void
  onDeleted: () => void
}

function DeleteRoleModal({ open, target, onClose, onDeleted }: DeleteRoleModalProps) {
  const toast = useToast()
  const [deleting, setDeleting] = useState(false)

  const handleDelete = async () => {
    if (!target) return
    setDeleting(true)
    try {
      await apiSystemService.deleteRole(target.id)
      toast('角色已删除')
      onDeleted()
      onClose()
    } catch (err) {
      toast(errText(err), 'warn')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="删除角色？"
      sub={target ? `即将删除角色「${target.name}」` : undefined}
      footer={
        <>
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={deleting}>
            取消
          </button>
          <button className="btn btn-warn" type="button" onClick={handleDelete} disabled={deleting}>
            {deleting ? '删除中...' : '确认删除'}
          </button>
        </>
      }
    >
      <InfoBanner tone="warn">
        删除角色后，该角色的权限关联与用户绑定会一并解除。内置 admin 角色不可删除；若被后端拒绝，将展示可读的业务错误提示。
      </InfoBanner>
    </Modal>
  )
}

export default function SystemRoles() {
  const { hasPermission } = useAuth()
  const toast = useToast()

  const [roles, setRoles] = useState<BackendRole[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [keywordInput, setKeywordInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)

  const [formOpen, setFormOpen] = useState(false)
  const [editRole, setEditRole] = useState<BackendRole | null>(null)
  const [assignTarget, setAssignTarget] = useState<BackendRole | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<BackendRole | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiSystemService.searchRoles({
        page,
        page_size: PAGE_SIZE,
        keyword: search || undefined,
      })
      setRoles(res.items)
      setTotal(res.total)
    } catch (err) {
      toast(errText(err), 'warn')
    } finally {
      setLoading(false)
    }
  }, [page, search, toast])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(keywordInput.trim())
      setPage(1)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [keywordInput])

  useEffect(() => {
    void load()
  }, [load])

  const builtinCount = roles.filter((role) => role.code === 'admin').length
  const customCount = roles.length - builtinCount

  const openCreate = () => {
    setEditRole(null)
    setFormOpen(true)
  }

  const openEdit = (role: BackendRole) => {
    setEditRole(role)
    setFormOpen(true)
  }

  const openDelete = (role: BackendRole) => {
    if (role.code === 'admin') {
      toast('内置 admin 角色不可删除', 'warn')
      return
    }
    setDeleteTarget(role)
  }

  return (
    <div>
      {USE_MOCK ? (
        <InfoBanner tone="warn">
          当前为 mock 模式，用户/角色/权限页面需要真实后端，请设置 VITE_USE_MOCK=false。
        </InfoBanner>
      ) : null}
      <PageHeader
        title="角色管理"
        sub="管理系统角色及权限分配。删除内置 admin 角色会被拒绝，角色编码创建后不可修改。"
        actions={
          hasPermission('role:create') ? (
            <button className="btn btn-primary" type="button" onClick={openCreate}>
              <Plus className="icon" aria-hidden="true" />
              <span>创建角色</span>
            </button>
          ) : undefined
        }
      />

      {roles.length > 0 ? (
        <div className="role-cards">
          {roles.slice(0, 3).map((role) => {
            const featured = role.code === 'admin'
            const badge = roleBadge(role)
            return (
              <div className={`role-card${featured ? ' is-featured' : ''}`} key={role.id}>
                <div className="role-card-head">
                  <h3>
                    {role.name} <span className="code">{role.code}</span>
                  </h3>
                  <span className={badge.className}>{badge.text}</span>
                </div>
                <p>{role.description || '暂无描述'}</p>
                <div className="role-stat">
                  <strong>{role.permissions.length}</strong>
                  <span>项权限</span>
                </div>
                <div className="inline mt-12">
                  {hasPermission('role:assign') ? (
                    <button className="btn btn-ghost btn-sm" type="button" onClick={() => setAssignTarget(role)}>
                      <KeyRound className="icon" aria-hidden="true" />
                      <span>{featured ? '查看权限' : '分配权限'}</span>
                    </button>
                  ) : null}
                  {featured ? (
                    <span className="chip chip--slate">
                      <Lock className="icon" aria-hidden="true" />
                      不可删除
                    </span>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      ) : null}

      <Panel
        flush
        title="角色列表"
        sub={`共 ${total} 个角色，本页 ${roles.length} 个（${builtinCount} 个内置、${customCount} 个自定义/默认）`}
        tools={
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => void load()} disabled={loading}>
            <RefreshCw className="icon" aria-hidden="true" />
            <span>刷新</span>
          </button>
        }
      >
        <div className="panel-body mb-14">
          <div className="toolbar">
            <div className="toolbar-left">
              <label className="search-field">
                <Search className="icon" aria-hidden="true" />
                <input
                  type="search"
                  placeholder="搜索角色名称或编码"
                  aria-label="搜索角色"
                  value={keywordInput}
                  onChange={(event) => setKeywordInput(event.target.value)}
                />
              </label>
            </div>
            <div className="toolbar-right">
              <span className="hint">角色编码创建后不可修改</span>
            </div>
          </div>
        </div>

        <div className="table-wrap">
          {loading ? (
            <div className="empty-state"><strong>加载中…</strong></div>
          ) : roles.length === 0 ? (
            <EmptyState
              title="暂无角色"
              description={search ? '没有匹配的角色，换个关键词试试。' : '当前还没有角色，先创建一个吧。'}
              action={
                hasPermission('role:create') ? (
                  <button className="btn btn-primary btn-sm" type="button" onClick={openCreate}>
                    <Plus className="icon" aria-hidden="true" />
                    <span>创建角色</span>
                  </button>
                ) : undefined
              }
            />
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>角色编码</th>
                  <th>角色名称</th>
                  <th>描述</th>
                  <th>权限数</th>
                  <th>状态</th>
                  <th className="actions-cell">操作</th>
                </tr>
              </thead>
              <tbody>
                {roles.map((role) => {
                  const isBuiltin = role.code === 'admin'
                  return (
                    <tr key={role.id}>
                      <td><span className="code">{role.code}</span></td>
                      <td>{role.name}</td>
                      <td><span className="hint">{role.description || '—'}</span></td>
                      <td>{role.permissions.length}</td>
                      <td><span className="badge badge--teal">启用</span></td>
                      <td className="actions-cell">
                        <div className="row-actions">
                          {hasPermission('role:assign') ? (
                            <button
                              className="icon-btn"
                              type="button"
                              title="分配权限"
                              aria-label={`为 ${role.name} 分配权限`}
                              onClick={() => setAssignTarget(role)}
                            >
                              <KeyRound className="icon" aria-hidden="true" />
                            </button>
                          ) : null}
                          {hasPermission('role:update') ? (
                            <button
                              className="icon-btn"
                              type="button"
                              title="编辑"
                              aria-label={`编辑 ${role.name}`}
                              onClick={() => openEdit(role)}
                            >
                              <Pencil className="icon" aria-hidden="true" />
                            </button>
                          ) : null}
                          {hasPermission('role:delete') ? (
                            <button
                              className="icon-btn danger"
                              type="button"
                              disabled={isBuiltin}
                              title={isBuiltin ? '内置角色不可删除' : '删除角色'}
                              aria-label={`删除 ${role.name}${isBuiltin ? '（内置角色不可删除）' : ''}`}
                              onClick={() => openDelete(role)}
                            >
                              <Trash2 className="icon" aria-hidden="true" />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>

        <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />
      </Panel>

      <RoleFormModal
        open={formOpen}
        role={editRole}
        onClose={() => setFormOpen(false)}
        onSaved={() => void load()}
      />
      <AssignPermissionsModal
        open={assignTarget !== null}
        role={assignTarget}
        onClose={() => setAssignTarget(null)}
        onSaved={() => void load()}
      />
      <DeleteRoleModal
        open={deleteTarget !== null}
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={() => void load()}
      />
    </div>
  )
}
