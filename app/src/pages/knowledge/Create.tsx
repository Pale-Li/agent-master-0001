import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { BookOpen, Check, Layers, Loader2, Search } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { knowledgeService } from '@/services/knowledge'
import { chunkMethodLabel, retrievalLabel } from './shared'

const EMBEDDING_OPTIONS = ['text-embedding-3-small', 'text-embedding-3-large', 'text-embedding-ada-002']

export default function KnowledgeCreate() {
  const navigate = useNavigate()
  const toast = useToast()
  const { hasPermission } = useAuth()
  const canCreate = hasPermission('knowledge:create')

  const [loading, setLoading] = useState(false)
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    embedding_model: 'text-embedding-3-small',
    chunk_method: 'fixed',
    chunk_size: 500,
    chunk_overlap: 50,
    retrieval_strategy: 'hybrid',
    top_k: 5,
    similarity_threshold: 0.7,
  })

  function set<K extends keyof typeof formData>(key: K, value: (typeof formData)[K]) {
    setFormData((prev) => ({ ...prev, [key]: value }))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!formData.name.trim()) {
      toast('知识库名称不能为空', 'warn')
      return
    }
    try {
      setLoading(true)
      const kb = await knowledgeService.createKnowledgeBase({
        ...formData,
        name: formData.name.trim(),
        description: formData.description.trim() || undefined,
      })
      toast('知识库已创建')
      navigate(`/knowledge/${kb.id}`)
    } catch (error) {
      console.error('创建知识库失败:', error)
      toast('创建知识库失败', 'warn')
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <Link className="back-link" to="/knowledge">
        <span aria-hidden="true">←</span>
        <span>返回知识库</span>
      </Link>
      <PageHeader
        title="新建知识库"
        sub="设置知识库基本信息、向量化与分段策略、检索策略，保存后即可上传文档。"
        actions={
          <Link className="btn btn-ghost" to="/knowledge">
            取消
          </Link>
        }
      />

      <div className="form-layout">
        <form className="panel" onSubmit={handleSubmit}>
          <div className="panel-body pt-18">
            <section className="form-section">
              <h3 className="form-section-title">
                <BookOpen className="icon" aria-hidden="true" />
                基本信息
              </h3>
              <div className="form-grid">
                <div className="field">
                  <label className="label" htmlFor="kb-name">
                    知识库名称<span className="req">*</span>
                  </label>
                  <input
                    className="input"
                    id="kb-name"
                    type="text"
                    value={formData.name}
                    placeholder="请输入知识库名称"
                    onChange={(event) => set('name', event.target.value)}
                    required
                  />
                </div>
                <div className="field">
                  <label className="label" htmlFor="kb-desc">
                    描述
                  </label>
                  <textarea
                    className="textarea"
                    id="kb-desc"
                    rows={2}
                    value={formData.description}
                    placeholder="例如：产品使用文档、常见问题与操作指南"
                    onChange={(event) => set('description', event.target.value)}
                  />
                </div>
              </div>
            </section>

            <section className="form-section">
              <h3 className="form-section-title">
                <Layers className="icon" aria-hidden="true" />
                向量化与分段策略
              </h3>
              <div className="form-grid">
                <div className="field-row">
                  <div className="field">
                    <label className="label" htmlFor="kb-embed">
                      向量模型
                    </label>
                    <select
                      className="select"
                      id="kb-embed"
                      value={formData.embedding_model}
                      onChange={(event) => set('embedding_model', event.target.value)}
                    >
                      {EMBEDDING_OPTIONS.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="kb-chunk">
                      分段方式
                    </label>
                    <select
                      className="select"
                      id="kb-chunk"
                      value={formData.chunk_method}
                      onChange={(event) => set('chunk_method', event.target.value)}
                    >
                      <option value="fixed">固定长度 fixed</option>
                      <option value="sentence">按句分段 sentence</option>
                      <option value="paragraph">按段落 paragraph</option>
                    </select>
                  </div>
                </div>
                <div className="field-row">
                  <div className="field">
                    <label className="label" htmlFor="kb-size">
                      分段大小（tokens）
                    </label>
                    <input
                      className="input"
                      id="kb-size"
                      type="number"
                      min={100}
                      max={2000}
                      value={formData.chunk_size}
                      onChange={(event) => set('chunk_size', Number(event.target.value))}
                    />
                    <p className="hint">范围 100–2000，默认 500</p>
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="kb-overlap">
                      重叠大小（tokens）
                    </label>
                    <input
                      className="input"
                      id="kb-overlap"
                      type="number"
                      min={0}
                      max={500}
                      value={formData.chunk_overlap}
                      onChange={(event) => set('chunk_overlap', Number(event.target.value))}
                    />
                    <p className="hint">范围 0–500，默认 50</p>
                  </div>
                </div>
              </div>
            </section>

            <section className="form-section">
              <h3 className="form-section-title">
                <Search className="icon" aria-hidden="true" />
                检索策略
              </h3>
              <div className="form-grid">
                <div className="field-row field-row--3">
                  <div className="field">
                    <label className="label" htmlFor="kb-strategy">
                      检索策略
                    </label>
                    <select
                      className="select"
                      id="kb-strategy"
                      value={formData.retrieval_strategy}
                      onChange={(event) => set('retrieval_strategy', event.target.value)}
                    >
                      <option value="hybrid">混合检索 hybrid</option>
                      <option value="vector">向量检索 vector</option>
                      <option value="fulltext">全文检索 fulltext</option>
                    </select>
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="kb-topk">
                      Top K
                    </label>
                    <input
                      className="input"
                      id="kb-topk"
                      type="number"
                      min={1}
                      max={20}
                      value={formData.top_k}
                      onChange={(event) => set('top_k', Number(event.target.value))}
                    />
                    <p className="hint">1–20</p>
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="kb-threshold">
                      相似度阈值
                    </label>
                    <input
                      className="input"
                      id="kb-threshold"
                      type="number"
                      min={0}
                      max={1}
                      step={0.05}
                      value={formData.similarity_threshold}
                      onChange={(event) => set('similarity_threshold', Number(event.target.value))}
                    />
                    <p className="hint">0.0–1.0</p>
                  </div>
                </div>
              </div>
            </section>

            {!canCreate ? (
              <InfoBanner tone="warn">当前账号没有 knowledge:create 权限，无法创建知识库。</InfoBanner>
            ) : null}

            <div className="form-actions">
              <Link className="btn btn-ghost" to="/knowledge">
                取消
              </Link>
              <button className="btn btn-primary" type="submit" disabled={loading || !canCreate}>
                {loading ? (
                  <Loader2 className="icon" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
                ) : (
                  <Check className="icon" aria-hidden="true" />
                )}
                <span>{loading ? '创建中…' : '创建知识库'}</span>
              </button>
            </div>
          </div>
        </form>

        <aside className="sticky-side">
          <Panel title="入库流程" sub="创建后文档将按以下流程进入知识库">
            <div className="flow-steps">
              <div className="flow-step">
                <span className="flow-num">1</span>
                <div>
                  <strong>上传文档</strong>
                  <span>支持 PDF、DOC、DOCX、TXT、MD、HTML、CSV、XLS、XLSX</span>
                </div>
              </div>
              <div className="flow-step">
                <span className="flow-num">2</span>
                <div>
                  <strong>解析与分段</strong>
                  <span>按所选分段方式切分为可检索的文本分段</span>
                </div>
              </div>
              <div className="flow-step">
                <span className="flow-num">3</span>
                <div>
                  <strong>向量化入库</strong>
                  <span>使用向量模型生成向量并写入索引</span>
                </div>
              </div>
              <div className="flow-step">
                <span className="flow-num">4</span>
                <div>
                  <strong>检索召回</strong>
                  <span>Agent 对话时按检索策略召回相关分段</span>
                </div>
              </div>
            </div>
          </Panel>

          <Panel title="配置摘要">
            <dl className="kv-list">
              <div className="kv-row">
                <dt>向量模型</dt>
                <dd>{formData.embedding_model}</dd>
              </div>
              <div className="kv-row">
                <dt>分段方式</dt>
                <dd>{chunkMethodLabel(formData.chunk_method)}</dd>
              </div>
              <div className="kv-row">
                <dt>分段大小</dt>
                <dd>{formData.chunk_size} tokens</dd>
              </div>
              <div className="kv-row">
                <dt>重叠大小</dt>
                <dd>{formData.chunk_overlap} tokens</dd>
              </div>
              <div className="kv-row">
                <dt>检索策略</dt>
                <dd>{retrievalLabel(formData.retrieval_strategy)}</dd>
              </div>
              <div className="kv-row">
                <dt>Top K</dt>
                <dd>{formData.top_k}</dd>
              </div>
              <div className="kv-row">
                <dt>相似度阈值</dt>
                <dd>{formData.similarity_threshold}</dd>
              </div>
            </dl>
          </Panel>
        </aside>
      </div>
    </>
  )
}
