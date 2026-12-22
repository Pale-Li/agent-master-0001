import { useEffect, useMemo, useState } from 'react'
import { Copy, KeyRound, Plus, Search, Trash2 } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Pagination } from '@/components/dawn/Pagination'
import { EmptyState } from '@/components/dawn/EmptyState'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { Modal } from '@/components/dawn/Modal'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { mockSystemService } from '@/services/mock/system'

const PAGE_SIZE = 6

type ApiKeyStatus = 'active' | 'disabled' | 'expired'

interface ApiKeyRow {
  id: string
  name: string
  key: string
  status: ApiKeyStatus | string
  permissions: string | string[]
  rateLimit: number
  usageCount?: number
  callCount?: number
  lastUsedAt?: string
  expiresAt?: string
  createdAt?: string
  createdBy?: string
}

interface ApiKeyService {
  getApiKeys(params?: {
    page?: number
    pageSize?: number
    status?: string
  }): Promise<unknown>
  createApiKey(data: Partial<ApiKeyRow>): Promise<ApiKeyRow>
  deleteApiKey(id: string): Promise<void>
}

const systemApi = mockSystemService as unknown as ApiKeyService

const PERMISSION_LABELS: Record<string, string> = {
  '*': '全部权限',
  all: '全部权限',
  readonly: '只读调用',
  agent_only: 'Agent 调用',
  'agent:use': '调用 Agent',
  'agent:read': '读取 Agent',
  'conversation:read': '读取会话',
}

function pickItems(result: unknown): ApiKeyRow[] {
  const payload = result as {
    data?: ApiKeyRow[] | { items?: ApiKeyRow[] }
    items?: ApiKeyRow[]
  }
  if (Array.isArray(payload.data)) return payload.data
  if (payload.data?.items) return payload.data.items
  return payload.items ?? []
}

function permissionLabel(permissions: string | string[] | undefined): string {
  if (!permissions) return '未设置'
  const list = Array.isArray(permissions) ? permissions : [permissions]
  return list.map((item) => PERMISSION_LABELS[item] ?? item).join('、') || '未设置'
}

function statusMeta(status: string): { label: string; tone: string } {
  switch (status) {
    case 'active':
      return { label: '启用', tone: 'teal' }
    case 'expired':
      return { label: '已过期', tone: 'amber' }
    case 'disabled':
      return { label: '已禁用', tone: 'slate' }
    default:
      return { label: status || '未知', tone: 'slate' }
  }
}

function usageOf(item: ApiKeyRow): number {
  return item.usageCount ?? item.callCount ?? 0
}

function maskKey(key: string): string {
  if (!key) return '—'
  if (key.includes('*')) return key
  if (key.length <= 10) return key
  return `${key.slice(0, 6)}••••••${key.slice(-4)}`
}

function formatDateTime(value?: string): string {
  if (!value) return '从未使用'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false })
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const textarea = document.createElement('textarea')
      textarea.value = text
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(textarea)
      return ok
    } catch {
      return false
    }
  }
}

export default function SystemApiKeys() {
  const toast = useToast()
  const { user } = useAuth()
  const [keys, setKeys] = useState<ApiKeyRow[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [page, setPage] = useState(1)
  const [createOpen, setCreateOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [createdKey, setCreatedKey] = useState<ApiKeyRow | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ApiKeyRow | null>(null)
  const [form, setForm] = useState({
    name: '',
    scope: 'readonly',
    rateLimit: '100',
    expiresAt: '',
  })

  const currentUserName = user?.username ?? '未登录'
  const currentRole = user?.roles?.[0]?.name ?? (user?.is_superuser ? '超级管理员' : '成员')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void (async () => {
      try {
        const response = await systemApi.getApiKeys({ page: 1, pageSize: 200 })
        if (cancelled) return
        setKeys(pickItems(response))
      } catch {
        if (!cancelled) toast('加载 API 密钥失败，请稍后重试', 'warn')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [toast])

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase()
    return keys.filter((item) => {
      if (status !== 'all' && item.status !== status) return false
      if (!keyword) return true
      return (
        item.name.toLowerCase().includes(keyword) ||
        item.key.toLowerCase().includes(keyword) ||
        (item.createdBy ?? '').toLowerCase().includes(keyword)
      )
    })
  }, [keys, search, status])

  const stats = useMemo(
    () => ({
      total: keys.length,
      active: keys.filter((item) => item.status === 'active').length,
      usage: keys.reduce((sum, item) => sum + usageOf(item), 0),
      expired: keys.filter((item) => item.status === 'expired').length,
    }),
    [keys],
  )

  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  const openCreate = () => {
    setForm({ name: '', scope: 'readonly', rateLimit: '100', expiresAt: '' })
    setCreateOpen(true)
  }

  const handleCreate = async () => {
    if (!form.name.trim()) {
      toast('请填写密钥名称', 'warn')
      return
    }
    setSaving(true)
    try {
      const created = await systemApi.createApiKey({
        name: form.name.trim(),
        permissions: [form.scope],
        rateLimit: Number(form.rateLimit) || 100,
      })
      const row: ApiKeyRow = {
        ...created,
        permissions: created.permissions ?? [form.scope],
        usageCount: created.usageCount ?? 0,
        expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : created.expiresAt,
      }
      setKeys((current) => [row, ...current])
      setPage(1)
      setCreateOpen(false)
      setCreatedKey(row)
      toast('API 密钥已创建（演示数据，完整密钥仅展示一次）')
    } catch {
      toast('创建 API 密钥失败，请稍后重试', 'warn')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    try {
      await systemApi.deleteApiKey(deleteTarget.id)
      setKeys((current) => current.filter((item) => item.id !== deleteTarget.id))
      toast('API 密钥已删除（演示数据）')
    } catch {
      toast('删除 API 密钥失败，请稍后重试', 'warn')
    } finally {
      setDeleteTarget(null)
    }
  }

  const handleCopy = async (text: string) => {
    const ok = await copyText(text)
    if (ok) toast('已复制到剪贴板')
    else toast('复制失败，请手动选择密钥文本复制', 'warn')
  }

  return (
    <>
      <PageHeader
        title="API 密钥"
        sub="管理外部系统访问 Agent API 的密钥与权限范围，密钥仅在创建时完整展示一次。"
        actions={
          <button className="btn btn-primary" type="button" onClick={openCreate}>
            <Plus className="icon" aria-hidden="true" />
            <span>创建 API 密钥</span>
          </button>
        }
      />

      <div className="mb-14">
        <InfoBanner>
          当前为演示数据，后端接口待接入。请妥善保管 API 密钥，完整密钥只在创建成功时展示一次。
          当前操作人：{currentUserName}（{currentRole}）。
        </InfoBanner>
      </div>

      <div className="mini-metrics">
        <div className="mini-metric">
          <span>密钥总数</span>
          <strong>{stats.total}</strong>
        </div>
        <div className="mini-metric">
          <span>启用中</span>
          <strong>{stats.active}</strong>
        </div>
        <div className="mini-metric">
          <span>总调用量</span>
          <strong>{stats.usage.toLocaleString('zh-CN')}</strong>
        </div>
        <div className="mini-metric">
          <span>已过期</span>
          <strong>{stats.expired}</strong>
        </div>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h3 className="panel-title">全部密钥</h3>
            <p className="panel-sub">
              共 {filtered.length} 个密钥，{stats.active} 个启用、{stats.expired} 个已过期
            </p>
          </div>
          <div className="panel-tools">
            <label className="search-field">
              <span className="sr-only">搜索密钥</span>
              <Search className="icon" aria-hidden="true" />
              <input
                type="search"
                placeholder="搜索密钥名称"
                aria-label="搜索密钥"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value)
                  setPage(1)
                }}
              />
            </label>
            <select
              className="select"
              aria-label="筛选密钥状态"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value)
                setPage(1)
              }}
              style={{ width: 130 }}
            >
              <option value="all">全部状态</option>
              <option value="active">启用</option>
              <option value="expired">已过期</option>
              <option value="disabled">已禁用</option>
            </select>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>名称</th>
                <th>密钥前缀</th>
                <th>权限范围</th>
                <th>速率 / 调用</th>
                <th>最近使用</th>
                <th>状态</th>
                <th className="actions-cell">操作</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7}>
                    <div className="empty-state">正在加载 API 密钥…</div>
                  </td>
                </tr>
              ) : paged.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      title="暂无 API 密钥"
                      description="调整筛选条件，或创建第一个 API 密钥。"
                    />
                  </td>
                </tr>
              ) : (
                paged.map((item) => {
                  const meta = statusMeta(item.status)
                  return (
                    <tr key={item.id}>
                      <td>
                        <div className="cell-title">
                          <span className="cell-avatar">
                            <KeyRound className="icon" aria-hidden="true" />
                          </span>
                          <div>
                            <span className="cell-main">{item.name}</span>
                            <div className="cell-sub">
                              创建人 {item.createdBy ?? '系统'} · 用于外部系统调用 Agent API
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="code">{maskKey(item.key)}</span>
                      </td>
                      <td>
                        <span className="chip chip--slate">
                          {permissionLabel(item.permissions)}
                        </span>
                      </td>
                      <td>
                        <span className="hint">
                          {item.rateLimit} 次/分 · 调用 {usageOf(item).toLocaleString('zh-CN')}
                        </span>
                      </td>
                      <td>
                        <span className="hint">{formatDateTime(item.lastUsedAt)}</span>
                      </td>
                      <td>
                        <span className={`badge badge--${meta.tone}`}>{meta.label}</span>
                      </td>
                      <td className="actions-cell">
                        <div className="row-actions">
                          <button
                            className="icon-btn"
                            type="button"
                            title="复制密钥"
                            aria-label={`复制密钥 ${item.name}`}
                            onClick={() => void handleCopy(item.key)}
                          >
                            <Copy className="icon" aria-hidden="true" />
                          </button>
                          <button
                            className="icon-btn danger"
                            type="button"
                            title="删除密钥"
                            aria-label={`删除密钥 ${item.name}`}
                            onClick={() => setDeleteTarget(item)}
                          >
                            <Trash2 className="icon" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          total={filtered.length}
          onChange={setPage}
        />
      </section>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="创建 API 密钥"
        sub="创建后请立即复制并妥善保管完整密钥"
        footer={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => setCreateOpen(false)}>
              取消
            </button>
            <button
              className={`btn btn-primary${saving ? ' is-loading' : ''}`}
              type="button"
              disabled={saving}
              onClick={() => void handleCreate()}
            >
              <Plus className="icon" aria-hidden="true" />
              <span>{saving ? '创建中…' : '创建密钥'}</span>
            </button>
          </>
        }
      >
        <div className="form-grid">
          <div className="field">
            <label className="label" htmlFor="api-key-name">
              密钥名称<span className="req">*</span>
            </label>
            <input
              className="input"
              id="api-key-name"
              type="text"
              placeholder="如 官网客服生产密钥"
              value={form.name}
              onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
            />
          </div>
          <div className="field-row">
            <div className="field">
              <label className="label" htmlFor="api-key-scope">
                权限范围
              </label>
              <select
                className="select"
                id="api-key-scope"
                value={form.scope}
                onChange={(event) =>
                  setForm((current) => ({ ...current, scope: event.target.value }))
                }
              >
                <option value="readonly">只读调用</option>
                <option value="agent_only">Agent 调用</option>
                <option value="all">全部权限</option>
              </select>
            </div>
            <div className="field">
              <label className="label" htmlFor="api-key-rate">
                速率限制（次/分钟）
              </label>
              <input
                className="input"
                id="api-key-rate"
                type="number"
                min={1}
                value={form.rateLimit}
                onChange={(event) =>
                  setForm((current) => ({ ...current, rateLimit: event.target.value }))
                }
              />
            </div>
          </div>
          <div className="field">
            <label className="label" htmlFor="api-key-expiry">
              过期时间（可选）
            </label>
            <input
              className="input"
              id="api-key-expiry"
              type="date"
              value={form.expiresAt}
              onChange={(event) =>
                setForm((current) => ({ ...current, expiresAt: event.target.value }))
              }
            />
          </div>
          <InfoBanner tone="warn">
            创建后完整密钥只显示一次，关闭弹窗后无法再次查看。演示数据不会写入后端。
          </InfoBanner>
        </div>
      </Modal>

      <Modal
        open={Boolean(createdKey)}
        onClose={() => setCreatedKey(null)}
        title="密钥创建成功"
        sub="完整密钥仅展示一次，请立即复制并保存到安全位置"
        footer={
          <>
            <button
              className="btn btn-ghost"
              type="button"
              onClick={() => void handleCopy(createdKey?.key ?? '')}
            >
              <Copy className="icon" aria-hidden="true" />
              <span>复制密钥</span>
            </button>
            <button className="btn btn-primary" type="button" onClick={() => setCreatedKey(null)}>
              我已保存
            </button>
          </>
        }
      >
        <InfoBanner tone="warn">
          关闭弹窗后将无法再次查看完整密钥。请勿在客户端代码或公开仓库中暴露密钥。
        </InfoBanner>
        <div className="field mt-14">
          <label className="label">完整密钥</label>
          <pre className="code-block">{createdKey?.key ?? ''}</pre>
        </div>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="删除 API 密钥？"
        sub="删除后使用该密钥的外部调用会立即失败。"
        footer={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => setDeleteTarget(null)}>
              取消
            </button>
            <button className="btn btn-warn" type="button" onClick={() => void handleDelete()}>
              <Trash2 className="icon" aria-hidden="true" />
              <span>确认删除</span>
            </button>
          </>
        }
      >
        <InfoBanner tone="warn">
          请确认相关业务已切换到其他密钥。当前为演示数据，删除仅影响本次页面状态。
        </InfoBanner>
        <p className="mt-14">
          即将删除：<strong>{deleteTarget?.name}</strong>
        </p>
      </Modal>
    </>
  )
}
