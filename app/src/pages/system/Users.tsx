import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Check, Plus, RefreshCw, Search, ShieldCheck, Trash2 } from 'lucide-react'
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
import type { BackendUser, BackendRole } from '@/services/api/system'

const PAGE_SIZE = 8

type StatusFilter = 'all' | 'active' | 'disabled'

function errText(err: unknown): string {
  return err instanceof Error && err.message ? err.message : '操作失败，请稍后重试'
}

interface CreateUserModalProps {
  open: boolean
  onClose: () => void
  onCreated: () => void
}

function CreateUserModal({ open, onClose, onCreated }: CreateUserModalProps) {
  const toast = useToast()
  const [form, setForm] = useState({ username: '', email: '', password: '' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (open) {
      setForm({ username: '', email: '', password: '' })
      setError('')
    }
  }, [open])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!form.username.trim() || !form.email.trim() || !form.password) {
      setError('请填写用户名、邮箱与初始密码')
      return
    }
    if (form.password.length < 6) {
      setError('初始密码至少 6 位')
      return
    }
    setSaving(true)
    setError('')
    try {
      await apiSystemService.createUser({
        username: form.username.trim(),
        email: form.email.trim(),
        password: form.password,
      })
      toast('用户已创建')
      onCreated()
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
      title="添加用户"
      sub="创建后可通过“分配角色”授予权限集合"
      footer={
        <>
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={saving}>
            取消
          </button>
          <button className="btn btn-primary" type="submit" form="create-user-form" disabled={saving}>
            <Check className="icon" aria-hidden="true" />
            <span>{saving ? '创建中...' : '创建用户'}</span>
          </button>
        </>
      }
    >
      <form id="create-user-form" className="form-grid" onSubmit={handleSubmit}>
        <div className="field">
          <label className="label" htmlFor="user-username">
            用户名<span className="req">*</span>
          </label>
          <input
            className="input"
            id="user-username"
            type="text"
            placeholder="如 zhangsan"
            value={form.username}
            onChange={(event) => setForm((current) => ({ ...current, username: event.target.value }))}
            disabled={saving}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="user-email">
            邮箱<span className="req">*</span>
          </label>
          <input
            className="input"
            id="user-email"
            type="email"
            placeholder="name@example.com"
            value={form.email}
            onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))}
            disabled={saving}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="user-password">
            初始密码<span className="req">*</span>
          </label>
          <input
            className="input"
            id="user-password"
            type="password"
            placeholder="至少 6 位"
            value={form.password}
            onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))}
            disabled={saving}
          />
        </div>
        {error ? <p className="hint" style={{ color: 'var(--amber)' }}>{error}</p> : null}
      </form>
    </Modal>
  )
}

interface AssignRolesModalProps {
  open: boolean
  target: BackendUser | null
  onClose: () => void
  onSaved: () => void
}

function AssignRolesModal({ open, target, onClose, onSaved }: AssignRolesModalProps) {
  const toast = useToast()
  const [roles, setRoles] = useState<BackendRole[]>([])
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open || !target) return
    let cancelled = false
    setLoading(true)
    setError('')
    Promise.all([apiSystemService.getRoles(), apiSystemService.getUser(target.id)])
      .then(([roleList, detail]) => {
        if (cancelled) return
        setRoles(roleList)
        setSelectedIds(detail.roles.map((role) => role.id))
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
  }, [open, target])

  const toggle = (id: number) => {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    )
  }

  const handleSave = async () => {
    if (!target) return
    setSaving(true)
    try {
      await apiSystemService.assignUserRoles(target.id, selectedIds)
      toast('用户角色已更新')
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
      title={target ? `分配角色 · ${target.username}` : '分配角色'}
      sub="保存后新权限在下一次请求立即生效"
      footer={
        <>
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={saving}>
            取消
          </button>
          <button className="btn btn-primary" type="button" onClick={handleSave} disabled={saving || loading}>
            <Check className="icon" aria-hidden="true" />
            <span>{saving ? '保存中...' : '保存'}</span>
          </button>
        </>
      }
    >
      {loading ? (
        <p className="muted">正在加载角色…</p>
      ) : error ? (
        <InfoBanner tone="warn">{error}</InfoBanner>
      ) : roles.length === 0 ? (
        <EmptyState title="暂无可分配角色" description="请先在角色管理中创建角色。" />
      ) : (
        <div className="option-list">
          {roles.map((role) => (
            <label className="option-row" key={role.id}>
              <span className="inline">
                <input
                  type="checkbox"
                  checked={selectedIds.includes(role.id)}
                  onChange={() => toggle(role.id)}
                />
                <span>{role.name}</span>
                <span className="code">{role.code}</span>
              </span>
              <span className="hint">{role.permissions.length} 项权限</span>
            </label>
          ))}
        </div>
      )}
      <InfoBanner>
        分配角色需要 <span className="code">user:assign</span> 权限，并需要{' '}
        <span className="code">role:list</span> 权限加载角色列表。
      </InfoBanner>
    </Modal>
  )
}

interface DeleteUserModalProps {
  open: boolean
  target: BackendUser | null
  onClose: () => void
  onDeleted: () => void
}

function DeleteUserModal({ open, target, onClose, onDeleted }: DeleteUserModalProps) {
  const toast = useToast()
  const [deleting, setDeleting] = useState(false)

  const handleDelete = async () => {
    if (!target) return
    setDeleting(true)
    try {
      await apiSystemService.deleteUser(target.id)
      toast('用户已删除')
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
      title="删除用户？"
      sub={target ? `即将删除用户「${target.username}」` : undefined}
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
        不能删除当前登录用户本人，也不能删除最后一个启用中的超级管理员；若被后端拒绝，将展示可读的业务错误提示。
      </InfoBanner>
    </Modal>
  )
}

export default function SystemUsers() {
  const { user, hasPermission } = useAuth()
  const toast = useToast()

  const [users, setUsers] = useState<BackendUser[]>([])
  const [roleMap, setRoleMap] = useState<Record<number, BackendRole[]>>({})
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [keywordInput, setKeywordInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<StatusFilter>('all')

  const [createOpen, setCreateOpen] = useState(false)
  const [assignTarget, setAssignTarget] = useState<BackendUser | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<BackendUser | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiSystemService.getUsers({
        page,
        page_size: PAGE_SIZE,
        keyword: search || undefined,
      })
      setUsers(res.items)
      setTotal(res.total)
      const detailEntries = await Promise.all(
        res.items.map(async (item) => {
          try {
            const detail = await apiSystemService.getUser(item.id)
            return [item.id, detail.roles] as const
          } catch {
            return [item.id, [] as BackendRole[]] as const
          }
        }),
      )
      setRoleMap(Object.fromEntries(detailEntries))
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

  const visibleUsers = useMemo(
    () => users.filter((item) => {
      if (status === 'active') return item.is_active
      if (status === 'disabled') return !item.is_active
      return true
    }),
    [users, status],
  )

  const activeCount = users.filter((item) => item.is_active).length
  const disabledCount = users.length - activeCount

  const openAssign = (target: BackendUser) => setAssignTarget(target)
  const openDelete = (target: BackendUser) => {
    if (user && user.id === target.id) {
      toast('不能删除当前登录用户本人', 'warn')
      return
    }
    setDeleteTarget(target)
  }

  return (
    <div>
      {USE_MOCK ? (
        <InfoBanner tone="warn">
          当前为 mock 模式，用户/角色/权限页面需要真实后端，请设置 VITE_USE_MOCK=false。
        </InfoBanner>
      ) : null}
      <PageHeader
        title="用户管理"
        sub="管理平台用户账户与角色分配；删除用户受“当前登录用户”与“最后一个启用超管”保护。"
        actions={
          hasPermission('user:create') ? (
            <button className="btn btn-primary" type="button" onClick={() => setCreateOpen(true)}>
              <Plus className="icon" aria-hidden="true" />
              <span>添加用户</span>
            </button>
          ) : undefined
        }
      />

      <Panel
        flush
        title="全部用户"
        sub={`共 ${total} 个用户，本页 ${users.length} 条（${activeCount} 个启用、${disabledCount} 个禁用）`}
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
                  placeholder="搜索用户名或邮箱"
                  aria-label="搜索用户"
                  value={keywordInput}
                  onChange={(event) => setKeywordInput(event.target.value)}
                />
              </label>
              <div className="segmented">
                <button
                  className={status === 'all' ? 'is-active' : ''}
                  type="button"
                  onClick={() => setStatus('all')}
                >
                  全部
                </button>
                <button
                  className={status === 'active' ? 'is-active' : ''}
                  type="button"
                  onClick={() => setStatus('active')}
                >
                  启用
                </button>
                <button
                  className={status === 'disabled' ? 'is-active' : ''}
                  type="button"
                  onClick={() => setStatus('disabled')}
                >
                  禁用
                </button>
              </div>
            </div>
            <div className="toolbar-right">
              <span className="hint">用户名与邮箱全局唯一</span>
            </div>
          </div>
        </div>

        <div className="table-wrap">
          {loading ? (
            <div className="empty-state"><strong>加载中…</strong></div>
          ) : visibleUsers.length === 0 ? (
            <EmptyState
              title="暂无用户"
              description={search ? '没有匹配的用户，换个关键词试试。' : '当前还没有用户，先创建一个吧。'}
              action={
                hasPermission('user:create') ? (
                  <button className="btn btn-primary btn-sm" type="button" onClick={() => setCreateOpen(true)}>
                    <Plus className="icon" aria-hidden="true" />
                    <span>添加用户</span>
                  </button>
                ) : undefined
              }
            />
          ) : (
            <table className="data-table">
              <thead>
                <tr>
                  <th>用户</th>
                  <th>邮箱</th>
                  <th>角色</th>
                  <th>状态</th>
                  <th className="actions-cell">操作</th>
                </tr>
              </thead>
              <tbody>
                {visibleUsers.map((row) => {
                  const isSelf = user?.id === row.id
                  return (
                    <tr key={row.id}>
                      <td>
                        <div className="cell-title">
                          <span className="cell-avatar">{row.username.charAt(0).toUpperCase()}</span>
                          <div>
                            <span className="cell-main">{row.username}</span>
                            <div className="cell-sub">ID #{row.id}</div>
                          </div>
                        </div>
                      </td>
                      <td>{row.email}</td>
                      <td>
                        {(roleMap[row.id] ?? []).length === 0 ? (
                          <span className="hint">未分配角色</span>
                        ) : (
                          <span className="inline flex-wrap gap-4">
                            {(roleMap[row.id] ?? []).map((role) => (
                              <span
                                key={role.id}
                                className={`chip ${role.code === 'admin' ? 'chip--azure' : 'chip--teal'}`}
                              >
                                {role.name} {role.code}
                              </span>
                            ))}
                          </span>
                        )}
                      </td>
                      <td>
                        <span className={`badge ${row.is_active ? 'badge--teal' : 'badge--slate'}`}>
                          {row.is_active ? '启用' : '禁用'}
                        </span>
                      </td>
                      <td className="actions-cell">
                        <div className="row-actions">
                          {hasPermission('user:assign') ? (
                            <button
                              className="icon-btn"
                              type="button"
                              title="分配角色"
                              aria-label={`为 ${row.username} 分配角色`}
                              onClick={() => openAssign(row)}
                            >
                              <ShieldCheck className="icon" aria-hidden="true" />
                            </button>
                          ) : null}
                          {hasPermission('user:delete') ? (
                            <button
                              className="icon-btn danger"
                              type="button"
                              disabled={isSelf}
                              title={isSelf ? '当前登录用户不可删除' : '删除用户'}
                              aria-label={`删除用户 ${row.username}${isSelf ? '（当前登录用户不可删除）' : ''}`}
                              onClick={() => openDelete(row)}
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

      <CreateUserModal open={createOpen} onClose={() => setCreateOpen(false)} onCreated={() => void load()} />
      <AssignRolesModal
        open={assignTarget !== null}
        target={assignTarget}
        onClose={() => setAssignTarget(null)}
        onSaved={() => void load()}
      />
      <DeleteUserModal
        open={deleteTarget !== null}
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={() => void load()}
      />
    </div>
  )
}
