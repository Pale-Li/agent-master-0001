import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Eye,
  FileText,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  TestTube,
  Trash2,
} from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { Pagination } from '@/components/dawn/Pagination'
import { EmptyState } from '@/components/dawn/EmptyState'
import { Modal } from '@/components/dawn/Modal'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { knowledgeService, type KnowledgeBaseRead } from '@/services/knowledge'
import { StatusBadge, firstChar, formatDateTime } from './shared'

const PAGE_SIZE = 8

const EMBEDDING_OPTIONS = ['text-embedding-3-small', 'text-embedding-3-large', 'text-embedding-ada-002']

const STATUS_FILTERS = [
  { value: 'all', label: '全部' },
  { value: 'ready', label: '就绪' },
  { value: 'indexing', label: '索引中' },
  { value: 'empty', label: '空' },
]

export default function KnowledgeList() {
  const navigate = useNavigate()
  const toast = useToast()
  const { hasPermission } = useAuth()

  const [kbs, setKbs] = useState<KnowledgeBaseRead[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)

  const [deleteTarget, setDeleteTarget] = useState<KnowledgeBaseRead | null>(null)
  const [deleting, setDeleting] = useState(false)

  const [editTarget, setEditTarget] = useState<KnowledgeBaseRead | null>(null)
  const [editForm, setEditForm] = useState({ name: '', description: '', embedding_model: '' })
  const [saving, setSaving] = useState(false)

  const canCreate = hasPermission('knowledge:create')
  const canUpdate = hasPermission('knowledge:update')
  const canDelete = hasPermission('knowledge:delete')
  const canTest = hasPermission('knowledge:test')

  useEffect(() => {
    setPage(1)
  }, [search])

  useEffect(() => {
    void loadKbs()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, search])

  async function loadKbs() {
    try {
      setLoading(true)
      const res = await knowledgeService.getKnowledgeBases({
        page,
        page_size: PAGE_SIZE,
        keyword: search.trim() || undefined,
      })
      setKbs(res.items)
      setTotal(res.total)
    } catch (error) {
      console.error('加载知识库列表失败:', error)
      toast('加载知识库列表失败', 'warn')
    } finally {
      setLoading(false)
    }
  }

  function openEdit(kb: KnowledgeBaseRead) {
    setEditTarget(kb)
    setEditForm({
      name: kb.name,
      description: kb.description ?? '',
      embedding_model: kb.embedding_model,
    })
  }

  async function handleSaveEdit() {
    if (!editTarget) return
    if (!editForm.name.trim()) {
      toast('知识库名称不能为空', 'warn')
      return
    }
    try {
      setSaving(true)
      await knowledgeService.updateKnowledgeBase(editTarget.id, {
        name: editForm.name.trim(),
        description: editForm.description,
        embedding_model: editForm.embedding_model,
      })
      toast('知识库已更新')
      setEditTarget(null)
      await loadKbs()
    } catch (error) {
      console.error('更新知识库失败:', error)
      toast('更新知识库失败', 'warn')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return
    try {
      setDeleting(true)
      await knowledgeService.deleteKnowledgeBase(deleteTarget.id)
      toast('知识库已删除')
      setDeleteTarget(null)
      if (kbs.length === 1 && page > 1) {
        setPage(page - 1)
      } else {
        await loadKbs()
      }
    } catch (error) {
      console.error('删除知识库失败:', error)
      toast('删除知识库失败', 'warn')
    } finally {
      setDeleting(false)
    }
  }

  const visibleKbs = statusFilter === 'all' ? kbs : kbs.filter((kb) => kb.status === statusFilter)
  const docSum = kbs.reduce((sum, kb) => sum + kb.document_count, 0)
  const segmentSum = kbs.reduce((sum, kb) => sum + kb.segment_count, 0)

  return (
    <>
      <PageHeader
        title="知识库"
        sub="管理知识库、文档、分段策略与检索配置，为 Agent 提供可追溯的 RAG 知识来源。"
        actions={
          canCreate ? (
            <button className="btn btn-primary" type="button" onClick={() => navigate('/knowledge/create')}>
              <Plus className="icon" aria-hidden="true" />
              <span>新建知识库</span>
            </button>
          ) : null
        }
      />

      <Panel
        title="全部知识库"
        sub={`共 ${total} 个知识库，当前页累计 ${docSum} 个文档、${segmentSum} 个分段`}
        tools={
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            onClick={() => {
              void loadKbs()
              toast('知识库列表已刷新')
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
                placeholder="搜索知识库名称或描述"
                aria-label="搜索知识库"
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
            <span className="hint">文档类型支持 PDF、DOC、DOCX、TXT、MD、HTML、CSV、XLS、XLSX</span>
          </div>
        </div>
      </Panel>

      {loading ? (
        <div className="empty-state">
          <Loader2 className="icon icon-lg" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
          <strong>正在加载知识库…</strong>
        </div>
      ) : visibleKbs.length === 0 ? (
        <EmptyState
          title={search || statusFilter !== 'all' ? '没有匹配的知识库' : '暂无知识库'}
          description={
            search || statusFilter !== 'all'
              ? '调整搜索关键词或状态筛选后重试。'
              : '创建第一个知识库，上传文档后即可为 Agent 提供 RAG 知识。'
          }
          action={
            canCreate ? (
              <button className="btn btn-primary btn-sm" type="button" onClick={() => navigate('/knowledge/create')}>
                <Plus className="icon" aria-hidden="true" />
                <span>新建知识库</span>
              </button>
            ) : null
          }
        />
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>知识库</th>
                <th>向量模型</th>
                <th>文档数</th>
                <th>分段数</th>
                <th>状态</th>
                <th>更新时间</th>
                <th className="actions-cell">操作</th>
              </tr>
            </thead>
            <tbody>
              {visibleKbs.map((kb) => (
                <tr key={kb.id}>
                  <td>
                    <div className="cell-title">
                      <span className="cell-avatar">{firstChar(kb.name)}</span>
                      <div>
                        <Link className="cell-main" to={`/knowledge/${kb.id}`}>
                          {kb.name}
                        </Link>
                        <div className="cell-sub">{kb.description || '未填写描述'}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span className="hint">{kb.embedding_model}</span>
                  </td>
                  <td>{kb.document_count}</td>
                  <td>{kb.segment_count.toLocaleString()}</td>
                  <td>
                    <StatusBadge status={kb.status} />
                  </td>
                  <td>
                    <span className="hint">{formatDateTime(kb.updated_at)}</span>
                  </td>
                  <td className="actions-cell">
                    <div className="row-actions">
                      <Link className="icon-btn" to={`/knowledge/${kb.id}/documents`} title="文档管理">
                        <FileText className="icon" aria-hidden="true" />
                      </Link>
                      <Link className="icon-btn" to={`/knowledge/${kb.id}/segments`} title="分段管理">
                        <Layers className="icon" aria-hidden="true" />
                      </Link>
                      {canTest ? (
                        <Link className="icon-btn" to={`/knowledge/${kb.id}/test`} title="检索测试">
                          <TestTube className="icon" aria-hidden="true" />
                        </Link>
                      ) : null}
                      <Link className="icon-btn" to={`/knowledge/${kb.id}`} title="查看详情">
                        <Eye className="icon" aria-hidden="true" />
                      </Link>
                      {canUpdate ? (
                        <button className="icon-btn" type="button" title="编辑" onClick={() => openEdit(kb)}>
                          <Pencil className="icon" aria-hidden="true" />
                        </button>
                      ) : null}
                      {canDelete ? (
                        <button
                          className="icon-btn danger"
                          type="button"
                          title="删除"
                          onClick={() => setDeleteTarget(kb)}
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
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="编辑知识库"
        sub="修改基本信息与向量模型，分段与检索配置可在详情页修改"
        footer={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => setEditTarget(null)}>
              取消
            </button>
            <button className="btn btn-primary" type="button" disabled={saving} onClick={() => void handleSaveEdit()}>
              {saving ? (
                <Loader2 className="icon" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
              ) : null}
              <span>{saving ? '保存中…' : '保存修改'}</span>
            </button>
          </>
        }
      >
        <div className="field">
          <label className="label" htmlFor="kb-edit-name">
            知识库名称<span className="req">*</span>
          </label>
          <input
            className="input"
            id="kb-edit-name"
            type="text"
            value={editForm.name}
            onChange={(event) => setEditForm((prev) => ({ ...prev, name: event.target.value }))}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="kb-edit-embed">
            向量模型
          </label>
          <select
            className="select"
            id="kb-edit-embed"
            value={editForm.embedding_model}
            onChange={(event) => setEditForm((prev) => ({ ...prev, embedding_model: event.target.value }))}
          >
            {EMBEDDING_OPTIONS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
            {editForm.embedding_model && !EMBEDDING_OPTIONS.includes(editForm.embedding_model) ? (
              <option value={editForm.embedding_model}>{editForm.embedding_model}</option>
            ) : null}
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor="kb-edit-desc">
            描述
          </label>
          <textarea
            className="textarea"
            id="kb-edit-desc"
            rows={2}
            value={editForm.description}
            onChange={(event) => setEditForm((prev) => ({ ...prev, description: event.target.value }))}
          />
        </div>
      </Modal>

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="删除知识库？"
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
          删除知识库会同时删除其下全部文档与分段，且不可恢复。当前目标：
          <strong>{deleteTarget?.name}</strong>。
        </InfoBanner>
      </Modal>
    </>
  )
}
