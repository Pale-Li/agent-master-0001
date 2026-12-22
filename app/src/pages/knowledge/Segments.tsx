import { useEffect, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { FileText, Layers, Loader2, Pencil, Search, Trash2 } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { Pagination } from '@/components/dawn/Pagination'
import { EmptyState } from '@/components/dawn/EmptyState'
import { Modal } from '@/components/dawn/Modal'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { knowledgeService } from '@/services/knowledge'
import type { DocumentRead, KnowledgeBaseRead, SegmentRead } from '@/services/knowledge'

const PAGE_SIZE = 8

export default function KnowledgeSegments() {
  const { id } = useParams<{ id: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const toast = useToast()
  const { hasPermission } = useAuth()
  const kbId = Number(id)
  const canUpdate = hasPermission('knowledge:update')
  const canDelete = hasPermission('knowledge:delete')

  const [kb, setKb] = useState<KnowledgeBaseRead | null>(null)
  const [documents, setDocuments] = useState<DocumentRead[]>([])
  const [segments, setSegments] = useState<SegmentRead[]>([])
  const [loading, setLoading] = useState(true)
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [docFilter, setDocFilter] = useState(searchParams.get('document_id') || 'all')

  const [editTarget, setEditTarget] = useState<SegmentRead | null>(null)
  const [editContent, setEditContent] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<SegmentRead | null>(null)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    if (!Number.isFinite(kbId)) return
    void knowledgeService
      .getKnowledgeBase(kbId)
      .then(setKb)
      .catch((error) => console.error('加载知识库失败:', error))
    void knowledgeService
      .getDocuments(kbId, { page: 1, page_size: 100 })
      .then((res) => setDocuments(res.items))
      .catch((error) => console.error('加载文档列表失败:', error))
  }, [kbId])

  useEffect(() => {
    if (!Number.isFinite(kbId)) return
    void loadSegments()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kbId, page, docFilter])

  async function loadSegments() {
    try {
      setLoading(true)
      const params: { page: number; page_size: number; document_id?: number } = {
        page,
        page_size: PAGE_SIZE,
      }
      if (docFilter !== 'all') params.document_id = Number(docFilter)
      const res = await knowledgeService.getSegments(kbId, params)
      setSegments(res.items)
      setTotal(res.total)
    } catch (error) {
      console.error('加载分段失败:', error)
      toast('加载分段失败', 'warn')
    } finally {
      setLoading(false)
    }
  }

  function handleDocFilterChange(value: string) {
    setDocFilter(value)
    setPage(1)
    if (value === 'all') {
      setSearchParams({})
    } else {
      setSearchParams({ document_id: value })
    }
  }

  function openEdit(segment: SegmentRead) {
    setEditTarget(segment)
    setEditContent(segment.content)
  }

  async function handleSave() {
    if (!editTarget) return
    if (!editContent.trim()) {
      toast('分段内容不能为空', 'warn')
      return
    }
    try {
      setSaving(true)
      await knowledgeService.updateSegment(kbId, editTarget.id, { content: editContent })
      toast('分段内容已更新')
      setEditTarget(null)
      await loadSegments()
    } catch (error) {
      console.error('更新分段失败:', error)
      toast('更新分段失败', 'warn')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return
    try {
      setDeleting(true)
      await knowledgeService.deleteSegment(kbId, deleteTarget.id)
      toast("分段已删除")
      setDeleteTarget(null)
      await loadSegments()
    } catch (error) {
      console.error("删除分段失败:", error)
      toast("删除分段失败", "warn")
    } finally {
      setDeleting(false)
    }
  }

  const documentNames = new Map(documents.map((doc) => [doc.id, doc.file_name]))
  const visibleSegments = search.trim()
    ? segments.filter((segment) => segment.content.toLowerCase().includes(search.trim().toLowerCase()))
    : segments

  return (
    <>
      <Link className="back-link" to={`/knowledge/${kbId}`}>
        <span aria-hidden="true">←</span>
        <span>返回知识库详情</span>
      </Link>
      <PageHeader
        title="分段管理"
        sub={`${kb?.name ?? '知识库'} 的文档分段，可查看命中情况与编辑正文。`}
        actions={
          <>
            <Link className="btn btn-ghost" to={`/knowledge/${kbId}/documents`}>
              <FileText className="icon" aria-hidden="true" />
              <span>文档管理</span>
            </Link>
            <Link className="btn btn-ghost" to="/knowledge">
              <Layers className="icon" aria-hidden="true" />
              <span>返回列表</span>
            </Link>
          </>
        }
      />

      <Panel flush className="mb-14">
        <div className="panel-body pt-16">
          <div className="toolbar">
            <div className="toolbar-left">
              <select
                className="select"
                aria-label="按文档筛选"
                value={docFilter}
                onChange={(event) => handleDocFilterChange(event.target.value)}
              >
                <option value="all">全部文档</option>
                {documents.map((doc) => (
                  <option key={doc.id} value={String(doc.id)}>
                    {doc.file_name}
                  </option>
                ))}
              </select>
              <label className="search-field">
                <Search className="icon" aria-hidden="true" />
                <input
                  type="search"
                  placeholder="搜索当前页分段内容"
                  aria-label="搜索分段"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </label>
            </div>
            <div className="toolbar-right">
              <span className="hint">
                共 {total} 个分段{search.trim() ? `，当前页匹配 ${visibleSegments.length} 个` : ''}
              </span>
            </div>
          </div>
        </div>
      </Panel>

      {loading ? (
        <div className="empty-state">
          <Loader2 className="icon icon-lg" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
          <strong>正在加载分段…</strong>
        </div>
      ) : visibleSegments.length === 0 ? (
        <EmptyState
          title={search.trim() ? '没有匹配的分段' : '暂无分段数据'}
          description={
            search.trim()
              ? '分段搜索仅针对当前页内容，可调整关键词或切换分页。'
              : '上传文档并完成处理后会在此展示分段。'
          }
        />
      ) : (
        <div className="segment-list">
          {visibleSegments.map((segment) => (
            <article className="segment-card" key={segment.id}>
              <div className="segment-index">#{String(segment.position).padStart(2, '0')}</div>
              <div>
                <p className="segment-content">{segment.content}</p>
                <div className="segment-meta">
                  <span className="inline">
                    <FileText className="icon icon-sm" aria-hidden="true" />
                    {documentNames.get(segment.document_id) ?? `文档 #${segment.document_id}`}
                  </span>
                  <span>字数 {segment.word_count}</span>
                  <span>Token {segment.token_count}</span>
                  <span>命中 {segment.hit_count} 次</span>
                </div>
              </div>
              {canUpdate || canDelete ? (
                <div className="row-actions">
                  {canUpdate ? (
                    <button
                      className="icon-btn"
                      type="button"
                      title="编辑分段"
                      onClick={() => openEdit(segment)}
                    >
                      <Pencil className="icon" aria-hidden="true" />
                    </button>
                  ) : null}
                  {canDelete ? (
                    <button
                      className="icon-btn danger"
                      type="button"
                      title="删除分段"
                      aria-label={`删除分段 ${segment.id}`}
                      onClick={() => setDeleteTarget(segment)}
                    >
                      <Trash2 className="icon" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              ) : null}
            </article>
          ))}
        </div>
      )}

      <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />

      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title="编辑分段"
        sub="分段内容更新后会重新写入检索索引"
        wide
        footer={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => setEditTarget(null)}>
              取消
            </button>
            <button className="btn btn-primary" type="button" disabled={saving} onClick={() => void handleSave()}>
              {saving ? (
                <Loader2 className="icon" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
              ) : null}
              <span>{saving ? '保存中…' : '保存分段'}</span>
            </button>
          </>
        }
      >
        <div className="field">
          <label className="label" htmlFor="seg-content">
            分段正文
          </label>
          <textarea
            className="textarea"
            id="seg-content"
            rows={8}
            value={editContent}
            onChange={(event) => setEditContent(event.target.value)}
          />
          <p className="hint">
            当前字数 {editContent.length}，原分段 Token 数 {editTarget?.token_count ?? 0}
          </p>
        </div>
      </Modal>
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="删除分段？"
        sub={deleteTarget ? `即将删除分段 #${deleteTarget.id}，删除后不可恢复。` : undefined}
        footer={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => setDeleteTarget(null)} disabled={deleting}>
              取消
            </button>
            <button className="btn btn-warn" type="button" onClick={() => void handleDelete()} disabled={deleting}>
              {deleting ? "删除中…" : "确认删除"}
            </button>
          </>
        }
      >
        <p className="muted">删除分段会同步更新知识库的分段总数，正在被检索引用的内容请谨慎操作。</p>
      </Modal>

    </>
  )
}
