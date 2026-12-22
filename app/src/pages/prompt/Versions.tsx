import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Check, Eye, Loader2, RotateCcw, Upload } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { EmptyState } from '@/components/dawn/EmptyState'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { Modal } from '@/components/dawn/Modal'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { promptService } from '@/services/prompt'
import type { PromptRead, PromptVersionRead } from '@/services/prompt'

const CATEGORY_LABELS: Record<string, string> = {
  'customer-service': '客户服务',
  development: '研发提效',
  marketing: '内容创作',
  analysis: '数据分析',
  sales: '销售',
  technical: '技术',
  content: '内容创作',
  general: '通用',
  other: '其他',
}

const STATUS_META: Record<string, { label: string; badge: string }> = {
  published: { label: '已发布', badge: 'badge--teal' },
  draft: { label: '草稿', badge: 'badge--slate' },
  archived: { label: '已归档', badge: 'badge--slate' },
}

function formatDate(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('zh-CN', { hour12: false })
}

function excerpt(content: string): string {
  const compact = content.replace(/\s+/g, ' ').trim()
  return compact.length > 180 ? `${compact.slice(0, 180)}…` : compact
}

export default function PromptVersions() {
  const { id } = useParams<{ id: string }>()
  const toast = useToast()
  const { hasPermission } = useAuth()

  const [prompt, setPrompt] = useState<PromptRead | null>(null)
  const [versions, setVersions] = useState<PromptVersionRead[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedVersion, setSelectedVersion] = useState<PromptVersionRead | null>(null)
  const [rollbackTarget, setRollbackTarget] = useState<PromptVersionRead | null>(null)
  const [rollingId, setRollingId] = useState<number | null>(null)
  const [publishOpen, setPublishOpen] = useState(false)
  const [changelog, setChangelog] = useState('')
  const [publishing, setPublishing] = useState(false)

  const canPublish = hasPermission('prompt:publish')

  const loadData = useCallback(async () => {
    try {
      setLoading(true)
      const [promptData, versionData] = await Promise.all([
        promptService.getPrompt(Number(id)),
        promptService.getPromptVersions(Number(id)),
      ])
      setPrompt(promptData)
      setVersions(versionData)
    } catch (error) {
      console.error('加载版本信息失败:', error)
      toast('加载版本信息失败，请稍后重试', 'warn')
    } finally {
      setLoading(false)
    }
  }, [id, toast])

  useEffect(() => {
    if (id) void loadData()
  }, [id, loadData])

  const handlePublish = async () => {
    try {
      setPublishing(true)
      await promptService.publishPrompt(Number(id), changelog.trim() || undefined)
      toast('Prompt 已发布新版本')
      setPublishOpen(false)
      setChangelog('')
      await loadData()
    } catch (error) {
      console.error('发布 Prompt 失败:', error)
      toast('发布 Prompt 失败，请稍后重试', 'warn')
    } finally {
      setPublishing(false)
    }
  }

  const handleRollback = async () => {
    if (!rollbackTarget) return
    try {
      setRollingId(rollbackTarget.id)
      await promptService.rollbackPrompt(Number(id), rollbackTarget.id)
      toast(`已回滚到 ${rollbackTarget.version}`)
      setRollbackTarget(null)
      await loadData()
    } catch (error) {
      console.error('回滚 Prompt 失败:', error)
      toast('回滚 Prompt 失败，请稍后重试', 'warn')
    } finally {
      setRollingId(null)
    }
  }

  const currentVersion = versions.find((version) => version.is_current) ?? null
  const status = prompt?.status
    ? STATUS_META[prompt.status] ?? { label: prompt.status, badge: 'badge--slate' }
    : null

  return (
    <>
      <PageHeader
        back={{ label: '返回 Prompt 管理', href: '/prompts' }}
        title="版本历史"
        sub={`${prompt?.name ?? 'Prompt'} 的 Prompt 发布记录，每次发布都会保留一份内容快照。`}
        actions={
          canPublish ? (
            <button className="btn btn-primary" type="button" onClick={() => setPublishOpen(true)}>
              <Upload className="icon" aria-hidden="true" />
              <span>发布新版本</span>
            </button>
          ) : undefined
        }
      />

      <div className="split-layout">
        <div className="panel">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">发布记录</h3>
              <p className="panel-sub">
                共 {versions.length} 个版本
                {currentVersion ? `，当前使用 ${currentVersion.version}` : ''}
              </p>
            </div>
            <div className="panel-tools">
              {prompt ? <span className="chip chip--slate">变量 {prompt.variables.length} 个</span> : null}
            </div>
          </div>
          <div className="panel-body">
            {loading ? (
              <p className="muted">加载中...</p>
            ) : versions.length === 0 ? (
              <EmptyState
                title="暂无版本记录"
                description="发布 Prompt 后会在这里生成版本快照。"
              />
            ) : (
              <div className="timeline">
                {versions.map((version) => (
                  <div
                    key={version.id}
                    className={`timeline-item${version.is_current ? ' is-current' : ''}`}
                  >
                    <div className="timeline-head">
                      <span className="timeline-title">{version.version}</span>
                      <span className={`badge ${version.is_current ? 'badge--azure' : 'badge--slate'}`}>
                        {version.is_current ? '当前版本' : '历史版本'}
                      </span>
                    </div>
                    <div className="timeline-meta">
                      发布者 {version.published_by ?? '—'}，{formatDate(version.published_at)}
                    </div>
                    <div className="timeline-body">
                      <p>{version.changelog ?? '无变更说明'}</p>
                      <div className="prompt-quote mt-10">{excerpt(version.content)}</div>
                      <div className="timeline-actions">
                        <button
                          className="btn btn-ghost btn-sm"
                          type="button"
                          onClick={() => setSelectedVersion(version)}
                        >
                          <Eye className="icon" aria-hidden="true" />
                          <span>查看完整内容</span>
                        </button>
                        {!version.is_current && canPublish ? (
                          <button
                            className="btn btn-ghost btn-sm"
                            type="button"
                            disabled={rollingId === version.id}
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
          </div>
        </div>

        <aside className="sticky-side">
          <Panel title="当前版本概览">
            <dl className="kv-list">
              <div className="kv-row">
                <dt>Prompt</dt>
                <dd>{prompt?.name ?? '—'}</dd>
              </div>
              <div className="kv-row">
                <dt>当前版本</dt>
                <dd>
                  {currentVersion ? (
                    <span className="code">{currentVersion.version}</span>
                  ) : prompt ? (
                    <span className="code">{prompt.version}</span>
                  ) : (
                    '—'
                  )}
                </dd>
              </div>
              <div className="kv-row">
                <dt>状态</dt>
                <dd>
                  {status ? <span className={`badge ${status.badge}`}>{status.label}</span> : '—'}
                </dd>
              </div>
              <div className="kv-row">
                <dt>分类</dt>
                <dd>{prompt ? CATEGORY_LABELS[prompt.category] ?? prompt.category : '—'}</dd>
              </div>
              <div className="kv-row">
                <dt>变量</dt>
                <dd>
                  {prompt && prompt.variables.length > 0
                    ? prompt.variables.map((variable) => variable.name).join('、')
                    : '无'}
                </dd>
              </div>
              <div className="kv-row">
                <dt>发布时间</dt>
                <dd>{currentVersion ? formatDate(currentVersion.published_at) : '—'}</dd>
              </div>
            </dl>
            <div className="mt-12">
              <InfoBanner>
                发布与回滚需要 <span className="code">prompt:publish</span> 权限；查看版本历史需要{' '}
                <span className="code">prompt:list</span> 权限。
              </InfoBanner>
            </div>
          </Panel>

          <Panel title="操作提示">
            <ul className="password-requirements">
              <li>
                <Check className="icon" aria-hidden="true" />
                发布前可在编辑页调整正文与变量
              </li>
              <li>
                <Check className="icon" aria-hidden="true" />
                回滚会切换当前版本标记并保留历史快照
              </li>
              <li>
                <Check className="icon" aria-hidden="true" />
                删除 Prompt 会同时删除全部版本
              </li>
            </ul>
          </Panel>
        </aside>
      </div>

      <Modal
        open={Boolean(selectedVersion)}
        onClose={() => setSelectedVersion(null)}
        title={`版本内容 ${selectedVersion?.version ?? ''}`}
        sub="该版本发布时的 Prompt 正文快照"
        wide
        footer={
          <button className="btn btn-ghost" type="button" onClick={() => setSelectedVersion(null)}>
            关闭
          </button>
        }
      >
        <div className="prompt-quote">{selectedVersion?.content ?? ''}</div>
      </Modal>

      <Modal
        open={Boolean(rollbackTarget)}
        onClose={() => setRollbackTarget(null)}
        title="回滚 Prompt 版本？"
        sub={rollbackTarget ? `当前版本内容会被替换为 ${rollbackTarget.version}。` : undefined}
        footer={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => setRollbackTarget(null)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              type="button"
              disabled={rollingId !== null}
              onClick={() => void handleRollback()}
            >
              {rollingId !== null ? (
                <Loader2 className="icon" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
              ) : (
                <RotateCcw className="icon" aria-hidden="true" />
              )}
              <span>{rollingId !== null ? '回滚中...' : '确认回滚'}</span>
            </button>
          </>
        }
      >
        <InfoBanner tone="warn">
          回滚会切换当前版本标记，历史版本快照仍会保留。使用该 Prompt 的 Agent 将使用回滚后的版本内容。
        </InfoBanner>
      </Modal>

      <Modal
        open={publishOpen}
        onClose={() => setPublishOpen(false)}
        title="发布 Prompt 新版本"
        sub="发布后会生成新的版本快照并更新当前版本号。"
        footer={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => setPublishOpen(false)}>
              取消
            </button>
            <button className="btn btn-primary" type="button" disabled={publishing} onClick={() => void handlePublish()}>
              <Upload className="icon" aria-hidden="true" />
              <span>{publishing ? '发布中...' : '确认发布'}</span>
            </button>
          </>
        }
      >
        <div className="field">
          <label className="label" htmlFor="versions-changelog">
            变更说明
          </label>
          <textarea
            className="textarea"
            id="versions-changelog"
            rows={4}
            value={changelog}
            onChange={(event) => setChangelog(event.target.value)}
            placeholder="说明本次变更内容，便于团队成员回溯"
          />
        </div>
        <InfoBanner>
          发布后会生成一份新的版本快照并设为当前版本，历史版本继续保留，可用于回滚。
        </InfoBanner>
      </Modal>
    </>
  )
}
