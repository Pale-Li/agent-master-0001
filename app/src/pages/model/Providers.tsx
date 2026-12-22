import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Eye, EyeOff, Pencil, Plus, RefreshCw, Search, Trash2, Zap } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Pagination } from '@/components/dawn/Pagination'
import { EmptyState } from '@/components/dawn/EmptyState'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { Modal } from '@/components/dawn/Modal'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { modelService } from '@/services/model'
import type { ProviderRead } from '@/services/model'

const PAGE_SIZE = 8

const PROVIDER_TYPES = ['openai', 'anthropic', 'aliyun', 'azure', 'local', 'custom']

const STATUS_META: Record<string, { label: string; badge: string }> = {
  connected: { label: '已连接', badge: 'badge--teal' },
  disconnected: { label: '未连接', badge: 'badge--slate' },
  error: { label: '异常', badge: 'badge--amber' },
}

interface ProviderForm {
  name: string
  type: string
  endpoint: string
  api_key: string
  description: string
}

const EMPTY_FORM: ProviderForm = {
  name: '',
  type: 'openai',
  endpoint: '',
  api_key: '',
  description: '',
}

export default function ModelProviders() {
  const toast = useToast()
  const { hasPermission } = useAuth()

  const [providers, setProviders] = useState<ProviderRead[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [formOpen, setFormOpen] = useState(false)
  const [editingProvider, setEditingProvider] = useState<ProviderRead | null>(null)
  const [form, setForm] = useState<ProviderForm>(EMPTY_FORM)
  const [apiKeyVisible, setApiKeyVisible] = useState(false)
  const [saving, setSaving] = useState(false)
  const [testingId, setTestingId] = useState<number | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ProviderRead | null>(null)
  const [deleting, setDeleting] = useState(false)

  const canCreate = hasPermission('provider:create')
  const canUpdate = hasPermission('provider:update')
  const canDelete = hasPermission('provider:delete')
  const canTest = hasPermission('provider:test')

  const loadProviders = useCallback(async () => {
    try {
      setLoading(true)
      const res = await modelService.getProviders({
        page,
        page_size: PAGE_SIZE,
        keyword: search.trim() || undefined,
      })
      setProviders(res.items)
      setTotal(res.total)
    } catch (error) {
      console.error('加载供应商失败:', error)
      toast('加载供应商失败，请稍后重试', 'warn')
    } finally {
      setLoading(false)
    }
  }, [page, search, toast])

  useEffect(() => {
    void loadProviders()
  }, [loadProviders])

  const openCreate = () => {
    setEditingProvider(null)
    setForm(EMPTY_FORM)
    setApiKeyVisible(false)
    setFormOpen(true)
  }

  const openEdit = (provider: ProviderRead) => {
    setEditingProvider(provider)
    setForm({
      name: provider.name,
      type: provider.type,
      endpoint: provider.endpoint,
      api_key: '',
      description: provider.description ?? '',
    })
    setApiKeyVisible(false)
    setFormOpen(true)
  }

  const handleSubmit = async () => {
    if (!form.name.trim() || !form.endpoint.trim()) {
      toast('请填写供应商名称与 API 端点', 'warn')
      return
    }
    try {
      setSaving(true)
      if (editingProvider) {
        const payload: Partial<ProviderForm> = {
          name: form.name.trim(),
          type: form.type,
          endpoint: form.endpoint.trim(),
          description: form.description,
        }
        if (form.api_key.trim()) payload.api_key = form.api_key.trim()
        await modelService.updateProvider(editingProvider.id, payload)
        toast('供应商信息已更新')
      } else {
        await modelService.createProvider({
          name: form.name.trim(),
          type: form.type,
          endpoint: form.endpoint.trim(),
          api_key: form.api_key.trim() || undefined,
          description: form.description.trim() || undefined,
        })
        toast('供应商已创建')
      }
      setFormOpen(false)
      setEditingProvider(null)
      setForm(EMPTY_FORM)
      await loadProviders()
    } catch (error) {
      console.error('保存供应商失败:', error)
      toast('保存供应商失败，请稍后重试', 'warn')
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    try {
      setDeleting(true)
      await modelService.deleteProvider(deleteTarget.id)
      toast('供应商已删除')
      setDeleteTarget(null)
      await loadProviders()
    } catch (error) {
      console.error('删除供应商失败:', error)
      toast('删除供应商失败，请稍后重试', 'warn')
    } finally {
      setDeleting(false)
    }
  }

  const handleTest = async (provider: ProviderRead) => {
    try {
      setTestingId(provider.id)
      await modelService.testProviderConnection(provider.id)
      toast(`${provider.name} 连接测试成功`)
    } catch (error) {
      console.error('连接测试失败:', error)
      toast(`${provider.name} 连接测试失败`, 'warn')
    } finally {
      setTestingId(null)
    }
  }

  const filteredProviders = providers.filter(
    (provider) => statusFilter === 'all' || provider.status === statusFilter,
  )
  const connectedCount = providers.filter((provider) => provider.status === 'connected').length

  const formFooter = (
    <>
      <button className="btn btn-ghost" type="button" onClick={() => setFormOpen(false)}>
        取消
      </button>
      <button className="btn btn-primary" type="button" disabled={saving} onClick={() => void handleSubmit()}>
        <Zap className="icon" aria-hidden="true" />
        <span>{saving ? '保存中...' : editingProvider ? '保存修改' : '保存'}</span>
      </button>
    </>
  )

  return (
    <>
      <PageHeader
        back={{ label: '模型管理', href: '/models' }}
        title="供应商管理"
        sub="管理大模型供应商接入信息、连接状态与 API 密钥配置。"
        actions={
          canCreate ? (
            <button className="btn btn-primary" type="button" onClick={openCreate}>
              <Plus className="icon" aria-hidden="true" />
              <span>新建供应商</span>
            </button>
          ) : undefined
        }
      />

      <div className="between mb-14">
        <div className="segmented">
          <Link to="/models">模型列表</Link>
          <Link className="is-active" to="/models/providers">
            供应商管理
          </Link>
        </div>
        <span className="hint">API 密钥不会在页面或接口响应中明文展示</span>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h3 className="panel-title">接入供应商</h3>
            <p className="panel-sub">
              共 {total} 个供应商，本页 {connectedCount} 个连接正常
            </p>
          </div>
          <div className="panel-tools">
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              onClick={() => {
                void loadProviders()
                toast('连接状态已刷新')
              }}
            >
              <RefreshCw className="icon" aria-hidden="true" />
              <span>刷新状态</span>
            </button>
          </div>
        </div>
        <div className="panel-body pb-14">
          <div className="toolbar">
            <div className="toolbar-left">
              <label className="search-field">
                <Search className="icon" aria-hidden="true" />
                <input
                  type="search"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value)
                    setPage(1)
                  }}
                  placeholder="搜索供应商名称或类型"
                  aria-label="搜索供应商"
                />
              </label>
              <div className="segmented">
                {[
                  ['all', '全部'],
                  ['connected', '已连接'],
                  ['disconnected', '未连接'],
                  ['error', '异常'],
                ].map(([value, label]) => (
                  <button
                    key={value}
                    className={statusFilter === value ? 'is-active' : ''}
                    type="button"
                    onClick={() => setStatusFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="panel-body muted">加载中...</div>
        ) : filteredProviders.length === 0 ? (
          <EmptyState
            title="暂无供应商"
            description={
              search || statusFilter !== 'all'
                ? '没有符合筛选条件的供应商，试试调整条件。'
                : '接入一个模型供应商后即可添加模型。'
            }
            action={
              canCreate ? (
                <button className="btn btn-primary" type="button" onClick={openCreate}>
                  <Plus className="icon" aria-hidden="true" />
                  <span>新建供应商</span>
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>供应商</th>
                  <th>类型</th>
                  <th>API 端点</th>
                  <th>模型数量</th>
                  <th>状态</th>
                  <th className="actions-cell">操作</th>
                </tr>
              </thead>
              <tbody>
                {filteredProviders.map((provider) => {
                  const status = STATUS_META[provider.status] ?? {
                    label: provider.status,
                    badge: 'badge--slate',
                  }
                  return (
                    <tr key={provider.id}>
                      <td>
                        <div className="cell-title">
                          <span className="cell-avatar">{provider.name.charAt(0).toUpperCase()}</span>
                          <div>
                            <span className="cell-main">{provider.name}</span>
                            <div className="cell-sub">{provider.description ?? '—'}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="code">{provider.type}</span>
                      </td>
                      <td>
                        <span className="hint">{provider.endpoint}</span>
                      </td>
                      <td>{provider.model_count} 个模型</td>
                      <td>
                        <span className={`badge ${status.badge}`}>{status.label}</span>
                      </td>
                      <td className="actions-cell">
                        <div className="row-actions">
                          {canTest ? (
                            <button
                              className={`icon-btn${testingId === provider.id ? ' is-loading' : ''}`}
                              type="button"
                              title="测试连接"
                              aria-label={`测试 ${provider.name} 连接`}
                              disabled={testingId === provider.id}
                              onClick={() => void handleTest(provider)}
                            >
                              <Zap className="icon" aria-hidden="true" />
                            </button>
                          ) : null}
                          {canUpdate ? (
                            <button
                              className="icon-btn"
                              type="button"
                              title="编辑"
                              aria-label={`编辑 ${provider.name}`}
                              onClick={() => openEdit(provider)}
                            >
                              <Pencil className="icon" aria-hidden="true" />
                            </button>
                          ) : null}
                          {canDelete ? (
                            <button
                              className="icon-btn danger"
                              type="button"
                              title="删除"
                              aria-label={`删除 ${provider.name}`}
                              onClick={() => setDeleteTarget(provider)}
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
          </div>
        )}

        <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />
      </section>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingProvider ? '编辑供应商' : '新建供应商'}
        sub={editingProvider ? 'API 密钥不回显明文，留空表示保持原值' : '填写供应商接入信息，保存后可测试连接'}
        footer={formFooter}
      >
        <div className="field">
          <label className="label" htmlFor="provider-name">
            供应商名称<span className="req">*</span>
          </label>
          <input
            className="input"
            id="provider-name"
            type="text"
            value={form.name}
            onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
            placeholder="如 OpenAI"
          />
        </div>
        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="provider-type">
              供应商类型<span className="req">*</span>
            </label>
            <select
              className="select"
              id="provider-type"
              value={form.type}
              onChange={(event) => setForm((current) => ({ ...current, type: event.target.value }))}
            >
              {PROVIDER_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="label" htmlFor="provider-key">
              API 密钥
            </label>
            <div className="input-group">
              <input
                className="input has-suffix"
                id="provider-key"
                type={apiKeyVisible ? 'text' : 'password'}
                value={form.api_key}
                onChange={(event) => setForm((current) => ({ ...current, api_key: event.target.value }))}
                placeholder={editingProvider ? '留空表示不修改' : '可留空，稍后配置'}
              />
              <span className="input-suffix">
                <button
                  className="icon-btn"
                  type="button"
                  aria-label={apiKeyVisible ? '隐藏密钥' : '显示密钥'}
                  onClick={() => setApiKeyVisible((visible) => !visible)}
                >
                  {apiKeyVisible ? (
                    <EyeOff className="icon" aria-hidden="true" />
                  ) : (
                    <Eye className="icon" aria-hidden="true" />
                  )}
                </button>
              </span>
            </div>
          </div>
        </div>
        <div className="field">
          <label className="label" htmlFor="provider-endpoint">
            API 端点<span className="req">*</span>
          </label>
          <input
            className="input"
            id="provider-endpoint"
            type="text"
            value={form.endpoint}
            onChange={(event) => setForm((current) => ({ ...current, endpoint: event.target.value }))}
            placeholder="https://api.example.com/v1"
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="provider-desc">
            描述
          </label>
          <input
            className="input"
            id="provider-desc"
            type="text"
            value={form.description}
            onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
            placeholder="可选"
          />
        </div>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="删除供应商？"
        sub={`即将删除「${deleteTarget?.name ?? ''}」`}
        footer={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => setDeleteTarget(null)}>
              取消
            </button>
            <button className="btn btn-warn" type="button" disabled={deleting} onClick={() => void handleDelete()}>
              <Trash2 className="icon" aria-hidden="true" />
              <span>{deleting ? '删除中...' : '确认删除'}</span>
            </button>
          </>
        }
      >
        <InfoBanner tone="warn">删除供应商会同时删除其关联的模型，且不可恢复。</InfoBanner>
      </Modal>
    </>
  )
}
