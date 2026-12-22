import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  ChevronRight,
  FileText,
  Layers,
  MessageSquare,
  Pencil,
  Play,
  SlidersHorizontal,
  Square,
  Trash2,
  Upload,
} from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { EmptyState } from '@/components/dawn/EmptyState'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { Modal } from '@/components/dawn/Modal'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { agentService } from '@/services/agent'
import type { AgentRead, AgentVersionRead } from '@/services/agent'
import { AgentBackLink, StatusBadge } from './shared-ui'
import {
  formatDateTime,
  formatNumber,
  modelLabel,
  ratePercent,
  statusMeta,
  typeLabel,
  useModels,
} from './shared'

export default function AgentDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const toast = useToast()
  const { hasPermission } = useAuth()
  const models = useModels()

  const canUpdate = hasPermission('agent:update')
  const canDelete = hasPermission('agent:delete')
  const canPublish = hasPermission('agent:publish')
  const canOperate = hasPermission('agent:operate')

  const [agent, setAgent] = useState<AgentRead | null>(null)
  const [versions, setVersions] = useState<AgentVersionRead[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [publishOpen, setPublishOpen] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [changelog, setChangelog] = useState('')

  const loadAgent = useCallback(async () => {
    if (!id) return
    setLoading(true)
    try {
      const [agentData, versionData] = await Promise.all([
        agentService.getAgent(Number(id)),
        agentService.getAgentVersions(Number(id)),
      ])
      setAgent(agentData)
      setVersions(versionData)
    } catch (error) {
      console.error('加载 Agent 详情失败:', error)
      toast('加载 Agent 详情失败，请稍后重试', 'warn')
    } finally {
      setLoading(false)
    }
  }, [id, toast])

  useEffect(() => {
    void loadAgent()
  }, [loadAgent])

  const handleToggleStatus = async () => {
    if (!agent) return
    setBusy(true)
    try {
      if (agent.status === 'active') {
        await agentService.stopAgent(agent.id)
        toast(`已停止 ${agent.name}`)
      } else {
        await agentService.startAgent(agent.id)
        toast(`已启动 ${agent.name}`)
      }
      await loadAgent()
    } catch (error) {
      console.error('操作 Agent 状态失败:', error)
      toast('操作失败，请稍后重试', 'warn')
    } finally {
      setBusy(false)
    }
  }

  const handlePublish = async () => {
    if (!agent) return
    setBusy(true)
    try {
      await agentService.publishAgent(agent.id, changelog.trim() || undefined)
      toast(`已发布 ${agent.name} 的新版本`)
      setPublishOpen(false)
      setChangelog('')
      await loadAgent()
    } catch (error) {
      console.error('发布 Agent 失败:', error)
      toast('发布失败，请稍后重试', 'warn')
    } finally {
      setBusy(false)
    }
  }

  const handleDelete = async () => {
    if (!agent) return
    setBusy(true)
    try {
      await agentService.deleteAgent(agent.id)
      toast(`已删除 ${agent.name}`)
      navigate('/agents')
    } catch (error) {
      console.error('删除 Agent 失败:', error)
      toast('删除失败，请稍后重试', 'warn')
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <>
        <AgentBackLink to="/agents" label="返回 Agent 管理" />
        <div className="panel">
          <div className="panel-body muted">加载中…</div>
        </div>
      </>
    )
  }

  if (!agent) {
    return (
      <>
        <AgentBackLink to="/agents" label="返回 Agent 管理" />
        <EmptyState
          title="未找到 Agent"
          description="该 Agent 可能已被删除，或当前账号没有访问权限。"
          action={
            <Link className="btn btn-ghost btn-sm" to="/agents">
              返回 Agent 列表
            </Link>
          }
        />
      </>
    )
  }

  const config = agent.config ?? {}
  const modelConfig = (config.model ?? {}) as Record<string, unknown>
  const promptConfig = (config.prompt ?? {}) as Record<string, unknown>
  const advancedConfig = (config.advanced ?? {}) as Record<string, unknown>
  const ragConfig = (config.rag ?? {}) as Record<string, unknown>
  const toolsConfig = (config.tools ?? {}) as Record<string, unknown>
  const currentVersion = versions.find((version) => version.is_current)
  const knowledgeIds = Array.isArray(ragConfig.knowledgeBaseIds)
    ? ragConfig.knowledgeBaseIds
    : Array.isArray(config.knowledge_base_ids)
      ? config.knowledge_base_ids
      : []
  const toolIds = Array.isArray(toolsConfig.toolIds)
    ? toolsConfig.toolIds
    : Array.isArray(config.tool_ids)
      ? config.tool_ids
      : []
  const ragEnabled = Boolean(ragConfig.enabled ?? config.rag_enabled)
  const retrievalStrategy = String(ragConfig.retrievalStrategy ?? config.retrieval_strategy ?? '')
  const topK = ragConfig.topK ?? config.top_k
  const toolsEnabled = Boolean(toolsConfig.enabled ?? config.tools_enabled)
  const promptTemplateId = promptConfig.promptTemplateId ?? config.prompt_id
  const ragSummary = ragEnabled
    ? `已启用${retrievalStrategy ? `（${retrievalStrategy}，Top K ${topK ?? '-'}）` : ''}${
        knowledgeIds.length ? `，关联 ${knowledgeIds.length} 个知识库` : ''
      }`
    : '未启用'
  const toolsSummary = toolsEnabled
    ? `已启用${toolIds.length ? `，关联 ${toolIds.length} 个工具` : ''}`
    : '未启用'
  const status = statusMeta(agent.status)

  return (
    <>
      <AgentBackLink to="/agents" label="返回 Agent 管理" />
      <PageHeader
        title={agent.name}
        sub={
          <>
            <StatusBadge status={agent.status} />{' '}
            <span className="muted">
              {agent.description || '暂无描述'}，当前版本 {agent.version}
              {currentVersion?.published_at
                ? `，最近一次发布在 ${formatDateTime(currentVersion.published_at)}`
                : ''}
              。
            </span>
          </>
        }
        actions={
          <>
            {canUpdate ? (
              <Link className="btn btn-ghost" to={`/agents/${agent.id}/edit`}>
                <Pencil className="icon" aria-hidden="true" />
                <span>编辑配置</span>
              </Link>
            ) : null}
            {canPublish ? (
              <button className="btn btn-primary" type="button" onClick={() => setPublishOpen(true)}>
                <Upload className="icon" aria-hidden="true" />
                <span>发布新版本</span>
              </button>
            ) : null}
            {canOperate ? (
              <button
                className="btn btn-quiet"
                type="button"
                disabled={busy}
                onClick={() => void handleToggleStatus()}
              >
                {agent.status === 'active' ? (
                  <>
                    <Square className="icon" aria-hidden="true" />
                    <span>停止</span>
                  </>
                ) : (
                  <>
                    <Play className="icon" aria-hidden="true" />
                    <span>启动</span>
                  </>
                )}
              </button>
            ) : null}
          </>
        }
      />

      <div className="split-layout">
        <div className="stack">
          <Panel
            title="配置摘要"
            sub="当前生效的模型、提示词与编排配置"
            tools={
              canUpdate ? (
                <Link className="btn btn-ghost btn-sm" to={`/agents/${agent.id}/edit`}>
                  <Pencil className="icon" aria-hidden="true" />
                  <span>编辑</span>
                </Link>
              ) : undefined
            }
          >
            <dl className="kv-list">
              <div className="kv-row">
                <dt>Agent 类型</dt>
                <dd>
                  {typeLabel(agent.type)} {agent.type}
                </dd>
              </div>
              <div className="kv-row">
                <dt>绑定模型</dt>
                <dd>{modelLabel(models, agent.model_id)}</dd>
              </div>
              {promptTemplateId != null ? (
                <div className="kv-row">
                  <dt>关联 Prompt</dt>
                  <dd>#{String(promptTemplateId)}</dd>
                </div>
              ) : null}
              <div className="kv-row">
                <dt>推理参数</dt>
                <dd>
                  temperature {modelConfig.temperature ?? config.temperature ?? '-'} / max_tokens{' '}
                  {modelConfig.maxTokens ?? config.max_tokens ?? '-'}
                </dd>
              </div>
              <div className="kv-row">
                <dt>知识库检索</dt>
                <dd>{ragSummary}</dd>
              </div>
              <div className="kv-row">
                <dt>工具调用</dt>
                <dd>{toolsSummary}</dd>
              </div>
              <div className="kv-row">
                <dt>创建者</dt>
                <dd>{agent.created_by ?? '-'}</dd>
              </div>
              <div className="kv-row">
                <dt>创建时间</dt>
                <dd>{formatDateTime(agent.created_at)}</dd>
              </div>
              <div className="kv-row">
                <dt>更新时间</dt>
                <dd>{formatDateTime(agent.updated_at)}</dd>
              </div>
            </dl>

            <hr className="divider" />

            <h4 className="form-section-title mb-8">
              <FileText className="icon" aria-hidden="true" />
              系统提示词
            </h4>
            <div className="prompt-quote">
              {String(promptConfig.systemPrompt ?? config.system_prompt ?? '') || '未配置系统提示词'}
            </div>

            <h4 className="form-section-title my-16-8">
              <SlidersHorizontal className="icon" aria-hidden="true" />
              高级配置
            </h4>
            <dl className="kv-list">
              <div className="kv-row">
                <dt>欢迎语</dt>
                <dd>{String(advancedConfig.welcomeMessage ?? config.welcome_message ?? '-')}</dd>
              </div>
              <div className="kv-row">
                <dt>对话轮数限制</dt>
                <dd>{String(advancedConfig.maxTurns ?? config.max_turns ?? '-')}</dd>
              </div>
              <div className="kv-row">
                <dt>超时时间</dt>
                <dd>
                  {advancedConfig.timeout != null || config.timeout != null
                    ? `${String(advancedConfig.timeout ?? config.timeout)} 秒`
                    : '-'}
                </dd>
              </div>
            </dl>
          </Panel>

          <Panel
            title="版本动态"
            sub="最近发布记录"
            tools={
              <Link className="btn btn-ghost btn-sm" to={`/agents/${agent.id}/versions`}>
                全部版本
              </Link>
            }
          >
            {versions.length === 0 ? (
              <p className="muted">暂无版本记录</p>
            ) : (
              <div className="timeline">
                {versions.slice(0, 5).map((version) => (
                  <div
                    key={version.id}
                    className={`timeline-item${version.is_current ? ' is-current' : ''}`}
                  >
                    <div className="timeline-head">
                      <span className="timeline-title">{version.version}</span>
                      {version.is_current ? (
                        <span className="badge badge--azure">当前版本</span>
                      ) : null}
                    </div>
                    <div className="timeline-meta">
                      {version.published_by ?? '未知用户'} 发布于{' '}
                      {formatDateTime(version.published_at)}
                    </div>
                    <div className="timeline-body">
                      <p>{version.changelog || '无变更说明'}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>

        <aside className="sticky-side">
          <Panel title="运行概况" sub="近 7 日数据">
            <div className="mini-metrics grid-2-tight mb-0">
              <div className="mini-metric">
                <span>成功率</span>
                <strong>{ratePercent(agent.success_rate)}</strong>
              </div>
              <div className="mini-metric">
                <span>调用量</span>
                <strong>{formatNumber(agent.call_count_7d)}</strong>
              </div>
              <div className="mini-metric">
                <span>当前版本</span>
                <strong>{agent.version || '-'}</strong>
              </div>
              <div className="mini-metric">
                <span>当前状态</span>
                <strong>{status.label}</strong>
              </div>
            </div>
          </Panel>

          <Panel title="快捷入口">
            <div className="option-list">
              <Link className="option-row" to={`/agents/${agent.id}/versions`}>
                <span className="inline">
                  <Layers className="icon" aria-hidden="true" />
                  版本历史
                </span>
                <ChevronRight className="icon icon-sm" aria-hidden="true" />
              </Link>
              <Link className="option-row" to={`/agents/${agent.id}/monitor`}>
                <span className="inline">
                  <Activity className="icon" aria-hidden="true" />
                  运行监控
                </span>
                <ChevronRight className="icon icon-sm" aria-hidden="true" />
              </Link>
              {canOperate ? (
                <Link className="option-row" to={`/agents/${agent.id}/test`}>
                  <span className="inline">
                    <MessageSquare className="icon" aria-hidden="true" />
                    对话测试
                  </span>
                  <ChevronRight className="icon icon-sm" aria-hidden="true" />
                </Link>
              ) : null}
            </div>
            <div className="info-banner amber mt-14">
              <AlertTriangle className="icon" aria-hidden="true" />
              <span>发布新版本后 Agent 会自动停止，确认配置无误后请重新启动。</span>
            </div>
          </Panel>

          {canDelete ? (
            <Panel title="危险操作">
              <p className="hint mb-10">删除 Agent 会同时移除其全部版本快照，且无法恢复。</p>
              <button
                className="btn btn-ghost btn-sm"
                type="button"
                onClick={() => setDeleteOpen(true)}
              >
                <Trash2 className="icon" aria-hidden="true" />
                <span>删除 Agent</span>
              </button>
            </Panel>
          ) : null}
        </aside>
      </div>

      <Modal
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        title="发布新版本"
        sub={`发布 ${agent.name} 的新版本，发布后状态会重置为已停用。`}
        footer={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => setPublishOpen(false)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              type="button"
              disabled={busy}
              onClick={() => void handlePublish()}
            >
              <Upload className="icon" aria-hidden="true" />
              <span>{busy ? '发布中…' : '确认发布'}</span>
            </button>
          </>
        }
      >
        <div className="field">
          <label className="label" htmlFor="detail-publish-changelog">
            变更说明
          </label>
          <textarea
            className="textarea"
            id="detail-publish-changelog"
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

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="删除 Agent？"
        sub="该操作会真正删除 Agent 及其版本快照，请谨慎确认。"
        footer={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => setDeleteOpen(false)}>
              取消
            </button>
            <button
              className="btn btn-warn"
              type="button"
              disabled={busy}
              onClick={() => void handleDelete()}
            >
              <Trash2 className="icon" aria-hidden="true" />
              <span>{busy ? '删除中…' : '确认删除'}</span>
            </button>
          </>
        }
      >
        <InfoBanner tone="warn">
          删除后该 Agent 的全部版本快照会一并移除，使用该 Agent 的会话将无法继续。即将删除：{agent.name}。
        </InfoBanner>
      </Modal>
    </>
  )
}
