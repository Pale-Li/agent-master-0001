import { useEffect, useMemo, useState } from 'react'
import { Download, Eye, Search } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Pagination } from '@/components/dawn/Pagination'
import { EmptyState } from '@/components/dawn/EmptyState'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { Drawer } from '@/components/dawn/Drawer'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { toCsv } from '@/lib/csv'
import { mockSystemService } from '@/services/mock/system'

const PAGE_SIZE = 8

interface AuditRow {
  id: string
  userId?: string
  userName?: string
  username?: string
  action: string
  module?: string
  resource?: string
  resourceName?: string
  targetName?: string
  detail?: string
  details?: unknown
  ip?: string
  ipAddress?: string
  userAgent?: string
  status?: string
  timestamp?: string
  createdAt?: string
}

interface AuditService {
  getAuditLogs(params?: {
    page?: number
    pageSize?: number
    userId?: string
    action?: string
    startDate?: string
    endDate?: string
  }): Promise<unknown>
}

const systemApi = mockSystemService as unknown as AuditService

const ACTION_META: Record<string, { label: string; tone: string }> = {
  create: { label: '创建', tone: 'teal' },
  update: { label: '更新', tone: 'azure' },
  delete: { label: '删除', tone: 'amber' },
  login: { label: '登录', tone: 'slate' },
  logout: { label: '登出', tone: 'slate' },
  publish: { label: '发布', tone: 'azure' },
  config: { label: '配置', tone: 'slate' },
  upload: { label: '上传', tone: 'teal' },
  authorize: { label: '授权', tone: 'azure' },
  read: { label: '查看', tone: 'slate' },
  export: { label: '导出', tone: 'slate' },
}

const MODULE_LABELS: Record<string, string> = {
  agent: 'Agent',
  model: '模型',
  prompt: 'Prompt',
  knowledge: '知识库',
  tool: '工具',
  system: '系统',
  user: '用户',
  apikey: 'API 密钥',
  auth: '认证',
  role: '角色',
  permission: '权限',
}

const ACTION_FILTERS = [
  { value: 'all', label: '全部操作' },
  { value: 'success', label: '成功' },
  { value: 'failed', label: '失败' },
]

function pickItems(result: unknown): AuditRow[] {
  const payload = result as {
    data?: AuditRow[] | { items?: AuditRow[] }
    items?: AuditRow[]
  }
  if (Array.isArray(payload.data)) return payload.data
  if (payload.data?.items) return payload.data.items
  return payload.items ?? []
}

function userOf(row: AuditRow): string {
  return row.userName ?? row.username ?? row.userId ?? '系统'
}

function timeOf(row: AuditRow): string {
  return row.timestamp ?? row.createdAt ?? ''
}

function ipOf(row: AuditRow): string {
  return row.ip ?? row.ipAddress ?? '-'
}

function targetOf(row: AuditRow): string {
  return row.resourceName ?? row.targetName ?? row.resource ?? '-'
}

function moduleOf(row: AuditRow): string {
  return row.module ?? row.action.split('.')[0] ?? 'system'
}

function actionTypeOf(row: AuditRow): string {
  const parts = row.action.split('.')
  return parts.length > 1 ? parts[parts.length - 1] : row.action
}

function actionMeta(type: string): { label: string; tone: string } {
  return ACTION_META[type] ?? { label: type || '未知', tone: 'slate' }
}

function moduleLabel(module: string): string {
  return MODULE_LABELS[module] ?? module
}

function statusMeta(status?: string): { label: string; tone: string } {
  if (status === 'success') return { label: '成功', tone: 'teal' }
  if (status === 'failed') return { label: '失败', tone: 'amber' }
  return { label: status || '-', tone: 'slate' }
}

function formatDateTime(value?: string): string {
  if (!value) return '-'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false })
}

function formatDetails(row: AuditRow): string {
  if (row.details !== undefined) {
    if (typeof row.details === 'string') return row.details
    try {
      return JSON.stringify(row.details, null, 2)
    } catch {
      return String(row.details)
    }
  }
  return row.detail || '-'
}

export default function SystemAudit() {
  const toast = useToast()
  const { user } = useAuth()
  const [logs, setLogs] = useState<AuditRow[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [actionFilter, setActionFilter] = useState('all')
  const [moduleFilter, setModuleFilter] = useState('all')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<AuditRow | null>(null)

  const currentUserName = user?.username ?? '未登录'
  const currentRole = user?.roles?.[0]?.name ?? (user?.is_superuser ? '超级管理员' : '成员')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void (async () => {
      try {
        const response = await systemApi.getAuditLogs({ page: 1, pageSize: 200 })
        if (cancelled) return
        setLogs(pickItems(response))
      } catch {
        if (!cancelled) toast('加载审计日志失败，请稍后重试', 'warn')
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
    return logs.filter((row) => {
      const type = actionTypeOf(row)
      if (status !== 'all' && row.status !== status) return false
      if (actionFilter !== 'all' && type !== actionFilter) return false
      if (moduleFilter !== 'all' && moduleOf(row) !== moduleFilter) return false
      if (!keyword) return true
      return (
        userOf(row).toLowerCase().includes(keyword) ||
        targetOf(row).toLowerCase().includes(keyword) ||
        ipOf(row).toLowerCase().includes(keyword) ||
        row.action.toLowerCase().includes(keyword) ||
        formatDetails(row).toLowerCase().includes(keyword)
      )
    })
  }, [logs, search, status, actionFilter, moduleFilter])

  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  const handleExport = () => {
    if (filtered.length === 0) {
      toast('当前没有可导出的审计日志', 'warn')
      return
    }
    const rows = [
      ['时间', '操作人', '操作类型', '模块', '操作对象', 'IP 地址', '结果', '详情'],
      ...filtered.map((row) => [
        formatDateTime(timeOf(row)),
        userOf(row),
        actionMeta(actionTypeOf(row)).label,
        moduleLabel(moduleOf(row)),
        targetOf(row),
        ipOf(row),
        statusMeta(row.status).label,
        formatDetails(row),
      ]),
    ]
    const csv = toCsv(rows)
    const blob = new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `audit-logs-${Date.now()}.csv`
    link.click()
    URL.revokeObjectURL(url)
    toast('审计日志已导出（当前筛选结果）')
  }

  return (
    <>
      <PageHeader
        title="审计日志"
        sub="记录平台关键操作与系统事件，便于安全审计与问题追溯。"
        actions={
          <button className="btn btn-ghost" type="button" onClick={handleExport}>
            <Download className="icon" aria-hidden="true" />
            <span>导出日志</span>
          </button>
        }
      />

      <div className="mb-14">
        <InfoBanner>
          当前为演示数据，后端接口待接入。日志仅用于界面演示，不会写入后端。
          当前操作人：{currentUserName}（{currentRole}）。
        </InfoBanner>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h3 className="panel-title">操作记录</h3>
            <p className="panel-sub">共 {filtered.length} 条关键操作，支持搜索与筛选</p>
          </div>
          <div className="panel-tools">
            <span className="hint">日志保留 180 天</span>
          </div>
        </div>
        <div className="panel-body mb-14">
          <div className="toolbar">
            <div className="toolbar-left">
              <label className="search-field">
                <Search className="icon" aria-hidden="true" />
                <input
                  type="search"
                  placeholder="搜索操作人、对象或 IP"
                  aria-label="搜索审计日志"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value)
                    setPage(1)
                  }}
                />
              </label>
              <div className="segmented">
                {ACTION_FILTERS.map((filter) => (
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
              <select
                className="select"
                aria-label="筛选操作类型"
                value={actionFilter}
                onChange={(event) => {
                  setActionFilter(event.target.value)
                  setPage(1)
                }}
                style={{ width: 140 }}
              >
                <option value="all">全部操作类型</option>
                {Object.entries(ACTION_META).map(([value, meta]) => (
                  <option key={value} value={value}>
                    {meta.label}
                  </option>
                ))}
              </select>
              <select
                className="select"
                aria-label="筛选模块"
                value={moduleFilter}
                onChange={(event) => {
                  setModuleFilter(event.target.value)
                  setPage(1)
                }}
                style={{ width: 130 }}
              >
                <option value="all">全部模块</option>
                {Object.entries(MODULE_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>时间</th>
                <th>操作人</th>
                <th>操作类型</th>
                <th>操作对象</th>
                <th>IP 地址</th>
                <th>结果</th>
                <th className="actions-cell">操作</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7}>
                    <div className="empty-state">正在加载审计日志…</div>
                  </td>
                </tr>
              ) : paged.length === 0 ? (
                <tr>
                  <td colSpan={7}>
                    <EmptyState
                      title="暂无审计日志"
                      description="调整搜索关键词或筛选条件后再试。"
                    />
                  </td>
                </tr>
              ) : (
                paged.map((row) => {
                  const action = actionMeta(actionTypeOf(row))
                  const result = statusMeta(row.status)
                  return (
                    <tr key={row.id}>
                      <td>
                        <span className="hint">{formatDateTime(timeOf(row))}</span>
                      </td>
                      <td>
                        <div className="cell-title">
                          <span className="cell-avatar">{userOf(row).charAt(0)}</span>
                          <span className="cell-main">{userOf(row)}</span>
                        </div>
                      </td>
                      <td>
                        <span className={`badge badge--${action.tone}`}>{action.label}</span>
                      </td>
                      <td>
                        <span className="cell-main">{targetOf(row)}</span>
                        <div className="cell-sub">
                          {moduleLabel(moduleOf(row))} · {row.action}
                        </div>
                      </td>
                      <td>
                        <span className="code">{ipOf(row)}</span>
                      </td>
                      <td>
                        <span className={`badge badge--${result.tone}`}>{result.label}</span>
                      </td>
                      <td className="actions-cell">
                        <button
                          className="icon-btn"
                          type="button"
                          title="查看详情"
                          aria-label={`查看审计日志 ${row.id}`}
                          onClick={() => setSelected(row)}
                        >
                          <Eye className="icon" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
        <Pagination page={page} pageSize={PAGE_SIZE} total={filtered.length} onChange={setPage} />
      </section>

      <Drawer
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title="审计日志详情"
        sub={selected ? `${userOf(selected)} · ${formatDateTime(timeOf(selected))}` : undefined}
      >
        {selected ? (
          <>
            <dl className="kv-list">
              <div className="kv-row">
                <dt>操作人</dt>
                <dd>{userOf(selected)}</dd>
              </div>
              <div className="kv-row">
                <dt>操作类型</dt>
                <dd>
                  <span className={`badge badge--${actionMeta(actionTypeOf(selected)).tone}`}>
                    {actionMeta(actionTypeOf(selected)).label}
                  </span>
                </dd>
              </div>
              <div className="kv-row">
                <dt>模块</dt>
                <dd>{moduleLabel(moduleOf(selected))}</dd>
              </div>
              <div className="kv-row">
                <dt>操作对象</dt>
                <dd>{targetOf(selected)}</dd>
              </div>
              <div className="kv-row">
                <dt>IP 地址</dt>
                <dd>
                  <span className="code">{ipOf(selected)}</span>
                </dd>
              </div>
              <div className="kv-row">
                <dt>User-Agent</dt>
                <dd>{selected.userAgent ?? '-'}</dd>
              </div>
              <div className="kv-row">
                <dt>结果</dt>
                <dd>
                  <span className={`badge badge--${statusMeta(selected.status).tone}`}>
                    {statusMeta(selected.status).label}
                  </span>
                </dd>
              </div>
              <div className="kv-row">
                <dt>发生时间</dt>
                <dd>{formatDateTime(timeOf(selected))}</dd>
              </div>
              <div className="kv-row">
                <dt>原始动作</dt>
                <dd>
                  <span className="code">{selected.action}</span>
                </dd>
              </div>
            </dl>
            <div className="mt-18">
              <h4 className="panel-title mb-8">详情</h4>
              <pre className="code-block">{formatDetails(selected)}</pre>
            </div>
          </>
        ) : null}
      </Drawer>
    </>
  )
}
