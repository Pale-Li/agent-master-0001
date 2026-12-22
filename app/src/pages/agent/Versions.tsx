import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Check, Eye, RotateCcw, Upload } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { Modal } from '@/components/dawn/Modal'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { agentService } from '@/services/agent'
import type { AgentRead, AgentVersionRead } from '@/services/agent'
import { AgentBackLink, StatusBadge } from './shared-ui'
import {
  formatDateTime,
  modelLabel,
  typeLabel,
  useModels,
} from './shared'

export default function AgentVersions() {
  const { id } = useParams<{ id: string }>()
  const toast = useToast()
  const { hasPermission } = useAuth()
  const models = useModels()

  const canPublish = hasPermission('agent:publish')

  const [agent, setAgent] = useState<AgentRead | null>(null)
  const [versions, setVersions] = useState<AgentVersionRead[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [publishOpen, setPublishOpen] = useState(false)
  const [changelog, setChangelog] = useState('')
  const [snapshotVersion, setSnapshotVersion] = useState<AgentVersionRead | null>(null)
  const [rollbackTarget, setRollbackTarget] = useState<AgentVersionRead | null>(null)

  const loadVersions = useCallback(async () => {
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
      console.error('加载版本历史失败:', error)
      toast('加载版本历史失败，请稍后重试', 'warn')
    } finally {
      setLoading(false)
    }
  }, [id, toast])

  useEffect(() => {
    void loadVersions()
  }, [loadVersions])

  const currentVersion = versions.find((version) => version.is_current)

  const handlePublish = async () => {
    if (!id) return
    setBusy(true)
    try {
      await agentService.publishAgent(Number(id), changelog.trim() || undefined)
      toast('已发布新版本')
      setPublishOpen(false)
      setChangelog('')
      await loadVersions()
    } catch (error) {
      console.error('发布新版本失败:', error)
      toast('发布失败，请稍后重试', 'warn')
    } finally {
      setBusy(false)
    }
  }

  const handleRollback = async () => {
    if (!id || !rollbackTarget) return
    setBusy(true)
    try {
      await agentService.rollbackAgent(Number(id), rollbackTarget.id)
      toast(`已回滚到 ${rollbackTarget.version}`)
      setRollbackTarget(null)
      await loadVersions()
    } catch (error) {
      console.error('回滚版本失败:', error)
      toast('回滚失败，请稍后重试', 'warn')
    } finally {
      setBusy(false)
    }
  }

  const versionChips = (version: AgentVersionRead): string[] => {
    const chips: string[] = []
    if (agent) chips.push(typeLabel(agent.type))
    const config = version.config ?? {}
    const model = (config.model ?? {}) as Record<string, unknown>
    const rag = (config.rag ?? {}) as Record<string, unknown>
    const tools = (config.tools ?? {}) as Record<string, unknown>
    const temperature = model.temperature ?? config.temperature
    const maxTokens = model.maxTokens ?? config.max_tokens
    if (temperature !== undefined) chips.push(`temperature ${String(temperature)}`)
    if (maxTokens !== undefined) chips.push(`max_tokens ${String(maxTokens)}`)
    if (rag.enabled ?? config.rag_enabled) chips.push('知识库检索')
    if (tools.enabled ?? config.tools_enabled) chips.push('工具调用')
    return chips.slice(0, 4)
  }

  const ragEnabled = Boolean(
    ((agent?.config?.rag ?? {}) as Record<string, unknown>).enabled ?? agent?.config?.rag_enabled,
  )

  return (
    <>
      <AgentBackLink to={id ? `/agents/${id}` : '/agents'} label="返回 Agent 详情" />
      <PageHeader
        title="版本历史"
        sub={`${agent?.name ?? '该 Agent'} 的发布记录与配置快照，可回滚到任意历史版本。`}
        actions={
          <button
            className="btn btn-primary"
            type="button"
            disabled={!canPublish}
            title={canPublish ? undefined : '缺少 agent:publish 权限'}
            onClick={() => setPublishOpen(true)}
          >
            <Upload className="icon" aria-hidden="true" />
            <span>发布新版本</span>
          </button>
        }
      />

      {loading ? (
        <div className="panel">
          <div className="panel-body muted">加载中…</div>
        </div>
      ) : (
        <div className="split-layout">
          <Panel
            title="发布记录"
            sub={`共 ${versions.length} 个版本，当前使用 ${currentVersion?.version ?? agent?.version ?? '-'}`}
            tools={<span className="chip chip--azure">发布 {versions.length} 次</span>}
          >
            {versions.length === 0 ? (
              <p className="muted">暂无版本记录，发布后会在此展示配置快照。</p>
            ) : (
              <div className="timeline">
                {versions.map((version) => (
                  <div
                    key={version.id}
                    className={`timeline-item${version.is_current ? ' is-current' : ''}`}
                  >
                    <div className="timeline-head">
                      <span className="timeline-title">{version.version}</span>
                      {version.is_current ? (
                        <span className="badge badge--azure">当前版本</span>
                      ) : (
                        <span className="badge badge--slate">已归档</span>
                      )}
                    </div>
                    <div className="timeline-meta">
                      发布者 {version.published_by ?? '-'}，{formatDateTime(version.published_at)}
                    </div>
                    <div className="timeline-body">
                      <p>{version.changelog || '无变更说明'}</p>
                      <div className="inline flex-wrap gap-6 mt-10">
                        {versionChips(version).map((chip) => (
                          <span className="chip chip--slate" key={chip}>
                            {chip}
                          </span>
                        ))}
                      </div>
                      <div className="timeline-actions">
                        <button
                          className="btn btn-ghost btn-sm"
                          type="button"
                          onClick={() => setSnapshotVersion(version)}
                        >
                          <Eye className="icon" aria-hidden="true" />
                          <span>查看配置快照</span>
                        </button>
                        {!version.is_current && canPublish ? (
                          <button
                            className="btn btn-ghost btn-sm"
                            type="button"
                            onClick={() => setRollbackTarget(version)}
                          >
                            <RotateCcw className="icon" aria-hidden="true" />
                            <span>回滚到此版本</span>
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <aside className="sticky-side">
            <Panel title="当前版本概览">
              <dl className="kv-list">
                <div className="kv-row">
                  <dt>当前版本</dt>
                  <dd>
                    <span className="code">{currentVersion?.version ?? agent?.version ?? '-'}</span>
                  </dd>
                </div>
                <div className="kv-row">
                  <dt>状态</dt>
                  <dd>{agent ? <StatusBadge status={agent.status} /> : '-'}</dd>
                </div>
                <div className="kv-row">
                  <dt>发布时间</dt>
                  <dd>{formatDateTime(currentVersion?.published_at)}</dd>
                </div>
                <div className="kv-row">
                  <dt>发布者</dt>
                  <dd>{currentVersion?.published_by ?? '-'}</dd>
                </div>
                <div className="kv-row">
                  <dt>绑定模型</dt>
                  <dd>{modelLabel(models, agent?.model_id)}</dd>
                </div>
                <div className="kv-row">
                  <dt>知识库</dt>
                  <dd>{ragEnabled ? '已启用' : '未启用'}</dd>
                </div>
              </dl>
            </Panel>

            <Panel title="回滚前检查">
              <ul className="password-requirements">
                <li>
                  <Check className="icon" aria-hidden="true" />
                  回滚会切换当前配置并生成新的当前版本标记
                </li>
                <li>
                  <Check className="icon" aria-hidden="true" />
                  回滚后状态会重置为已停用，需要重新启动
                </li>
                <li>
                  <Check className="icon" aria-hidden="true" />
                  运行中的会话不会中断，新会话使用回滚后的配置
                </li>
              </ul>
              <div className="mt-12">
                <InfoBanner>
                  回滚操作需要 <span className="code">agent:publish</span> 权限。
                </InfoBanner>
              </div>
            </Panel>
          </aside>
        </div>
      )}

      <Modal
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        title="发布新版本"
        sub="基于当前配置生成新版本快照，发布后状态重置为已停用。"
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
          <label className="label" htmlFor="versions-publish-changelog">
            变更说明
          </label>
          <textarea
            className="textarea"
            id="versions-publish-changelog"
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
        open={snapshotVersion !== null}
        onClose={() => setSnapshotVersion(null)}
        title={`配置快照，${snapshotVersion?.version ?? ''}`}
        sub="该版本发布时的 Agent 配置 JSON"
        wide
        footer={
          <button className="btn btn-ghost" type="button" onClick={() => setSnapshotVersion(null)}>
            关闭
          </button>
        }
      >
        <div className="code-block">
          {JSON.stringify(snapshotVersion?.config ?? {}, null, 2)}
        </div>
      </Modal>

      <Modal
        open={rollbackTarget !== null}
        onClose={() => setRollbackTarget(null)}
        title="回滚到历史版本？"
        sub={`请确认要将配置恢复为 ${rollbackTarget?.version ?? ''}。`}
        footer={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => setRollbackTarget(null)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              type="button"
              disabled={busy}
              onClick={() => void handleRollback()}
            >
              <RotateCcw className="icon" aria-hidden="true" />
              <span>{busy ? '回滚中…' : '确认回滚'}</span>
            </button>
          </>
        }
      >
        <InfoBanner>
          回滚后当前配置将切换为所选版本，Agent 状态重置为已停用，需要手动重新启动。运行中的会话不会中断，新会话将使用回滚后的配置。
        </InfoBanner>
      </Modal>
    </>
  )
}
