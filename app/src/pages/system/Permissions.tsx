import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  BookOpen,
  Bot,
  Boxes,
  Check,
  Cpu,
  FileText,
  KeyRound,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Trash2,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { EmptyState } from '@/components/dawn/EmptyState'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { Modal } from '@/components/dawn/Modal'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { USE_MOCK } from '@/services/config'
import { apiSystemService } from '@/services/api/system'
import type { BackendPermission } from '@/services/api/system'
import { ALL_PERMISSION_CODES, PERMISSION_GROUPS } from '@/config/permissions'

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

function resourceOf(code: string): string {
  return code.split(':')[0] || code
}

function errText(err: unknown): string {
  return err instanceof Error && err.message ? err.message : '操作失败，请稍后重试'
}

interface PermissionFormModalProps {
  open: boolean
  permission: BackendPermission | null
  onClose: () => void
  onSaved: () => void
}

function PermissionFormModal({ open, permission, onClose, onSaved }: PermissionFormModalProps) {
  const toast = useToast()
  const [form, setForm] = useState({ code: '', name: '', description: '' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (open) {
      setForm({
        code: permission?.code ?? '',
        name: permission?.name ?? '',
        description: permission?.description ?? '',
      })
      setError('')
    }
  }, [open, permission])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!permission && !/^[a-z]+:[a-z]+$/i.test(form.code.trim())) {
      setError('权限编码须为 资源:操作，例如 agent:create')
      return
    }
    if (!form.name.trim()) {
      setError('请填写权限名称')
      return
    }
    setSaving(true)
    setError('')
    try {
      if (permission) {
        await apiSystemService.updatePermission(permission.id, {
          name: form.name.trim(),
          description: form.description.trim() || undefined,
        })
        toast('权限已更新')
      } else {
        await apiSystemService.createPermission({
          code: form.code.trim(),
          name: form.name.trim(),
          description: form.description.trim() || undefined,
        })
        toast('权限已创建')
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
      title={permission ? '编辑权限' : '创建权限'}
      sub={permission ? '权限编码创建后不可修改，仅可修改名称与描述' : '编码须为 资源:操作，操作需为统一动词之一，禁止通配符'}
      footer={
        <>
          <button className="btn btn-ghost" type="button" onClick={onClose} disabled={saving}>
            取消
          </button>
          <button className="btn btn-primary" type="submit" form="permission-form" disabled={saving}>
            <Check className="icon" aria-hidden="true" />
            <span>{saving ? '保存中...' : permission ? '保存修改' : '创建权限'}</span>
          </button>
        </>
      }
    >
      <form id="permission-form" className="form-grid" onSubmit={handleSubmit}>
        <div className="field">
          <label className="label" htmlFor="permission-code">
            权限编码{permission ? null : <span className="req">*</span>}
          </label>
          <input
            className="input"
            id="permission-code"
            type="text"
            placeholder="如 agent:create"
            value={form.code}
            onChange={(event) => setForm((current) => ({ ...current, code: event.target.value }))}
            disabled={saving || Boolean(permission)}
          />
          <p className="hint">统一动词：list / create / update / delete / assign / publish / operate / upload / test</p>
        </div>
        <div className="field">
          <label className="label" htmlFor="permission-name">
            权限名称<span className="req">*</span>
          </label>
          <input
            className="input"
            id="permission-name"
            type="text"
            placeholder="如 创建 Agent"
            value={form.name}
            onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
            disabled={saving}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="permission-desc">
            描述
          </label>
          <input
            className="input"
            id="permission-desc"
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

interface DeletePermissionModalProps {
  open: boolean
  target: BackendPermission | null
  onClose: () => void
  onDeleted: () => void
}

function DeletePermissionModal({ open, target, onClose, onDeleted }: DeletePermissionModalProps) {
  const toast = useToast()
  const [deleting, setDeleting] = useState(false)

  const handleDelete = async () => {
    if (!target) return
    setDeleting(true)
    try {
      await apiSystemService.deletePermission(target.id)
      toast('权限已删除')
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
      title="删除权限？"
      sub={target ? `即将删除权限「${target.code}」` : undefined}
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
        删除权限后，所有角色与该权限的关联会自动解除；若被后端拒绝，将展示可读的业务错误提示。
      </InfoBanner>
    </Modal>
  )
}

export default function SystemPermissions() {
  const { hasPermission } = useAuth()
  const toast = useToast()

  const [permissions, setPermissions] = useState<BackendPermission[]>([])
  const [loading, setLoading] = useState(true)
  const [keyword, setKeyword] = useState('')

  const [formOpen, setFormOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<BackendPermission | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<BackendPermission | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const list = await apiSystemService.getPermissions()
      setPermissions(list)
    } catch (err) {
      toast(errText(err), 'warn')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    const query = keyword.trim().toLowerCase()
    if (!query) return permissions
    return permissions.filter((permission) =>
      permission.code.toLowerCase().includes(query)
      || permission.name.toLowerCase().includes(query)
      || (permission.description ?? '').toLowerCase().includes(query),
    )
  }, [permissions, keyword])

  const groups = useMemo(() => {
    const knownResources = new Set(PERMISSION_GROUPS.map((group) => group.resource))
    const extraResources = Array.from(new Set(filtered.map((permission) => resourceOf(permission.code))))
      .filter((resource) => !knownResources.has(resource))
    const definitions = [
      ...PERMISSION_GROUPS.map((group) => ({ resource: group.resource, label: group.label })),
      ...extraResources.map((resource) => ({ resource, label: resource })),
    ]
    return definitions
      .map((definition) => ({
        ...definition,
        items: filtered.filter((permission) => resourceOf(permission.code) === definition.resource),
      }))
      .filter((group) => group.items.length > 0)
  }, [filtered])

  const canCreate = hasPermission('permission:create')
  const canUpdate = hasPermission('permission:update')
  const canDelete = hasPermission('permission:delete')

  const openCreate = () => {
    setEditTarget(null)
    setFormOpen(true)
  }

  const openEdit = (permission: BackendPermission) => {
    setEditTarget(permission)
    setFormOpen(true)
  }

  const subText = keyword.trim()
    ? `匹配 ${filtered.length} 项权限，分布于 ${groups.length} 个资源域`
    : `按资源域分组展示，共 ${groups.length} 个资源域、${permissions.length} 项权限`

  return (
    <div>
      {USE_MOCK ? (
        <InfoBanner tone="warn">
          当前为 mock 模式，用户/角色/权限页面需要真实后端，请设置 VITE_USE_MOCK=false。
        </InfoBanner>
      ) : null}
      <PageHeader
        title="权限管理"
        sub="管理系统权限项，编码格式为 资源:操作，创建后不可修改。种子基线共 44 项权限。"
        actions={
          canCreate ? (
            <button className="btn btn-primary" type="button" onClick={openCreate}>
              <Plus className="icon" aria-hidden="true" />
              <span>创建权限</span>
            </button>
          ) : undefined
        }
      />

      <Panel
        title="权限矩阵"
        sub={subText}
        tools={
          <button className="btn btn-ghost btn-sm" type="button" onClick={() => void load()} disabled={loading}>
            <RefreshCw className="icon" aria-hidden="true" />
            <span>刷新</span>
          </button>
        }
      >
        <div className="toolbar mb-14">
          <div className="toolbar-left">
            <label className="search-field">
              <Search className="icon" aria-hidden="true" />
              <input
                type="search"
                placeholder="搜索权限编码、名称或说明"
                aria-label="搜索权限"
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
              />
            </label>
          </div>
          <div className="toolbar-right">
            <span className="hint">超级管理员自动拥有权限表中的全部权限</span>
          </div>
        </div>

        {groups.length > 0 ? (
          <div className="module-strip">
            {groups.map((group) => (
              <span className="chip chip--azure" key={group.resource}>
                {group.label} {group.items.length} 项
              </span>
            ))}
          </div>
        ) : null}

        {loading ? (
          <div className="empty-state"><strong>加载中…</strong></div>
        ) : groups.length === 0 ? (
          <EmptyState
            title="暂无权限"
            description={keyword.trim() ? '没有匹配的权限，换个关键词试试。' : '当前还没有权限项。'}
            action={
              canCreate ? (
                <button className="btn btn-primary btn-sm" type="button" onClick={openCreate}>
                  <Plus className="icon" aria-hidden="true" />
                  <span>创建权限</span>
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="permission-matrix">
            {groups.map((group) => {
              const Icon = resourceIcon(group.resource)
              return (
                <section className="perm-group" key={group.resource}>
                  <div className="perm-group-head">
                    <span className="perm-group-title">
                      <Icon className="icon" aria-hidden="true" />
                      {group.label}
                    </span>
                    <span className="perm-group-count">{group.items.length} 项</span>
                  </div>
                  <div className="perm-rows">
                    {group.items.map((permission) => (
                      <div className="perm-row" key={permission.id}>
                        <span
                          className="perm-row-main"
                          style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 2 }}
                        >
                          <span className="inline">
                            <code>{permission.code}</code>
                            <span className="perm-name">{permission.name}</span>
                          </span>
                          <span className="hint">{permission.description || '—'}</span>
                        </span>
                        <span className="perm-row-actions">
                          {canUpdate ? (
                            <button
                              className="icon-btn"
                              type="button"
                              title="编辑权限"
                              aria-label={`编辑 ${permission.code}`}
                              onClick={() => openEdit(permission)}
                            >
                              <Pencil className="icon" aria-hidden="true" />
                            </button>
                          ) : null}
                          {canDelete && !ALL_PERMISSION_CODES.includes(permission.code) ? (
                            <button
                              className="icon-btn danger"
                              type="button"
                              title="删除权限"
                              aria-label={`删除 ${permission.code}`}
                              onClick={() => setDeleteTarget(permission)}
                            >
                              <Trash2 className="icon" aria-hidden="true" />
                            </button>
                          ) : null}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )
            })}
          </div>
        )}
      </Panel>

      <PermissionFormModal
        open={formOpen}
        permission={editTarget}
        onClose={() => setFormOpen(false)}
        onSaved={() => void load()}
      />
      <DeletePermissionModal
        open={deleteTarget !== null}
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={() => void load()}
      />
    </div>
  )
}
