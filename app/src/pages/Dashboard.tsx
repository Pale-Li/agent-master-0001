import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  BarChart3,
  Bot,
  CheckCircle2,
  Info,
  Plus,
  Upload,
} from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { EmptyState } from '@/components/dawn/EmptyState'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { DonutChart, LineChart } from '@/components/charts/Charts'
import { CHART_PALETTE, LEGEND_DOT_CLASSES, formatCompact } from '@/components/charts/chartUtils'
import { useAuth } from '@/context/AuthContext'
import { dashboardService } from '@/services/dashboard'
import { analyticsService } from '@/services/analytics'
import type { AgentRanking, Alert, DashboardStats, ResourceUsage, TrendData } from '@/services/types/dashboard'
import type { UsageByModel } from '@/services/types/analytics'

const ALERT_LEVEL_LABELS: Record<Alert['level'], string> = {
  info: '信息',
  warning: '告警',
  error: '异常',
  critical: '严重',
}

const ALERT_STATUS_LABELS: Record<Alert['status'], string> = {
  active: '待处理',
  acknowledged: '已确认',
  resolved: '已处理',
}

function greeting() {
  const hour = new Date().getHours()
  if (hour < 6) return '夜深了'
  if (hour < 11) return '早上好'
  if (hour < 14) return '中午好'
  if (hour < 18) return '下午好'
  return '晚上好'
}

function alertTone(alert: Alert) {
  if (alert.status === 'resolved') return 'teal'
  if (alert.level === 'error' || alert.level === 'critical' || alert.level === 'warning') return 'amber'
  return ''
}

export default function Dashboard() {
  const { user, hasPermission } = useAuth()
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [trends, setTrends] = useState<TrendData[]>([])
  const [topAgents, setTopAgents] = useState<AgentRanking[]>([])
  const [alerts, setAlerts] = useState<Alert[]>([])
  const [resources, setResources] = useState<ResourceUsage[]>([])
  const [models, setModels] = useState<UsageByModel[]>([])
  const [trendMode, setTrendMode] = useState<'calls' | 'tokens'>('calls')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const loadData = async () => {
      setLoading(true)
      setError('')
      try {
        const [statsData, trendsData, agentsData, alertsData, resourcesData] = await Promise.all([
          dashboardService.getDashboardStats(),
          dashboardService.getTrendData(),
          dashboardService.getTopAgents(),
          dashboardService.getRecentAlerts(),
          dashboardService.getResourceUsage(),
        ])
        setStats(statsData)
        setTrends(trendsData)
        setTopAgents(agentsData)
        setAlerts(alertsData)
        setResources(resourcesData)
      } catch {
        setError('工作台数据加载失败，请稍后重试。')
      } finally {
        setLoading(false)
      }

      try {
        const usage = await analyticsService.getUsageStats()
        setModels(usage.byModel ?? [])
      } catch {
        setModels([])
      }
    }
    void loadData()
  }, [])

  const totalTrendCalls = trends.reduce((sum, item) => sum + item.calls, 0)
  const avgLatency = topAgents.length
    ? topAgents.reduce((sum, agent) => sum + agent.avgLatency, 0) / topAgents.length
    : 0
  const activeAlertCount = alerts.filter((alert) => alert.status === 'active').length
  const trendPoints = trends.map((item) => ({
    label: item.date,
    value: trendMode === 'calls' ? item.calls : item.tokens,
  }))
  const firstTrendValue = trends.length
    ? trendMode === 'calls'
      ? trends[0].calls
      : trends[0].tokens
    : 0
  const lastTrendValue = trends.length
    ? trendMode === 'calls'
      ? trends[trends.length - 1].calls
      : trends[trends.length - 1].tokens
    : 0
  const trendChange = firstTrendValue > 0 ? ((lastTrendValue - firstTrendValue) / firstTrendValue) * 100 : 0
  const modelTotalCalls = models.reduce((sum, model) => sum + model.calls, 0)
  const modelSlices = models.map((model, index) => ({
    label: model.modelName,
    value: model.calls,
    color: CHART_PALETTE[index % CHART_PALETTE.length],
  }))
  const maxAgentCalls = topAgents.length ? Math.max(...topAgents.map((agent) => agent.calls)) : 1
  const canCreateAgent = hasPermission('agent:create')
  const canUploadKnowledge = hasPermission('knowledge:upload')
  const displayName = user?.username ?? '管理员'

  const header = (
    <PageHeader
      title="工作台"
      sub={`${greeting()}，${displayName}。这里是平台今天的运行概览与调度动态。`}
      actions={
        canCreateAgent || canUploadKnowledge ? (
          <>
            {canCreateAgent ? (
              <Link className="btn btn-primary" to="/agents/create">
                <Plus className="icon" aria-hidden="true" />
                <span>新建 Agent</span>
              </Link>
            ) : null}
            {canUploadKnowledge ? (
              <Link className="btn btn-ghost" to="/knowledge">
                <Upload className="icon" aria-hidden="true" />
                <span>上传知识文档</span>
              </Link>
            ) : null}
          </>
        ) : undefined
      }
    />
  )

  if (loading) {
    return (
      <>
        {header}
        <Panel>
          <div className="muted">正在加载工作台数据…</div>
        </Panel>
      </>
    )
  }

  return (
    <>
      {header}
      <InfoBanner>演示提示：统计接口尚未接入时，工作台展示内置演示数据。</InfoBanner>
      {error ? <InfoBanner tone="warn">{error}</InfoBanner> : null}

      <section className="panel dash-hero">
        <div className="dash-hero-copy">
          <div>
            <h2>今天的智能调度，运行平稳。</h2>
            <p>
              {stats
                ? `${stats.activeAgents} 个 Agent 正在对外提供服务，${Math.max(
                    stats.totalAgents - stats.activeAgents,
                    0,
                  )} 个未处于活跃状态。过去 7 天累计完成 ${totalTrendCalls.toLocaleString()} 次调度，平均响应 ${
                    avgLatency > 0 ? `${avgLatency.toFixed(1)} 秒` : '—'
                  }，当前有 ${activeAlertCount} 条未处理告警。`
                : '正在汇总平台运行数据。'}
            </p>
          </div>
          <div className="hero-metrics">
            <div className="hero-metric">
              <strong>{stats ? stats.todayCalls.toLocaleString() : '—'}</strong>
              <span>今日调度量</span>
            </div>
            <div className="hero-metric">
              <strong>{stats ? `${stats.activeAgents} / ${stats.totalAgents}` : '—'}</strong>
              <span>活跃 Agent</span>
            </div>
            <div className="hero-metric">
              <strong>
                {avgLatency > 0 ? avgLatency.toFixed(1) : '—'}
                <small className="text-xs-muted"> s</small>
              </strong>
              <span>平均响应延迟</span>
            </div>
          </div>
          <div className="hero-actions">
            <Link className="btn btn-primary" to="/agents">
              <Bot className="icon" aria-hidden="true" />
              <span>查看 Agent</span>
            </Link>
            <Link className="btn btn-ghost" to="/analytics">
              <BarChart3 className="icon" aria-hidden="true" />
              <span>查看数据统计</span>
            </Link>
          </div>
        </div>
        <div className="hero-orbit">
          <svg viewBox="0 0 360 250" role="img" aria-label="实时调度脉冲">
            <circle cx="178" cy="128" r="98" fill="none" stroke="#b9ddf7" strokeWidth="1.2" />
            <circle
              cx="178"
              cy="128"
              r="72"
              fill="none"
              stroke="#a8d4f3"
              strokeWidth="1.2"
              strokeDasharray="5 6"
            />
            <circle cx="178" cy="128" r="44" fill="none" stroke="#7fc2ee" strokeWidth="1.4" />
            <circle cx="178" cy="128" r="10" fill="#1565d8" />
            <circle cx="178" cy="128" r="18" fill="#1565d8" fillOpacity="0.14" />
            <path d="M178 30 A98 98 0 0 1 258 80" fill="none" stroke="#27a9dd" strokeWidth="3" strokeLinecap="round" />
            <path d="M112 186 A98 98 0 0 1 86 146" fill="none" stroke="#12897f" strokeWidth="3" strokeLinecap="round" />
            <circle className="orbit-node" cx="258" cy="80" r="6" fill="#27a9dd" />
            <circle className="orbit-node" cx="86" cy="146" r="6" fill="#12897f" />
            <circle className="orbit-node" cx="228" cy="196" r="5" fill="#1565d8" />
            <circle cx="258" cy="80" r="12" fill="#27a9dd" fillOpacity="0.14" />
            <circle cx="86" cy="146" r="12" fill="#12897f" fillOpacity="0.14" />
            <text x="278" y="72" fontSize="11" fill="#31506a">
              在线 Agent
            </text>
            <text x="278" y="88" fontSize="16" fontWeight="700" fill="#0b2538">
              {stats?.activeAgents ?? '—'}
            </text>
            <text x="24" y="166" fontSize="11" fill="#31506a">
              今日调度
            </text>
            <text x="24" y="183" fontSize="16" fontWeight="700" fill="#0b2538">
              {stats ? stats.todayCalls.toLocaleString() : '—'}
            </text>
            <text x="252" y="212" fontSize="11" fill="#31506a">
              平均响应 {avgLatency > 0 ? `${avgLatency.toFixed(1)}s` : '—'}
            </text>
            <text x="112" y="58" fontSize="11" fill="#6b869c">
              调度脉冲
            </text>
          </svg>
        </div>
      </section>

      <div className="dash-grid">
        <Panel
          title="近 7 日调度趋势"
          sub="按自然日统计的 Agent 调用情况"
          tools={
            <div className="segmented">
              <button
                type="button"
                className={trendMode === 'calls' ? 'is-active' : ''}
                onClick={() => setTrendMode('calls')}
              >
                调用量
              </button>
              <button
                type="button"
                className={trendMode === 'tokens' ? 'is-active' : ''}
                onClick={() => setTrendMode('tokens')}
              >
                Token 消耗
              </button>
            </div>
          }
        >
          {trendPoints.length ? (
            <>
              <LineChart
                data={trendPoints}
                height={186}
                ariaLabel={trendMode === 'calls' ? '近 7 日调用趋势' : '近 7 日 Token 消耗趋势'}
              />
              <div className="between mt-8">
                <span className="chart-legend">
                  <span className="legend-item">
                    <i className="legend-dot" />
                    {trendMode === 'calls' ? '调度量' : 'Token 消耗'}
                  </span>
                </span>
                <span className="hint">
                  周期内{trendChange >= 0 ? '增长' : '下降'} {Math.abs(trendChange).toFixed(1)}%
                </span>
              </div>
            </>
          ) : (
            <EmptyState title="暂无趋势数据" description="接口暂未返回近 7 日调度趋势。" />
          )}
        </Panel>

        <Panel title="资源分布与系统脉搏" sub="近 7 日模型调用占比与资源使用状态">
          {modelSlices.length ? (
            <div className="donut-wrap">
              <DonutChart
                slices={modelSlices}
                centerValue={formatCompact(modelTotalCalls)}
                centerLabel="近 7 日调用"
                ariaLabel="模型调用占比"
              />
              <div className="legend-list">
                {models.map((model, index) => (
                  <div className="legend-row" key={model.modelId}>
                    <span className="legend-name">
                      <i className={`legend-dot ${LEGEND_DOT_CLASSES[index] ?? ''}`} />
                      {model.modelName}
                    </span>
                    <strong>{model.calls.toLocaleString()} 次</strong>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <EmptyState title="暂无模型调用数据" description="接口暂未返回模型调用占比。" />
          )}
          <div className="pulse-list">
            {resources.map((resource) => (
              <div
                className={`pulse-row${resource.percentage >= 80 ? ' amber' : ''}`}
                key={resource.name}
              >
                <span>
                  <i />
                  {resource.name}
                </span>
                <span className="muted">
                  {resource.percentage}% · {formatCompact(resource.used)}/{formatCompact(resource.total)}{' '}
                  {resource.unit}
                </span>
              </div>
            ))}
          </div>
        </Panel>
      </div>

      <div className="dash-bottom">
        <Panel
          title="活跃 Agent"
          sub="近 7 日调用量排行"
          tools={
            <Link className="btn btn-ghost btn-sm" to="/agents">
              查看全部
            </Link>
          }
          flush
        >
          {topAgents.length ? (
            <div className="agent-rank">
              {topAgents.slice(0, 5).map((agent) => (
                <div className="agent-rank-row" key={agent.agentId}>
                  <span className="cell-avatar">{agent.agentName.charAt(0)}</span>
                  <span className="agent-rank-name">{agent.agentName}</span>
                  <span className="bar-track">
                    <span
                      className="bar-fill"
                      style={{ width: `${Math.max(6, Math.min(100, (agent.calls / maxAgentCalls) * 100))}%` }}
                    />
                  </span>
                  <span className="muted">{agent.successRate.toFixed(1)}% 成功率</span>
                  <span className="muted">{agent.calls.toLocaleString()}</span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="暂无 Agent 调用数据" description="接口暂未返回 Agent 排行。" />
          )}
        </Panel>

        <Panel
          title="近期事件"
          sub="来自系统告警的关键动态"
          tools={
            <Link className="btn btn-ghost btn-sm" to="/system/audit">
              审计日志
            </Link>
          }
          flush
        >
          {alerts.length ? (
            <div className="events">
              {alerts.slice(0, 5).map((alert) => (
                <div className="event-row" key={alert.id}>
                  <span className={`event-icon ${alertTone(alert)}`}>
                    {alert.status === 'resolved' ? (
                      <CheckCircle2 className="icon" aria-hidden="true" />
                    ) : alert.level === 'info' ? (
                      <Info className="icon" aria-hidden="true" />
                    ) : (
                      <AlertTriangle className="icon" aria-hidden="true" />
                    )}
                  </span>
                  <div className="event-body">
                    <p>
                      <strong>{ALERT_LEVEL_LABELS[alert.level]}</strong> {alert.message}
                    </p>
                    <time>
                      {alert.time} · {ALERT_STATUS_LABELS[alert.status]}
                    </time>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="暂无近期事件" description="系统运行平稳，暂无告警事件。" />
          )}
        </Panel>
      </div>
    </>
  )
}
