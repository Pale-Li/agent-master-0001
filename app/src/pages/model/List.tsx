import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Pencil, Play, Plus, RefreshCw, Search, Star, Trash2 } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Pagination } from '@/components/dawn/Pagination'
import { EmptyState } from '@/components/dawn/EmptyState'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { Modal } from '@/components/dawn/Modal'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { modelService } from '@/services/model'
import type { ModelRead, ProviderRead } from '@/services/model'

const PAGE_SIZE = 8

const CAPABILITY_LABELS: Record<string, string> = {
  chat: '对话',
  completion: '补全',
  embedding: '向量',
  image: '图像',
  audio: '音频',
  vision: '视觉',
  function_calling: '工具调用',
  function_call: '工具调用',
  streaming: '流式',
  long_context: '长上下文',
}

const STATUS_META: Record<string, { label: string; badge: string }> = {
  available: { label: '可用', badge: 'badge--teal' },
  unavailable: { label: '不可用', badge: 'badge--slate' },
  rate_limited: { label: '限流中', badge: 'badge--amber' },
  error: { label: '异常', badge: 'badge--amber' },
}

function formatContext(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value % 1_000_000 === 0 ? 0 : 1)}M`
  if (value >= 1_000) return `${(value / 1_000).toFixed(value % 1_000 === 0 ? 0 : 1)}K`
  return String(value)
}

function capabilityLabel(value: string): string {
  return CAPABILITY_LABELS[value] ?? value
}

export default function ModelList() {
  const navigate = useNavigate()
  const toast = useToast()
  const { hasPermission } = useAuth()

  const [models, setModels] = useState<ModelRead[]>([])
  const [providers, setProviders] = useState<ProviderRead[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [providerId, setProviderId] = useState(0)
  const [statusFilter, setStatusFilter] = useState('all')
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [deleteTarget, setDeleteTarget] = useState<ModelRead | null>(null)
  const [deleting, setDeleting] = useState(false)

  const canCreate = hasPermission('model:create')
  const canUpdate = hasPermission('model:update')
  const canDelete = hasPermission('model:delete')
  const canViewProviders = hasPermission('provider:list')

  const loadModels = useCallback(async () => {
    try {
      setLoading(true)
      const res = await modelService.getModels({
        page,
        page_size: PAGE_SIZE,
        keyword: search.trim() || undefined,
        provider_id: providerId || undefined,
      })
      setModels(res.items)
      setTotal(res.total)
    } catch (error) {
      console.error('加载模型列表失败:', error)
      toast('加载模型列表失败，请稍后重试', 'warn')
    } finally {
      setLoading(false)
    }
  }, [page, search, providerId, toast])

  useEffect(() => {
    void loadModels()
  }, [loadModels])

  useEffect(() => {
    if (!canViewProviders) return
    modelService
      .getProviders({ page: 1, page_size: 100 })
      .then((res) => setProviders(res.items))
      .catch(() => setProviders([]))
  }, [canViewProviders])

  const handleDelete = async () => {
    if (!deleteTarget) return
    try {
      setDeleting(true)
      await modelService.deleteModel(deleteTarget.id)
      toast('模型已删除')
      setDeleteTarget(null)
      await loadModels()
    } catch (error) {
      console.error('删除失败:', error)
      toast('删除模型失败，请稍后重试', 'warn')
    } finally {
      setDeleting(false)
    }
  }

  const filteredModels = models.filter(
    (model) => statusFilter === 'all' || model.status === statusFilter,
  )
  const providerCount = providers.length || new Set(models.map((model) => model.provider_name)).size
  const defaultCount = models.filter((model) => model.is_default).length

  return (
    <>
      <PageHeader
        title="模型管理"
        sub="管理可用的语言模型及其供应商、能力标签、上下文长度与价格配置。"
        actions={
          canCreate ? (
            <button className="btn btn-primary" type="button" onClick={() => navigate('/models/create')}>
              <Plus className="icon" aria-hidden="true" />
              <span>添加模型</span>
            </button>
          ) : undefined
        }
      />

      <div className="between mb-14">
        <div className="segmented">
          <Link className="is-active" to="/models">
            模型列表
          </Link>
          {canViewProviders ? <Link to="/models/providers">供应商管理</Link> : null}
        </div>
        <span className="hint">
          共 {total} 个模型，来自 {providerCount} 个供应商
          {defaultCount > 0 ? `，本页 ${defaultCount} 个默认模型` : ''}
        </span>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h3 className="panel-title">模型列表</h3>
            <p className="panel-sub">默认模型会在新建 Agent 时优先推荐</p>
          </div>
          <div className="panel-tools">
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              onClick={() => {
                void loadModels()
                toast('模型清单已刷新')
              }}
            >
              <RefreshCw className="icon" aria-hidden="true" />
              <span>刷新</span>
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
                  placeholder="搜索模型名称或标识"
                  aria-label="搜索模型"
                />
              </label>
              {canViewProviders ? (
                <select
                  className="select"
                  style={{ width: 168 }}
                  value={providerId}
                  onChange={(event) => {
                    setProviderId(Number(event.target.value))
                    setPage(1)
                  }}
                  aria-label="按供应商筛选"
                >
                  <option value={0}>全部供应商</option>
                  {providers.map((provider) => (
                    <option key={provider.id} value={provider.id}>
                      {provider.name}
                    </option>
                  ))}
                </select>
              ) : null}
              <div className="segmented">
                {[
                  ['all', '全部'],
                  ['available', '可用'],
                  ['unavailable', '不可用'],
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
            <div className="toolbar-right">
              <span className="hint">价格单位以模型配置为准</span>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="panel-body muted">加载中...</div>
        ) : filteredModels.length === 0 ? (
          <EmptyState
            title="暂无模型"
            description={
              search || providerId || statusFilter !== 'all'
                ? '没有符合筛选条件的模型，试试调整条件。'
                : '先添加一个模型，或接入模型供应商。'
            }
            action={
              canCreate ? (
                <button className="btn btn-primary" type="button" onClick={() => navigate('/models/create')}>
                  <Plus className="icon" aria-hidden="true" />
                  <span>添加模型</span>
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>模型</th>
                  <th>供应商</th>
                  <th>能力</th>
                  <th>上下文</th>
                  <th>输入 / 输出价格</th>
                  <th>状态</th>
                  <th className="actions-cell">操作</th>
                </tr>
              </thead>
              <tbody>
                {filteredModels.map((model) => {
                  const status = STATUS_META[model.status] ?? {
                    label: model.status,
                    badge: 'badge--slate',
                  }
                  return (
                    <tr key={model.id}>
                      <td>
                        <div className="cell-title">
                          <span className="cell-avatar">{model.name.charAt(0).toUpperCase()}</span>
                          <div>
                            <Link className="cell-main" to={`/models/${model.id}/test`}>
                              {model.name}
                            </Link>
                            {model.is_default ? (
                              <span className="chip chip--azure">
                                <Star className="icon" aria-hidden="true" />
                                默认
                              </span>
                            ) : null}
                            <div className="cell-sub">
                              <span className="code">{model.model_id}</span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>{model.provider_name}</td>
                      <td>
                        <div className="inline flex-wrap gap-5">
                          {model.capabilities.length === 0 ? (
                            <span className="muted">—</span>
                          ) : (
                            model.capabilities.map((capability) => (
                              <span key={capability} className="chip chip--slate">
                                {capabilityLabel(capability)}
                              </span>
                            ))
                          )}
                        </div>
                      </td>
                      <td>{formatContext(model.context_length)}</td>
                      <td>
                        <span className="hint d-block">单位：{model.currency}</span>${model.input_price} / $
                        {model.output_price}
                      </td>
                      <td>
                        <span className={`badge ${status.badge}`}>{status.label}</span>
                      </td>
                      <td className="actions-cell">
                        <div className="row-actions">
                          <button
                            className="icon-btn"
                            type="button"
                            title="模型测试"
                            aria-label={`测试 ${model.name}`}
                            onClick={() => navigate(`/models/${model.id}/test`)}
                          >
                            <Play className="icon" aria-hidden="true" />
                          </button>
                          {canUpdate ? (
                            <button
                              className="icon-btn"
                              type="button"
                              title="编辑"
                              aria-label={`编辑 ${model.name}`}
                              onClick={() => navigate(`/models/${model.id}/edit`)}
                            >
                              <Pencil className="icon" aria-hidden="true" />
                            </button>
                          ) : null}
                          {canDelete ? (
                            <button
                              className="icon-btn danger"
                              type="button"
                              title="删除"
                              aria-label={`删除 ${model.name}`}
                              onClick={() => setDeleteTarget(model)}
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
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="删除模型？"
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
        <InfoBanner tone="warn">
          删除后，使用该模型的 Agent 会失去模型绑定（model_id 置空），但 Agent 本身不会被删除。
        </InfoBanner>
      </Modal>
    </>
  )
}
