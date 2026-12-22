import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Loader2, Pencil, Play, Plus, Power, RefreshCw, Search, Trash2 } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { Pagination } from '@/components/dawn/Pagination'
import { EmptyState } from '@/components/dawn/EmptyState'
import { Modal } from '@/components/dawn/Modal'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { toolService, type ToolRead } from '@/services/tool'
import { ToolStatusBadge, percent, toolTypeLabel } from './shared'

const PAGE_SIZE = 8

const STATUS_FILTERS = [
  { value: 'all', label: '全部' },
  { value: 'enabled', label: '已启用' },
  { value: 'disabled', label: '已禁用' },
  { value: 'error', label: '异常' },
]

export default function ToolList() {
  const navigate = useNavigate()
  const toast = useToast()
  const { hasPermission } = useAuth()

  const [tools, setTools] = useState<ToolRead[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [togglingId, setTogglingId] = useState<number | null>(null)

  const [deleteTarget, setDeleteTarget] = useState<ToolRead | null>(null)
  const [deleting, setDeleting] = useState(false)

  const canCreate = hasPermission('tool:create')
  const canUpdate = hasPermission('tool:update')
  const canDelete = hasPermission('tool:delete')

  useEffect(() => {
    setPage(1)
  }, [search])

  useEffect(() => {
    void loadTools()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, search])

  async function loadTools() {
    try {
      setLoading(true)
      const res = await toolService.getTools({
        page,
        page_size: PAGE_SIZE,
        keyword: search.trim() || undefined,
      })
      setTools(res.items)
      setTotal(res.total)
    } catch (error) {
      console.error('加载工具列表失败:', error)
      toast('加载工具列表失败', 'warn')
    } finally {
      setLoading(false)
    }
  }

  async function handleToggle(tool: ToolRead) {
    try {
      setTogglingId(tool.id)
      if (tool.status === 'enabled') {
        await toolService.disableTool(tool.id)
        toast(`已禁用工具 ${tool.name}`)
      } else {
        await toolService.enableTool(tool.id)
        toast(`已启用工具 ${tool.name}`)
      }
      await loadTools()
    } catch (error) {
      console.error('切换工具状态失败:', error)
      toast('切换工具状态失败', 'warn')
    } finally {
      setTogglingId(null)
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return
    try {
      setDeleting(true)
      await toolService.deleteTool(deleteTarget.id)
      toast('工具已删除')
      setDeleteTarget(null)
      if (tools.length === 1 && page > 1) {
        setPage(page - 1)
      } else {
        await loadTools()
      }
    } catch (error) {
      console.error('删除工具失败:', error)
      toast('删除工具失败', 'warn')
    } finally {
      setDeleting(false)
    }
  }

  const visibleTools = statusFilter === 'all' ? tools : tools.filter((tool) => tool.status === statusFilter)
  const enabledCount = tools.filter((tool) => tool.status === 'enabled').length
  const callSum = tools.reduce((sum, tool) => sum + tool.call_count_7d, 0)

  return (
    <>
      <PageHeader
        title="工具管理"
        sub="管理内置工具、HTTP API 与自定义函数工具，为 Agent 提供外部能力调用。"
        actions={
          canCreate ? (
            <button className="btn btn-primary" type="button" onClick={() => navigate('/tools/create')}>
              <Plus className="icon" aria-hidden="true" />
              <span>注册工具</span>
            </button>
          ) : null
        }
      />

      <Panel
        title="全部工具"
        sub={`共 ${total} 个工具，当前页 ${enabledCount} 个已启用，近 7 日累计调用 ${callSum.toLocaleString()} 次`}
        tools={
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            onClick={() => {
              void loadTools()
              toast('工具统计已刷新')
            }}
          >
            <RefreshCw className="icon" aria-hidden="true" />
            <span>刷新</span>
          </button>
        }
        bodyClassName="mb-14"
      >
        <div className="toolbar">
          <div className="toolbar-left">
            <label className="search-field">
              <Search className="icon" aria-hidden="true" />
              <input
                type="search"
                placeholder="搜索工具名称或描述"
                aria-label="搜索工具"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <div className="segmented">
              {STATUS_FILTERS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  className={statusFilter === item.value ? 'is-active' : undefined}
                  onClick={() => setStatusFilter(item.value)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          <div className="toolbar-right">
            <span className="hint">调用统计为近 7 天数据</span>
          </div>
        </div>
      </Panel>

      {loading ? (
        <div className="empty-state">
          <Loader2 className="icon icon-lg" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
          <strong>正在加载工具…</strong>
        </div>
      ) : visibleTools.length === 0 ? (
        <EmptyState
          title={search || statusFilter !== 'all' ? '没有匹配的工具' : '暂无工具'}
          description={
            search || statusFilter !== 'all'
              ? '调整搜索关键词或状态筛选后重试。'
              : '注册第一个工具，即可在 Agent 编排中调用。'
          }
          action={
            canCreate ? (
              <button className="btn btn-primary btn-sm" type="button" onClick={() => navigate('/tools/create')}>
                <Plus className="icon" aria-hidden="true" />
                <span>注册工具</span>
              </button>
            ) : null
          }
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>工具</th>
                <th>类型</th>
                <th>状态</th>
                <th>近 7 日调用</th>
                <th>成功率</th>
                <th>平均延迟</th>
                <th className="actions-cell">操作</th>
              </tr>
            </thead>
            <tbody>
              {visibleTools.map((tool) => (
                <tr key={tool.id}>
                  <td>
                    <div className="cell-title">
                      <span className="cell-avatar">{(tool.name || '工').charAt(0).toUpperCase()}</span>
                      <div>
                        <Link className="cell-main" to={`/tools/${tool.id}`}>
                          {tool.name}
                        </Link>
                        <div className="cell-sub">{tool.description || '未填写描述'}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span className="chip chip--slate">{toolTypeLabel(tool.type)}</span>
                  </td>
                  <td>
                    <ToolStatusBadge status={tool.status} />
                  </td>
                  <td>{tool.call_count_7d.toLocaleString()}</td>
                  <td>{percent(tool.success_rate)}</td>
                  <td>{tool.avg_latency}ms</td>
                  <td className="actions-cell">
                    <div className="row-actions">
                      <Link className="icon-btn" to={`/tools/${tool.id}`} title="详情与测试">
                        <Play className="icon" aria-hidden="true" />
                      </Link>
                      {canUpdate ? (
                        <Link className="icon-btn" to={`/tools/${tool.id}/edit`} title="编辑工具">
                          <Pencil className="icon" aria-hidden="true" />
                        </Link>
                      ) : null}
                      {canUpdate ? (
                        <button
                          className="icon-btn"
                          type="button"
                          title={tool.status === 'enabled' ? '禁用' : '启用'}
                          disabled={togglingId === tool.id}
                          onClick={() => void handleToggle(tool)}
                        >
                          {togglingId === tool.id ? (
                            <Loader2
                              className="icon"
                              style={{ animation: 'spin 0.9s linear infinite' }}
                              aria-hidden="true"
                            />
                          ) : (
                            <Power className="icon" aria-hidden="true" />
                          )}
                        </button>
                      ) : null}
                      {canDelete ? (
                        <button
                          className="icon-btn danger"
                          type="button"
                          title="删除"
                          onClick={() => setDeleteTarget(tool)}
                        >
                          <Trash2 className="icon" aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="删除工具？"
        sub="删除后不可恢复，请谨慎操作"
        footer={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => setDeleteTarget(null)}>
              取消
            </button>
            <button className="btn btn-warn" type="button" disabled={deleting} onClick={() => void handleDelete()}>
              {deleting ? '删除中…' : '确认删除'}
            </button>
          </>
        }
      >
        <InfoBanner tone="warn">
          删除工具后，Agent 配置中对该工具的逻辑引用将失效。当前目标：<strong>{deleteTarget?.name}</strong>。
        </InfoBanner>
      </Modal>
    </>
  )
}
