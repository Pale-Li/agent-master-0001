import { useEffect, useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  FolderOpen,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { Pagination } from '@/components/dawn/Pagination'
import { EmptyState } from '@/components/dawn/EmptyState'
import { Modal } from '@/components/dawn/Modal'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { knowledgeService } from '@/services/knowledge'
import type { DocumentRead, KnowledgeBaseRead } from '@/services/knowledge'
import { StatusBadge, fileBadge, formatDateTime } from './shared'

const PAGE_SIZE = 8
const ACCEPT = '.pdf,.doc,.docx,.md,.txt,.html,.csv,.xls,.xlsx'

const STATUS_FILTERS = [
  { value: 'all', label: '全部' },
  { value: 'completed', label: '已完成' },
  { value: 'processing', label: '处理中' },
  { value: 'failed', label: '处理失败' },
]

export default function KnowledgeDocuments() {
  const { id } = useParams<{ id: string }>()
  const toast = useToast()
  const { hasPermission } = useAuth()
  const kbId = Number(id)

  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [kb, setKb] = useState<KnowledgeBaseRead | null>(null)
  const [documents, setDocuments] = useState<DocumentRead[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [uploading, setUploading] = useState(false)
  const [dragging, setDragging] = useState(false)

  const [deleteTarget, setDeleteTarget] = useState<DocumentRead | null>(null)
  const [deleting, setDeleting] = useState(false)

  const canUpload = hasPermission('knowledge:upload')
  const canDelete = hasPermission('knowledge:delete')

  useEffect(() => {
    setPage(1)
  }, [search])

  useEffect(() => {
    if (!Number.isFinite(kbId)) return
    void loadData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kbId, page, search])

  async function loadData() {
    try {
      setLoading(true)
      const [kbData, docsData] = await Promise.all([
        knowledgeService.getKnowledgeBase(kbId),
        knowledgeService.getDocuments(kbId, {
          page,
          page_size: PAGE_SIZE,
          keyword: search.trim() || undefined,
        }),
      ])
      setKb(kbData)
      setDocuments(docsData.items)
      setTotal(docsData.total)
    } catch (error) {
      console.error('加载文档失败:', error)
      toast('加载文档失败', 'warn')
    } finally {
      setLoading(false)
    }
  }

  async function uploadFiles(files: File[]) {
    if (files.length === 0) return
    try {
      setUploading(true)
      for (const file of files) {
        await knowledgeService.uploadDocument(kbId, file)
      }
      toast(`已上传 ${files.length} 个文档`)
      await loadData()
    } catch (error) {
      console.error('上传文档失败:', error)
      toast('上传文档失败', 'warn')
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files
    if (!files) return
    void uploadFiles(Array.from(files))
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    if (!canUpload) return
    const files = Array.from(event.dataTransfer.files)
    void uploadFiles(files)
  }

  async function handleRetry(doc: DocumentRead) {
    try {
      await knowledgeService.retryDocument(kbId, doc.id)
      toast('已提交重试')
      await loadData()
    } catch (error) {
      console.error('重试文档失败:', error)
      toast('重试文档失败', 'warn')
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return
    try {
      setDeleting(true)
      await knowledgeService.deleteDocument(kbId, deleteTarget.id)
      toast('文档已删除')
      setDeleteTarget(null)
      if (documents.length === 1 && page > 1) {
        setPage(page - 1)
      } else {
        await loadData()
      }
    } catch (error) {
      console.error('删除文档失败:', error)
      toast('删除文档失败', 'warn')
    } finally {
      setDeleting(false)
    }
  }

  const visibleDocs = statusFilter === 'all' ? documents : documents.filter((doc) => doc.status === statusFilter)

  return (
    <>
      <Link className="back-link" to={`/knowledge/${kbId}`}>
        <span aria-hidden="true">←</span>
        <span>返回知识库详情</span>
      </Link>
      <PageHeader
        title="文档管理"
        sub={`${kb?.name ?? '知识库'} 的文档上传与处理状态。支持 PDF、DOC、DOCX、TXT、MD、HTML、CSV、XLS、XLSX。`}
        actions={
          <>
            <Link className="btn btn-ghost" to={`/knowledge/${kbId}/segments`}>
              <Layers className="icon" aria-hidden="true" />
              <span>返回分段管理</span>
            </Link>
            {canUpload ? (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={ACCEPT}
                  style={{ display: 'none' }}
                  onChange={handleFileChange}
                />
                <button
                  className="btn btn-primary"
                  type="button"
                  disabled={uploading}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {uploading ? (
                    <Loader2 className="icon" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
                  ) : (
                    <Upload className="icon" aria-hidden="true" />
                  )}
                  <span>{uploading ? '上传中…' : '上传文档'}</span>
                </button>
              </>
            ) : null}
          </>
        }
      />

      <Panel title="文档列表" sub={`共 ${total} 个文档`} flush>
        <div className="panel-body mb-14">
          <div
            className="upload-zone"
            onDragOver={(event) => {
              event.preventDefault()
              if (canUpload) setDragging(true)
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
            style={dragging ? { borderColor: 'var(--cyan)', background: 'var(--azure-wash)' } : undefined}
          >
            <span className="upload-icon">
              <Upload className="icon icon-lg" aria-hidden="true" />
            </span>
            <div className="upload-copy">
              <strong>拖拽文件到此处，或点击右侧按钮选择文件</strong>
              <span>支持 PDF、DOC、DOCX、TXT、MD、HTML、CSV、XLS、XLSX；上传后自动进入解析与分段流程</span>
            </div>
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              disabled={!canUpload || uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              <FolderOpen className="icon" aria-hidden="true" />
              <span>{uploading ? '上传中…' : '选择文件'}</span>
            </button>
          </div>

          <div className="toolbar">
            <div className="toolbar-left">
              <label className="search-field">
                <Search className="icon" aria-hidden="true" />
                <input
                  type="search"
                  placeholder="搜索文件名"
                  aria-label="搜索文档"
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
              <span className="hint">失败文档可点击重试按钮重新处理</span>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="panel-body">
            <div className="empty-state">
              <Loader2 className="icon icon-lg" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
              <strong>正在加载文档…</strong>
            </div>
          </div>
        ) : visibleDocs.length === 0 ? (
          <div className="panel-body">
            <EmptyState
              title={search || statusFilter !== 'all' ? '没有匹配的文档' : '暂无文档'}
              description={
                search || statusFilter !== 'all'
                  ? '调整搜索关键词或状态筛选后重试。'
                  : '拖拽或选择文件上传，上传后将自动解析并分段。'
              }
            />
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>文件</th>
                  <th>类型</th>
                  <th>大小</th>
                  <th>处理状态</th>
                  <th>分段数</th>
                  <th>上传者</th>
                  <th className="actions-cell">操作</th>
                </tr>
              </thead>
              <tbody>
                {visibleDocs.map((doc) => (
                  <tr key={doc.id}>
                    <td>
                      <div className="cell-title">
                        <span className="cell-avatar teal">{fileBadge(doc.file_type)}</span>
                        <div>
                          <Link
                            className="cell-main"
                            to={`/knowledge/${kbId}/segments?document_id=${doc.id}`}
                          >
                            {doc.file_name}
                          </Link>
                          <div className="cell-sub">
                            上传于 {formatDateTime(doc.uploaded_at)}
                            {doc.error_message ? ` · ${doc.error_message}` : ''}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="chip chip--slate">{doc.file_type.toUpperCase()}</span>
                    </td>
                    <td>{doc.file_size || '-'}</td>
                    <td>
                      <StatusBadge status={doc.status} />
                    </td>
                    <td>{doc.segment_count}</td>
                    <td>{doc.uploaded_by || '-'}</td>
                    <td className="actions-cell">
                      <div className="row-actions">
                        <Link
                          className="icon-btn"
                          to={`/knowledge/${kbId}/segments?document_id=${doc.id}`}
                          title="查看分段"
                        >
                          <Layers className="icon" aria-hidden="true" />
                        </Link>
                        {doc.status === 'failed' && canUpload ? (
                          <button
                            className="icon-btn"
                            type="button"
                            title="重试处理"
                            onClick={() => void handleRetry(doc)}
                          >
                            <RefreshCw className="icon" aria-hidden="true" />
                          </button>
                        ) : null}
                        {canDelete ? (
                          <button
                            className="icon-btn danger"
                            type="button"
                            title="删除文档"
                            onClick={() => setDeleteTarget(doc)}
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
      </Panel>

      <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="删除文档？"
        sub="删除后不可恢复"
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
          删除文档会同时删除该文档的所有分段，并更新知识库文档与分段计数。当前目标：
          <strong>{deleteTarget?.file_name}</strong>。
        </InfoBanner>
      </Modal>
    </>
  )
}
