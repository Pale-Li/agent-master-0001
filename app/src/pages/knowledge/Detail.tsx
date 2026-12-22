import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ChevronRight,
  FileText,
  Layers,
  Loader2,
  Pencil,
  Search,
  Trash2,
  Upload,
} from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { EmptyState } from '@/components/dawn/EmptyState'
import { Modal } from '@/components/dawn/Modal'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { knowledgeService } from '@/services/knowledge'
import type { DocumentRead, KnowledgeBaseConfig, KnowledgeBaseRead } from '@/services/knowledge'
import {
  StatusBadge,
  chunkMethodLabel,
  formatDateTime,
  retrievalLabel,
} from './shared'

const EMBEDDING_OPTIONS = ['text-embedding-3-small', 'text-embedding-3-large', 'text-embedding-ada-002']
const ACCEPT = '.pdf,.doc,.docx,.md,.txt,.html,.csv,.xls,.xlsx'

export default function KnowledgeDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const toast = useToast()
  const { hasPermission } = useAuth()
  const kbId = Number(id)

  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [kb, setKb] = useState<KnowledgeBaseRead | null>(null)
  const [loading, setLoading] = useState(true)
  const [documents, setDocuments] = useState<DocumentRead[]>([])
  const [docTotal, setDocTotal] = useState(0)
  const [uploading, setUploading] = useState(false)

  const [configOpen, setConfigOpen] = useState(false)
  const [configForm, setConfigForm] = useState<KnowledgeBaseConfig>({})
  const [configSaving, setConfigSaving] = useState(false)

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const canUpdate = hasPermission('knowledge:update')
  const canDelete = hasPermission('knowledge:delete')
  const canUpload = hasPermission('knowledge:upload')
  const canTest = hasPermission('knowledge:test')

  useEffect(() => {
    if (!Number.isFinite(kbId)) return
    void loadKb()
    void loadDocuments()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kbId])

  function applyKb(data: KnowledgeBaseRead) {
    setKb(data)
    setConfigForm({
      embedding_model: data.embedding_model,
      chunk_method: data.chunk_method,
      chunk_size: data.chunk_size,
      chunk_overlap: data.chunk_overlap,
      retrieval_strategy: data.retrieval_strategy,
      top_k: data.top_k,
      similarity_threshold: data.similarity_threshold,
    })
  }

  async function loadKb() {
    try {
      setLoading(true)
      const data = await knowledgeService.getKnowledgeBase(kbId)
      applyKb(data)
    } catch (error) {
      console.error('加载知识库失败:', error)
      toast('加载知识库失败', 'warn')
    } finally {
      setLoading(false)
    }
  }

  async function loadDocuments() {
    try {
      const res = await knowledgeService.getDocuments(kbId, { page: 1, page_size: 5 })
      setDocuments(res.items)
      setDocTotal(res.total)
    } catch (error) {
      console.error('加载文档失败:', error)
    }
  }

  async function handleUpload(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files
    if (!files || files.length === 0) return
    try {
      setUploading(true)
      for (const file of Array.from(files)) {
        await knowledgeService.uploadDocument(kbId, file)
      }
      toast(`已上传 ${files.length} 个文档`)
      await Promise.all([loadDocuments(), loadKb()])
    } catch (error) {
      console.error('上传文档失败:', error)
      toast('上传文档失败', 'warn')
    } finally {
      setUploading(false)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  function setConfig<K extends keyof KnowledgeBaseConfig>(key: K, value: KnowledgeBaseConfig[K]) {
    setConfigForm((prev) => ({ ...prev, [key]: value }))
  }

  async function handleSaveConfig() {
    try {
      setConfigSaving(true)
      const updated = await knowledgeService.updateKnowledgeBaseConfig(kbId, configForm)
      applyKb(updated)
      setConfigOpen(false)
      toast('知识库配置已更新')
    } catch (error) {
      console.error('保存配置失败:', error)
      toast('保存配置失败', 'warn')
    } finally {
      setConfigSaving(false)
    }
  }

  async function handleDelete() {
    try {
      setDeleting(true)
      await knowledgeService.deleteKnowledgeBase(kbId)
      toast('知识库已删除')
      navigate('/knowledge')
    } catch (error) {
      console.error('删除知识库失败:', error)
      toast('删除知识库失败', 'warn')
    } finally {
      setDeleting(false)
    }
  }

  if (loading && !kb) {
    return (
      <div className="empty-state">
        <Loader2 className="icon icon-lg" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
        <strong>正在加载知识库…</strong>
      </div>
    )
  }

  if (!kb) {
    return (
      <EmptyState
        title="知识库不存在"
        description="该知识库可能已被删除，或当前账号无权访问。"
        action={
          <Link className="btn btn-ghost btn-sm" to="/knowledge">
            返回知识库列表
          </Link>
        }
      />
    )
  }

  return (
    <>
      <Link className="back-link" to="/knowledge">
        <span aria-hidden="true">←</span>
        <span>返回知识库</span>
      </Link>
      <PageHeader
        title={kb.name}
        sub={
          <span className="inline">
            <StatusBadge status={kb.status} /> <span className="muted">{kb.description || '未填写描述'}</span>
          </span>
        }
        actions={
          <>
            <Link className="btn btn-ghost" to={`/knowledge/${kbId}/documents`}>
              <FileText className="icon" aria-hidden="true" />
              <span>文档管理</span>
            </Link>
            {canUpload ? (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={ACCEPT}
                  style={{ display: 'none' }}
                  onChange={(event) => void handleUpload(event)}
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
            {canUpdate ? (
              <button className="btn btn-ghost" type="button" onClick={() => setConfigOpen(true)}>
                <Pencil className="icon" aria-hidden="true" />
                <span>编辑配置</span>
              </button>
            ) : null}
          </>
        }
      />

      <div className="split-layout">
        <div className="stack">
          <Panel title="基本信息">
            <dl className="kv-list">
              <div className="kv-row">
                <dt>知识库名称</dt>
                <dd>{kb.name}</dd>
              </div>
              <div className="kv-row">
                <dt>描述</dt>
                <dd>{kb.description || '-'}</dd>
              </div>
              <div className="kv-row">
                <dt>状态</dt>
                <dd>
                  <StatusBadge status={kb.status} />
                </dd>
              </div>
              <div className="kv-row">
                <dt>创建者</dt>
                <dd>{kb.created_by || '-'}</dd>
              </div>
              <div className="kv-row">
                <dt>创建时间</dt>
                <dd>{formatDateTime(kb.created_at)}</dd>
              </div>
              <div className="kv-row">
                <dt>最近更新</dt>
                <dd>{formatDateTime(kb.updated_at)}</dd>
              </div>
            </dl>
          </Panel>

          <Panel
            title="分段与检索配置"
            sub="影响文档分段与 Agent 检索召回效果"
            tools={
              canUpdate ? (
                <button className="btn btn-ghost btn-sm" type="button" onClick={() => setConfigOpen(true)}>
                  <Pencil className="icon" aria-hidden="true" />
                  <span>编辑配置</span>
                </button>
              ) : null
            }
          >
            <div className="grid-2">
              <dl className="kv-list">
                <div className="kv-row">
                  <dt>向量模型</dt>
                  <dd>{kb.embedding_model}</dd>
                </div>
                <div className="kv-row">
                  <dt>分段方式</dt>
                  <dd>{chunkMethodLabel(kb.chunk_method)}</dd>
                </div>
                <div className="kv-row">
                  <dt>分段大小</dt>
                  <dd>{kb.chunk_size} tokens</dd>
                </div>
                <div className="kv-row">
                  <dt>重叠大小</dt>
                  <dd>{kb.chunk_overlap} tokens</dd>
                </div>
              </dl>
              <dl className="kv-list">
                <div className="kv-row">
                  <dt>检索策略</dt>
                  <dd>{retrievalLabel(kb.retrieval_strategy)}</dd>
                </div>
                <div className="kv-row">
                  <dt>Top K</dt>
                  <dd>{kb.top_k}</dd>
                </div>
                <div className="kv-row">
                  <dt>相似度阈值</dt>
                  <dd>{kb.similarity_threshold}</dd>
                </div>
                <div className="kv-row">
                  <dt>分段数</dt>
                  <dd>{kb.segment_count}</dd>
                </div>
              </dl>
            </div>
          </Panel>

          <Panel
            title="近期文档"
            sub="知识库内最近上传的文档"
            tools={
              <Link className="btn btn-ghost btn-sm" to={`/knowledge/${kbId}/documents`}>
                查看全部
              </Link>
            }
            flush
          >
            {documents.length === 0 ? (
              <div className="panel-body">
                <p className="muted">暂无文档，前往文档管理上传。</p>
              </div>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>文件名</th>
                      <th>状态</th>
                      <th>分段数</th>
                      <th>上传者</th>
                    </tr>
                  </thead>
                  <tbody>
                    {documents.map((doc) => (
                      <tr key={doc.id}>
                        <td>
                          <Link className="cell-main" to={`/knowledge/${kbId}/documents`}>
                            {doc.file_name}
                          </Link>
                        </td>
                        <td>
                          <StatusBadge status={doc.status} />
                        </td>
                        <td>{doc.segment_count}</td>
                        <td>{doc.uploaded_by || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>

        <aside className="sticky-side">
          <Panel title="知识库概况">
            <div className="mini-metrics grid-2-tight">
              <div className="mini-metric">
                <span>文档数</span>
                <strong>{kb.document_count}</strong>
              </div>
              <div className="mini-metric">
                <span>分段数</span>
                <strong>{kb.segment_count}</strong>
              </div>
              <div className="mini-metric">
                <span>Top K</span>
                <strong>{kb.top_k}</strong>
              </div>
              <div className="mini-metric">
                <span>相似度阈值</span>
                <strong>{kb.similarity_threshold}</strong>
              </div>
            </div>
          </Panel>

          <Panel title="快捷入口">
            <div className="option-list">
              <Link className="option-row" to={`/knowledge/${kbId}/documents`}>
                <span className="inline">
                  <FileText className="icon" aria-hidden="true" /> 文档管理
                </span>
                <ChevronRight className="icon icon-sm" aria-hidden="true" />
              </Link>
              <Link className="option-row" to={`/knowledge/${kbId}/segments`}>
                <span className="inline">
                  <Layers className="icon" aria-hidden="true" /> 分段管理
                </span>
                <ChevronRight className="icon icon-sm" aria-hidden="true" />
              </Link>
              {canTest ? (
                <Link className="option-row" to={`/knowledge/${kbId}/test`}>
                  <span className="inline">
                    <Search className="icon" aria-hidden="true" /> 检索测试
                  </span>
                  <ChevronRight className="icon icon-sm" aria-hidden="true" />
                </Link>
              ) : null}
            </div>
            {docTotal > 0 ? (
              <p className="hint mt-14">当前知识库共有 {docTotal} 个文档，最近上传的文档展示在左侧列表。</p>
            ) : null}
          </Panel>

          {canDelete ? (
            <Panel title="危险操作">
              <p className="hint mb-10">删除知识库会同时移除全部文档与分段，且不可恢复。</p>
              <button className="btn btn-ghost btn-sm" type="button" onClick={() => setDeleteOpen(true)}>
                <Trash2 className="icon" aria-hidden="true" />
                <span>删除知识库</span>
              </button>
            </Panel>
          ) : null}
        </aside>
      </div>

      <Modal
        open={configOpen}
        onClose={() => setConfigOpen(false)}
        title="编辑分段与检索配置"
        sub="修改后新的检索请求会使用最新配置"
        wide
        footer={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => setConfigOpen(false)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              type="button"
              disabled={configSaving}
              onClick={() => void handleSaveConfig()}
            >
              {configSaving ? (
                <Loader2 className="icon" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
              ) : null}
              <span>{configSaving ? '保存中…' : '保存配置'}</span>
            </button>
          </>
        }
      >
        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="cfg-embed">
              向量模型
            </label>
            <select
              className="select"
              id="cfg-embed"
              value={configForm.embedding_model ?? ''}
              onChange={(event) => setConfig('embedding_model', event.target.value)}
            >
              {EMBEDDING_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
              {configForm.embedding_model && !EMBEDDING_OPTIONS.includes(configForm.embedding_model) ? (
                <option value={configForm.embedding_model}>{configForm.embedding_model}</option>
              ) : null}
            </select>
          </div>
          <div className="field">
            <label className="label" htmlFor="cfg-chunk">
              分段方式
            </label>
            <select
              className="select"
              id="cfg-chunk"
              value={configForm.chunk_method ?? 'fixed'}
              onChange={(event) => setConfig('chunk_method', event.target.value)}
            >
              <option value="fixed">固定长度 fixed</option>
              <option value="sentence">按句分段 sentence</option>
              <option value="paragraph">按段落 paragraph</option>
            </select>
          </div>
        </div>
        <div className="field-row field-row--3">
          <div className="field">
            <label className="label" htmlFor="cfg-size">
              分段大小
            </label>
            <input
              className="input"
              id="cfg-size"
              type="number"
              min={100}
              max={2000}
              value={configForm.chunk_size ?? 500}
              onChange={(event) => setConfig('chunk_size', Number(event.target.value))}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="cfg-overlap">
              重叠大小
            </label>
            <input
              className="input"
              id="cfg-overlap"
              type="number"
              min={0}
              max={500}
              value={configForm.chunk_overlap ?? 50}
              onChange={(event) => setConfig('chunk_overlap', Number(event.target.value))}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="cfg-strategy">
              检索策略
            </label>
            <select
              className="select"
              id="cfg-strategy"
              value={configForm.retrieval_strategy ?? 'hybrid'}
              onChange={(event) => setConfig('retrieval_strategy', event.target.value)}
            >
              <option value="hybrid">混合检索 hybrid</option>
              <option value="vector">向量检索 vector</option>
              <option value="fulltext">全文检索 fulltext</option>
            </select>
          </div>
        </div>
        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="cfg-topk">
              Top K
            </label>
            <input
              className="input"
              id="cfg-topk"
              type="number"
              min={1}
              max={20}
              value={configForm.top_k ?? 5}
              onChange={(event) => setConfig('top_k', Number(event.target.value))}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="cfg-threshold">
              相似度阈值
            </label>
            <input
              className="input"
              id="cfg-threshold"
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={configForm.similarity_threshold ?? 0.7}
              onChange={(event) => setConfig('similarity_threshold', Number(event.target.value))}
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="删除知识库？"
        sub="删除后不可恢复，请谨慎操作"
        footer={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => setDeleteOpen(false)}>
              取消
            </button>
            <button className="btn btn-warn" type="button" disabled={deleting} onClick={() => void handleDelete()}>
              {deleting ? '删除中…' : '确认删除'}
            </button>
          </>
        }
      >
        <InfoBanner tone="warn">
          删除知识库会同时删除其下全部文档与分段，且不可恢复。当前目标：<strong>{kb.name}</strong>。
        </InfoBanner>
      </Modal>
    </>
  )
}
