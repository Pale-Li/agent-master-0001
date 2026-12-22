import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { FileText, Loader2, Search, TrendingUp } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { EmptyState } from '@/components/dawn/EmptyState'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { knowledgeService } from '@/services/knowledge'
import type { KnowledgeBaseRead, RetrievalTestResult } from '@/services/knowledge'
import { retrievalLabel } from './shared'

export default function KnowledgeTest() {
  const { id } = useParams<{ id: string }>()
  const toast = useToast()
  const { hasPermission } = useAuth()
  const kbId = Number(id)
  const canTest = hasPermission('knowledge:test')

  const [kb, setKb] = useState<KnowledgeBaseRead | null>(null)
  const [query, setQuery] = useState('')
  const [strategy, setStrategy] = useState('hybrid')
  const [topK, setTopK] = useState(5)
  const [threshold, setThreshold] = useState(0.7)
  const [results, setResults] = useState<RetrievalTestResult[]>([])
  const [loading, setLoading] = useState(false)
  const [searched, setSearched] = useState(false)
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    if (!Number.isFinite(kbId)) return
    knowledgeService
      .getKnowledgeBase(kbId)
      .then((data) => {
        setKb(data)
        setStrategy(data.retrieval_strategy)
        setTopK(data.top_k)
        setThreshold(data.similarity_threshold)
      })
      .catch((error) => {
        console.error('加载知识库失败:', error)
        toast('加载知识库失败', 'warn')
      })
  }, [kbId, toast])

  async function handleSearch() {
    if (!query.trim()) {
      toast('请输入查询内容', 'warn')
      return
    }
    try {
      setLoading(true)
      const start = Date.now()
      const res = await knowledgeService.testRetrieval(kbId, {
        query: query.trim(),
        strategy,
        top_k: topK,
        similarity_threshold: threshold,
      })
      setElapsed(Date.now() - start)
      setResults(res)
      setSearched(true)
    } catch (error) {
      console.error('检索测试失败:', error)
      toast('检索测试失败', 'warn')
    } finally {
      setLoading(false)
    }
  }

  function scorePercent(score: number) {
    const normalized = score <= 1 ? score * 100 : score
    return Math.max(2, Math.min(100, normalized))
  }

  return (
    <>
      <Link className="back-link" to={`/knowledge/${kbId}`}>
        <span aria-hidden="true">←</span>
        <span>返回知识库详情</span>
      </Link>
      <PageHeader
        title="检索测试"
        sub="验证知识库检索策略与相似度阈值，输入问题查看召回分段与得分。"
        actions={
          <Link className="btn btn-ghost" to={`/knowledge/${kbId}/documents`}>
            <FileText className="icon" aria-hidden="true" />
            <span>文档管理</span>
          </Link>
        }
      />

      <div className="split-layout reverse">
        <aside className="sticky-side">
          <Panel title="检索参数" sub={kb?.name ?? '知识库'}>
            <div className="form-grid">
              <div className="field">
                <label className="label" htmlFor="retrieval-query">
                  查询内容
                </label>
                <textarea
                  className="textarea"
                  id="retrieval-query"
                  rows={4}
                  value={query}
                  placeholder="例如：如何快速创建第一个 Agent？"
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                      void handleSearch()
                    }
                  }}
                />
              </div>
              <div className="field-row">
                <div className="field">
                  <label className="label" htmlFor="retrieval-strategy">
                    检索策略
                  </label>
                  <select
                    className="select"
                    id="retrieval-strategy"
                    value={strategy}
                    onChange={(event) => setStrategy(event.target.value)}
                  >
                    <option value="hybrid">混合检索 hybrid</option>
                    <option value="vector">向量检索 vector</option>
                    <option value="fulltext">全文检索 fulltext</option>
                  </select>
                </div>
                <div className="field">
                  <label className="label" htmlFor="retrieval-topk">
                    Top K
                  </label>
                  <input
                    className="input"
                    id="retrieval-topk"
                    type="number"
                    min={1}
                    max={20}
                    value={topK}
                    onChange={(event) => setTopK(Number(event.target.value))}
                  />
                </div>
              </div>
              <div className="field">
                <label className="label" htmlFor="retrieval-threshold">
                  相似度阈值
                </label>
                <input
                  className="input"
                  id="retrieval-threshold"
                  type="number"
                  min={0}
                  max={1}
                  step={0.05}
                  value={threshold}
                  onChange={(event) => setThreshold(Number(event.target.value))}
                />
              </div>
              <button
                className="btn btn-primary"
                type="button"
                disabled={loading || !canTest}
                onClick={() => void handleSearch()}
              >
                {loading ? (
                  <Loader2 className="icon" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
                ) : (
                  <Search className="icon" aria-hidden="true" />
                )}
                <span>{loading ? '检索中…' : '开始检索'}</span>
              </button>
            </div>
            {!canTest ? (
              <div className="mt-14">
                <InfoBanner tone="warn">当前账号没有 knowledge:test 权限，无法执行检索测试。</InfoBanner>
              </div>
            ) : (
              <div className="mt-14">
                <InfoBanner>检索测试调用真实后端接口，结果按相似度得分降序展示，Ctrl / ⌘ + Enter 可快速执行。</InfoBanner>
              </div>
            )}
          </Panel>
        </aside>

        <Panel
          title="检索结果"
          sub={
            searched
              ? `共命中 ${results.length} 个分段，耗时 ${(elapsed / 1000).toFixed(2)} 秒`
              : '输入查询内容后开始检索'
          }
          tools={
            <>
              <span className="chip chip--azure">{retrievalLabel(strategy)}</span>
              <span className="chip chip--slate">Top K = {topK}</span>
            </>
          }
        >
          {loading ? (
            <div className="empty-state">
              <Loader2 className="icon icon-lg" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
              <strong>正在检索…</strong>
            </div>
          ) : !searched ? (
            <EmptyState title="等待检索" description="设置查询内容与检索策略后点击「开始检索」。" />
          ) : results.length === 0 ? (
            <EmptyState
              title="未找到相关内容"
              description="尝试降低相似度阈值、增大 Top K，或确认知识库已完成文档索引。"
            />
          ) : (
            results.map((result) => {
              const score = Number(result.score)
              return (
                <div className="result-card" key={result.segment_id}>
                  <div className="result-head">
                    <span className="score-pill">
                      <TrendingUp className="icon icon-sm" aria-hidden="true" />
                      {Number.isFinite(score) ? score.toFixed(2) : String(result.score)}
                    </span>
                    <span className="hint">
                      {result.document_name}，分段 #{result.position}
                    </span>
                  </div>
                  <p className="segment-content">{result.content}</p>
                  <div className="score-bar">
                    <span
                      className="bar-fill teal"
                      style={{ width: `${scorePercent(Number.isFinite(score) ? score : 0)}%` }}
                    />
                  </div>
                </div>
              )
            })
          )}
        </Panel>
      </div>
    </>
  )
}
