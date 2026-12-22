import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Activity,
  Download,
  Eye,
  Layers,
  MessageSquare,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { Pagination } from '@/components/dawn/Pagination'
import { EmptyState } from '@/components/dawn/EmptyState'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { Modal } from '@/components/dawn/Modal'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { toCsv } from '@/lib/csv'
import { agentService } from '@/services/agent'
import type { AgentRead } from '@/services/agent'
import { StatusBadge, TypeChip } from './shared-ui'
import {
  avatarText,
  avatarTone,
  formatNumber,
  ratePercent,
  statusMeta,
  typeLabel,
} from './shared'

const PAGE_SIZE = 8

type StatusFilter = 'all' | 'active' | 'draft' | 'inactive' | 'error'

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'active', label: '运行中' },
  { value: 'draft', label: '草稿' },
  { value: 'inactive', label: '已停用' },
  { value: 'error', label: '异常' },
]

export default function AgentList() {
  const navigate = useNavigate()
  const toast = useToast()
  const { hasPermission } = useAuth()

  const canCreate = hasPermission('agent:create')
  const canUpdate = hasPermission('agent:update')
  const canDelete = hasPermission('agent:delete')
  const canPublish = hasPermission('agent:publish')
  const canOperate = hasPermission('agent:operate')

  const [agents, setAgents] = useState<AgentRead[]>([])
  const [keywordTotal, setKeywordTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<number | null>(null)

  const [deleteTarget, setDeleteTarget] = useState<AgentRead | null>(null)
  const [publishTarget, setPublishTarget] = useState<AgentRead | null>(null)
  const [changelog, setChangelog] = useState('')

  const loadAgents = useCallback(async () => {
    try {
      setLoading(true)
      const result = await agentService.getAgents({
        page: 1,
        page_size: 100,
        keyword: searchQuery.trim() || undefined,
      })
      setAgents(result.items)
      setKeywordTotal(result.total)
    } catch (error) {
      console.error('加载 Agent 列表失败:', error)
      toast('加载 Agent 列表失败，请稍后重试', 'warn')
    } finally {
      setLoading(false)
    }
  }, [searchQuery, toast])

  useEffect(() => {
    void loadAgents()
  }, [loadAgents])

  useEffect(() => {
    setPage(1)
  }, [searchQuery, statusFilter])

  const filteredAgents = useMemo(
    () =>
      statusFilter === 'all'
        ? agents
        : agents.filter((agent) => agent.status === statusFilter),
    [agents, statusFilter],
  )

  const total = filteredAgents.length
  const pagedAgents = useMemo(
    () => filteredAgents.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [filteredAgents, page],
  )

  const activeCount = agents.filter((agent) => agent.status === 'active').length

  const handleToggleStatus = async (agent: AgentRead) => {
    setBusyId(agent.id)
    try {
      if (agent.status === 'active') {
        await agentService.stopAgent(agent.id)
        toast(`已停止 ${agent.name}`)
      } else {
        await agentService.startAgent(agent.id)
        toast(`已启动 ${agent.name}`)
      }
      await loadAgents()
    } catch (error) {
      console.error('操作 Agent 状态失败:', error)
      toast('操作失败，请稍后重试', 'warn')
    } finally {
      setBusyId(null)
    }
  }

  const handlePublish = async () => {
    if (!publishTarget) return
    setBusyId(publishTarget.id)
    try {
      await agentService.publishAgent(publishTarget.id, changelog.trim() || undefined)
      toast(`已为 ${publishTarget.name} 发布新版本`)
      setPublishTarget(null)
      setChangelog('')
      await loadAgents()
    } catch (error) {
      console.error('发布 Agent 失败:', error)
      toast('发布失败，请稍后重试', 'warn')
    } finally {
      setBusyId(null)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    setBusyId(deleteTarget.id)
    try {
      await agentService.deleteAgent(deleteTarget.id)
      toast(`已删除 ${deleteTarget.name}`)
      setDeleteTarget(null)
      setPage(1)
      await loadAgents()
    } catch (error) {
      console.error('删除 Agent 失败:', error)
      toast('删除失败，请稍后重试', 'warn')
    } finally {
      setBusyId(null)
    }
  }

  const handleExport = () => {
    const header = ['名称', '类型', '状态', '成功率', '近7日调用', '版本']
    const rows = filteredAgents.map((agent) => [
      agent.name,
      typeLabel(agent.type),
      statusMeta(agent.status).label,
      ratePercent(agent.success_rate),
      String(agent.call_count_7d),
      agent.version,
    ])
    const csv = toCsv([header, ...rows])
    const blob = new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'agents.csv'
    link.click()
    URL.revokeObjectURL(url)
    toast(`已导出当前列表（${filteredAgents.length} 条）`)
  }

  return (
    <>
      <PageHeader
        title="Agent 管理"
        sub="创建、配置与运营智能 Agent，统一管理模型、提示词、知识库与工具的编排。"
        actions={
          canCreate ? (
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => navigate('/agents/create')}
            >
              <Plus className="icon" aria-hidden="true" />
              <span>新建 Agent</span>
            </button>
          ) : undefined
        }
      />

      <Panel
        flush
        title="全部 Agent"
        sub={`共 ${statusFilter === 'all' ? keywordTotal : total} 个 Agent，本页 ${activeCount} 个正在运行`}
        tools={
          <button className="btn btn-ghost btn-sm" type="button" onClick={handleExport}>
            <Download className="icon" aria-hidden="true" />
            <span>导出列表</span>
          </button>
        }
      >
        <div className="panel-body pb-14">
          <div className="toolbar">
            <div className="toolbar-left">
              <label className="search-field">
                <Search className="icon" aria-hidden="true" />
                <input
                  type="search"
                  placeholder="搜索 Agent 名称或描述"
                  aria-label="搜索 Agent"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                />
              </label>
              <div className="segmented" role="group" aria-label="按状态筛选">
                {STATUS_FILTERS.map((filter) => (
                  <button
                    key={filter.value}
                    type="button"
                    className={statusFilter === filter.value ? 'is-active' : ''}
                    onClick={() => setStatusFilter(filter.value)}
                  >
                    {filter.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="toolbar-right">
              <span className="hint">按最近更新时间排序</span>
            </div>
          </div>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Agent</th>
                <th>类型</th>
                <th>状态</th>
                <th>成功率</th>
                <th>近 7 日调用</th>
                <th>版本</th>
                <th className="actions-cell">操作</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="muted">
                    加载中…
                  </td>
                </tr>
              ) : filteredAgents.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      title="暂无匹配的 Agent"
                      description={
                        agents.length === 0
                          ? '还没有创建任何 Agent，点击右上角「新建 Agent」开始配置。'
                          : '当前状态筛选下没有匹配的 Agent，试试切换筛选条件。'
                      }
                      action={
                        agents.length > 0 ? (
                          <button
                            className="btn btn-ghost btn-sm"
                            type="button"
                            onClick={() => setStatusFilter('all')}
                          >
                            查看全部
                          </button>
                        ) : undefined
                      }
                    />
                  </td>
                </tr>
              ) : (
                pagedAgents.map((agent) => (
                  <tr key={agent.id}>
                    <td>
                      <div className="cell-title">
                        <span className={`cell-avatar ${avatarTone(agent.name)}`}>
                          {avatarText(agent.name)}
                        </span>
                        <div>
                          <Link className="cell-main" to={`/agents/${agent.id}`}>
                            {agent.name}
                          </Link>
                          <div className="cell-sub">{agent.description || '暂无描述'}</div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <TypeChip type={agent.type} />
                    </td>
                    <td>
                      <StatusBadge status={agent.status} />
                    </td>
                    <td>
                      <strong className="num-ink">
                        {agent.status === 'draft' ? '—' : ratePercent(agent.success_rate)}
                      </strong>
                    </td>
                    <td>{formatNumber(agent.call_count_7d)}</td>
                    <td>
                      <span className="code">{agent.version || '—'}</span>
                    </td>
                    <td className="actions-cell">
                      <div className="row-actions">
                        <Link
                          className="icon-btn"
                          to={`/agents/${agent.id}`}
                          title="查看详情"
                          aria-label={`查看 ${agent.name} 详情`}
                        >
                          <Eye className="icon" aria-hidden="true" />
                        </Link>
                        <Link
                          className="icon-btn"
                          to={`/agents/${agent.id}/versions`}
                          title="版本历史"
                          aria-label={`查看 ${agent.name} 版本`}
                        >
                          <Layers className="icon" aria-hidden="true" />
                        </Link>
                        <Link
                          className="icon-btn"
                          to={`/agents/${agent.id}/monitor`}
                          title="运行监控"
                          aria-label={`监控 ${agent.name}`}
                        >
                          <Activity className="icon" aria-hidden="true" />
                        </Link>
                        {canOperate ? (
                          <Link
                            className="icon-btn"
                            to={`/agents/${agent.id}/test`}
                            title="对话测试"
                            aria-label={`测试 ${agent.name}`}
                          >
                            <MessageSquare className="icon" aria-hidden="true" />
                          </Link>
                        ) : null}
                        {canPublish ? (
                          <button
                            className="icon-btn"
                            type="button"
                            title="发布新版本"
                            aria-label={`发布 ${agent.name}`}
                            onClick={() => {
                              setPublishTarget(agent)
                              setChangelog('')
                            }}
                          >
                            <Upload className="icon" aria-hidden="true" />
                          </button>
                        ) : null}
                        {canOperate ? (
                          <button
                            className="icon-btn"
                            type="button"
                            title={agent.status === 'active' ? '停止' : '启动'}
                            aria-label={`${agent.status === 'active' ? '停止' : '启动'} ${agent.name}`}
                            disabled={busyId === agent.id}
                            onClick={() => void handleToggleStatus(agent)}
                          >
                            {agent.status === 'active' ? (
                              <Pause className="icon" aria-hidden="true" />
                            ) : (
                              <Play className="icon" aria-hidden="true" />
                            )}
                          </button>
                        ) : null}
                        {canUpdate ? (
                          <Link
                            className="icon-btn"
                            to={`/agents/${agent.id}/edit`}
                            title="编辑"
                            aria-label={`编辑 ${agent.name}`}
                          >
                            <Pencil className="icon" aria-hidden="true" />
                          </Link>
                        ) : null}
                        {canDelete ? (
                          <button
                            className="icon-btn danger"
                            type="button"
                            title="删除"
                            aria-label={`删除 ${agent.name}`}
                            onClick={() => setDeleteTarget(agent)}
                          >
                            <Trash2 className="icon" aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />
      </Panel>

      <Modal
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title="删除 Agent？"
        sub="该操作会真正删除 Agent 及其版本快照，请谨慎确认。"
        footer={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => setDeleteTarget(null)}>
              取消
            </button>
            <button
              className="btn btn-warn"
              type="button"
              disabled={busyId === deleteTarget?.id}
              onClick={() => void handleDelete()}
            >
              <Trash2 className="icon" aria-hidden="true" />
              <span>{busyId === deleteTarget?.id ? '删除中…' : '确认删除'}</span>
            </button>
          </>
        }
      >
        <InfoBanner tone="warn">
          删除后该 Agent 的全部版本快照会一并移除，使用该 Agent 的会话将无法继续。
          {deleteTarget ? ` 即将删除：${deleteTarget.name}。` : ''}
        </InfoBanner>
      </Modal>

      <Modal
        open={publishTarget !== null}
        onClose={() => setPublishTarget(null)}
        title="发布新版本"
        sub={publishTarget ? `发布 ${publishTarget.name} 的新版本，发布后状态会重置为已停用。` : undefined}
        footer={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => setPublishTarget(null)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              type="button"
              disabled={busyId === publishTarget?.id}
              onClick={() => void handlePublish()}
            >
              <Upload className="icon" aria-hidden="true" />
              <span>{busyId === publishTarget?.id ? '发布中…' : '确认发布'}</span>
            </button>
          </>
        }
      >
        <div className="field">
          <label className="label" htmlFor="list-publish-changelog">
            变更说明
          </label>
          <textarea
            className="textarea"
            id="list-publish-changelog"
            rows={4}
            placeholder="说明本次变更内容，便于团队成员回溯"
            value={changelog}
            onChange={(event) => setChangelog(event.target.value)}
          />
        </div>
        <div className="mt-12">
          <InfoBanner>
            发布后将生成一份新的配置快照，当前运行中的会话不受影响；发布完成后状态会重置为已停用，需要手动启动。
          </InfoBanner>
        </div>
      </Modal>
    </>
  )
}
