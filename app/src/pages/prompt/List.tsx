import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { History, Pencil, Plus, RefreshCw, Search, Trash2, Upload } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Pagination } from '@/components/dawn/Pagination'
import { EmptyState } from '@/components/dawn/EmptyState'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { Modal } from '@/components/dawn/Modal'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { promptService } from '@/services/prompt'
import type { PromptRead } from '@/services/prompt'

const PAGE_SIZE = 8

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

export default function PromptList() {
  const navigate = useNavigate()
  const toast = useToast()
  const { hasPermission } = useAuth()

  const [prompts, setPrompts] = useState<PromptRead[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [deleteTarget, setDeleteTarget] = useState<PromptRead | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [publishTarget, setPublishTarget] = useState<PromptRead | null>(null)
  const [changelog, setChangelog] = useState('')
  const [publishing, setPublishing] = useState(false)

  const canCreate = hasPermission('prompt:create')
  const canUpdate = hasPermission('prompt:update')
  const canDelete = hasPermission('prompt:delete')
  const canPublish = hasPermission('prompt:publish')

  const loadPrompts = useCallback(async () => {
    try {
      setLoading(true)
      const res = await promptService.getPrompts({
        page,
        page_size: PAGE_SIZE,
        keyword: search.trim() || undefined,
      })
      setPrompts(res.items)
      setTotal(res.total)
    } catch (error) {
      console.error('加载 Prompt 列表失败:', error)
      toast('加载 Prompt 列表失败，请稍后重试', 'warn')
    } finally {
      setLoading(false)
    }
  }, [page, search, toast])

  useEffect(() => {
    void loadPrompts()
  }, [loadPrompts])

  const handleDelete = async () => {
    if (!deleteTarget) return
    try {
      setDeleting(true)
      await promptService.deletePrompt(deleteTarget.id)
      toast('Prompt 已删除')
      setDeleteTarget(null)
      await loadPrompts()
    } catch (error) {
      console.error('删除 Prompt 失败:', error)
      toast('删除 Prompt 失败，请稍后重试', 'warn')
    } finally {
      setDeleting(false)
    }
  }

  const handlePublish = async () => {
    if (!publishTarget) return
    try {
      setPublishing(true)
      await promptService.publishPrompt(publishTarget.id, changelog.trim() || undefined)
      toast('Prompt 已发布新版本')
      setPublishTarget(null)
      setChangelog('')
      await loadPrompts()
    } catch (error) {
      console.error('发布 Prompt 失败:', error)
      toast('发布 Prompt 失败，请稍后重试', 'warn')
    } finally {
      setPublishing(false)
    }
  }

  const filteredPrompts = prompts.filter(
    (prompt) => statusFilter === 'all' || prompt.status === statusFilter,
  )
  const publishedCount = prompts.filter((prompt) => prompt.status === 'published').length

  return (
    <>
      <PageHeader
        title="Prompt 管理"
        sub="管理提示词模板、变量定义与版本发布，沉淀可复用的业务 Prompt。"
        actions={
          canCreate ? (
            <button className="btn btn-primary" type="button" onClick={() => navigate('/prompts/create')}>
              <Plus className="icon" aria-hidden="true" />
              <span>新建 Prompt</span>
            </button>
          ) : undefined
        }
      />

      <section className="panel">
        <div className="panel-head">
          <div>
            <h3 className="panel-title">Prompt 模板</h3>
            <p className="panel-sub">
              共 {total} 个 Prompt，本页 {publishedCount} 个已发布
            </p>
          </div>
          <div className="panel-tools">
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              onClick={() => {
                void loadPrompts()
                toast('Prompt 列表已刷新')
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
                  placeholder="搜索 Prompt 名称或描述"
                  aria-label="搜索 Prompt"
                />
              </label>
              <div className="segmented">
                {[
                  ['all', '全部'],
                  ['published', '已发布'],
                  ['draft', '草稿'],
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
              <span className="hint">支持按名称或描述搜索</span>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="panel-body muted">加载中...</div>
        ) : filteredPrompts.length === 0 ? (
          <EmptyState
            title="暂无 Prompt"
            description={
              search || statusFilter !== 'all'
                ? '没有符合筛选条件的 Prompt，试试调整条件。'
                : '创建一个 Prompt 模板，沉淀可复用的提示词。'
            }
            action={
              canCreate ? (
                <button className="btn btn-primary" type="button" onClick={() => navigate('/prompts/create')}>
                  <Plus className="icon" aria-hidden="true" />
                  <span>新建 Prompt</span>
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Prompt</th>
                  <th>分类</th>
                  <th>标签</th>
                  <th>变量数</th>
                  <th>版本</th>
                  <th>状态</th>
                  <th>创建人</th>
                  <th className="actions-cell">操作</th>
                </tr>
              </thead>
              <tbody>
                {filteredPrompts.map((prompt) => {
                  const status = STATUS_META[prompt.status] ?? {
                    label: prompt.status,
                    badge: 'badge--slate',
                  }
                  return (
                    <tr key={prompt.id}>
                      <td>
                        <div className="cell-title">
                          <span className="cell-avatar">{prompt.name.charAt(0)}</span>
                          <div>
                            <button
                              className="cell-main"
                              type="button"
                              style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }}
                              onClick={() => navigate(`/prompts/${prompt.id}/versions`)}
                            >
                              {prompt.name}
                            </button>
                            <div className="cell-sub">{prompt.description ?? '—'}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="chip chip--slate">
                          {CATEGORY_LABELS[prompt.category] ?? prompt.category}
                        </span>
                      </td>
                      <td>
                        <div className="inline flex-wrap gap-4">
                          {prompt.tags.length === 0 ? (
                            <span className="muted">—</span>
                          ) : (
                            prompt.tags.slice(0, 4).map((tag) => (
                              <span key={tag} className="tag">
                                {tag}
                              </span>
                            ))
                          )}
                        </div>
                      </td>
                      <td>{prompt.variables.length}</td>
                      <td>
                        <span className="code">{prompt.version}</span>
                      </td>
                      <td>
                        <span className={`badge ${status.badge}`}>{status.label}</span>
                      </td>
                      <td>
                        <span className="hint">{prompt.created_by ?? '—'}</span>
                      </td>
                      <td className="actions-cell">
                        <div className="row-actions">
                          <button
                            className="icon-btn"
                            type="button"
                            title="版本历史"
                            aria-label={`查看 ${prompt.name} 版本`}
                            onClick={() => navigate(`/prompts/${prompt.id}/versions`)}
                          >
                            <History className="icon" aria-hidden="true" />
                          </button>
                          {canUpdate ? (
                            <button
                              className="icon-btn"
                              type="button"
                              title="编辑"
                              aria-label={`编辑 ${prompt.name}`}
                              onClick={() => navigate(`/prompts/${prompt.id}/edit`)}
                            >
                              <Pencil className="icon" aria-hidden="true" />
                            </button>
                          ) : null}
                          {canPublish ? (
                            <button
                              className="icon-btn"
                              type="button"
                              title="发布新版本"
                              aria-label={`发布 ${prompt.name}`}
                              onClick={() => {
                                setPublishTarget(prompt)
                                setChangelog('')
                              }}
                            >
                              <Upload className="icon" aria-hidden="true" />
                            </button>
                          ) : null}
                          {canDelete ? (
                            <button
                              className="icon-btn danger"
                              type="button"
                              title="删除"
                              aria-label={`删除 ${prompt.name}`}
                              onClick={() => setDeleteTarget(prompt)}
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
        open={Boolean(publishTarget)}
        onClose={() => setPublishTarget(null)}
        title="发布 Prompt 新版本"
        sub={`即将发布「${publishTarget?.name ?? ''}」，发布后会生成新的版本快照。`}
        footer={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => setPublishTarget(null)}>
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
          <label className="label" htmlFor="publish-changelog">
            变更说明
          </label>
          <textarea
            className="textarea"
            id="publish-changelog"
            rows={4}
            value={changelog}
            onChange={(event) => setChangelog(event.target.value)}
            placeholder="说明本次变更内容，便于团队成员回溯"
          />
        </div>
        <InfoBanner>
          发布后会生成一份新的版本快照并更新 Prompt 的当前版本号，历史版本继续保留，可用于回滚。
        </InfoBanner>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="删除 Prompt？"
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
        <InfoBanner tone="warn">删除 Prompt 会同时删除全部历史版本快照，且不可恢复。</InfoBanner>
      </Modal>
    </>
  )
}
