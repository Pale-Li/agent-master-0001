import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, Eye, Search } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Pagination } from '@/components/dawn/Pagination'
import { EmptyState } from '@/components/dawn/EmptyState'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { useToast } from '@/components/dawn/Toast'
import { toCsv } from '@/lib/csv'
import {
  conversationApi,
  durationTotal,
  formatDateTime,
  formatDuration,
  formatNumber,
  normalizeConversationPage,
  statusMeta,
  tokenTotal,
  userLabel,
  type ConversationView,
} from './data'

const PAGE_SIZE = 8

const STATUS_FILTERS = [
  { value: 'all', label: '全部' },
  { value: 'completed', label: '已完成' },
  { value: 'active', label: '进行中' },
  { value: 'error', label: '异常' },
]

export default function ConversationList() {
  const toast = useToast()
  const [items, setItems] = useState<ConversationView[]>([])
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void (async () => {
      try {
        const response = await conversationApi.getConversations({ page: 1, pageSize: 200 })
        if (cancelled) return
        setItems(normalizeConversationPage(response).items)
      } catch {
        if (cancelled) return
        setItems([])
        toast('加载对话列表失败，请稍后重试', 'warn')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [toast])

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase()
    return items.filter((item) => {
      if (status === 'error') {
        if (!['error', 'failed', 'timeout'].includes(item.status)) return false
      } else if (status !== 'all' && item.status !== status) {
        return false
      }
      if (!keyword) return true
      return (
        item.id.toLowerCase().includes(keyword) ||
        item.agentName.toLowerCase().includes(keyword) ||
        userLabel(item).toLowerCase().includes(keyword)
      )
    })
  }, [items, search, status])

  const total = filtered.length
  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  const stats = useMemo(() => {
    const completed = filtered.filter((item) => item.status === 'completed').length
    const abnormal = filtered.filter((item) =>
      ['error', 'failed', 'timeout'].includes(item.status),
    ).length
    return { completed, abnormal }
  }, [filtered])

  const handleExport = () => {
    if (filtered.length === 0) {
      toast('当前没有可导出的会话记录', 'warn')
      return
    }
    const rows = [
      ['会话 ID', 'Agent', '用户', '轮次', 'Token', '时长（秒）', '状态', '开始时间'],
      ...filtered.map((item) => [
        item.id,
        item.agentName,
        userLabel(item),
        String(item.turnCount),
        String(tokenTotal(item)),
        String(durationTotal(item)),
        statusMeta(item.status).label,
        formatDateTime(item.startedAt),
      ]),
    ]
    const csv = toCsv(rows)
    const blob = new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `conversations-${Date.now()}.csv`
    link.click()
    URL.revokeObjectURL(url)
    toast('会话日志已导出（当前页数据）')
  }

  return (
    <>
      <PageHeader
        title="对话日志"
        sub="查看平台内 Agent 的会话记录与执行详情，辅助问题排查与效果评估。"
        actions={
          <button className="btn btn-ghost" type="button" onClick={handleExport}>
            <Download className="icon" aria-hidden="true" />
            <span>导出日志</span>
          </button>
        }
      />

      <InfoBanner>演示提示：后端对话接口尚未接入时，列表展示内置演示数据。</InfoBanner>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h3 className="panel-title">最近会话</h3>
            <p className="panel-sub">
              共 {total} 条会话，当前展示第 {page} 页
            </p>
          </div>
          <div className="panel-tools">
            <span className="chip chip--teal">已完成 {stats.completed} 条</span>
            <span className="chip chip--amber">异常 {stats.abnormal} 条</span>
          </div>
        </div>
        <div className="panel-body mb-14">
          <div className="toolbar">
            <div className="toolbar-left">
              <label className="search-field">
                <Search className="icon" aria-hidden="true" />
                <input
                  type="search"
                  placeholder="搜索会话 ID、用户或 Agent"
                  aria-label="搜索会话"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value)
                    setPage(1)
                  }}
                />
              </label>
              <div className="segmented">
                {STATUS_FILTERS.map((filter) => (
                  <button
                    key={filter.value}
                    className={status === filter.value ? 'is-active' : ''}
                    type="button"
                    onClick={() => {
                      setStatus(filter.value)
                      setPage(1)
                    }}
                  >
                    {filter.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="toolbar-right">
              <span className="hint">共 {total} 条记录</span>
            </div>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>会话 ID</th>
                <th>Agent</th>
                <th>用户</th>
                <th>轮次</th>
                <th>Token</th>
                <th>时长</th>
                <th>状态</th>
                <th>开始时间</th>
                <th className="actions-cell">操作</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={9}>
                    <div className="empty-state">正在加载会话记录…</div>
                  </td>
                </tr>
              ) : paged.length === 0 ? (
                <tr>
                  <td colSpan={9}>
                    <EmptyState
                      title="暂无会话记录"
                      description="调整搜索关键词或状态筛选后再试。"
                    />
                  </td>
                </tr>
              ) : (
                paged.map((item) => {
                  const meta = statusMeta(item.status)
                  return (
                    <tr key={item.id}>
                      <td>
                        <Link className="code" to={`/conversations/${item.id}`}>
                          {item.id}
                        </Link>
                      </td>
                      <td>
                        <Link className="cell-main" to={`/conversations/${item.id}`}>
                          {item.agentName}
                        </Link>
                      </td>
                      <td>{userLabel(item)}</td>
                      <td>{item.turnCount}</td>
                      <td>{formatNumber(tokenTotal(item))}</td>
                      <td>{formatDuration(durationTotal(item))}</td>
                      <td>
                        <span className={`badge badge--${meta.tone}`}>{meta.label}</span>
                      </td>
                      <td>
                        <span className="hint">{formatDateTime(item.startedAt)}</span>
                      </td>
                      <td className="actions-cell">
                        <Link
                          className="icon-btn"
                          to={`/conversations/${item.id}`}
                          title="查看对话记录"
                          aria-label={`查看会话 ${item.id}`}
                        >
                          <Eye className="icon" aria-hidden="true" />
                        </Link>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
        <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />
      </section>
    </>
  )
}
