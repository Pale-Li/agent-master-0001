import { useEffect, useState } from 'react'
import { Activity, AlertTriangle, CheckCircle2, Cpu, Gauge, Layers, TrendingUp } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { EmptyState } from '@/components/dawn/EmptyState'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { BarChart, DonutChart } from '@/components/charts/Charts'
import { CHART_PALETTE, LEGEND_DOT_CLASSES, formatCompact } from '@/components/charts/chartUtils'
import { analyticsService } from '@/services/analytics'
import type { UsageStats } from '@/services/types/analytics'
import { AnalyticsTabs } from './AnalyticsTabs'

type Period = '7d' | '30d' | 'month'

const PERIODS: Array<{ value: Period; label: string }> = [
  { value: '7d', label: '近 7 天' },
  { value: '30d', label: '近 30 天' },
  { value: 'month', label: '本月' },
]

function toDateString(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function dateRange(period: Period) {
  const end = new Date()
  const start = new Date()
  if (period === '7d') start.setDate(end.getDate() - 6)
  else if (period === '30d') start.setDate(end.getDate() - 29)
  else start.setDate(1)
  return { startDate: toDateString(start), endDate: toDateString(end) }
}

function shortDate(value: string) {
  const parts = value.split('-')
  return parts.length >= 3 ? `${parts[1]}/${parts[2]}` : value
}

export default function AnalyticsUsage() {
  const [stats, setStats] = useState<UsageStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [period, setPeriod] = useState<Period>('7d')

  useEffect(() => {
    const loadStats = async () => {
      setLoading(true)
      setError('')
      try {
        const data = await analyticsService.getUsageStats(dateRange(period))
        setStats(data)
      } catch {
        setError('使用量数据加载失败，请稍后重试。')
      } finally {
        setLoading(false)
      }
    }
    void loadStats()
  }, [period])

  const header = (
    <PageHeader
      title="数据统计"
      sub="从使用量、成本与效果三个维度观察平台运行情况，辅助容量规划与优化决策。"
      actions={
        <div className="segmented">
          {PERIODS.map((item) => (
            <button
              key={item.value}
              type="button"
              className={period === item.value ? 'is-active' : ''}
              onClick={() => setPeriod(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
      }
    />
  )

  if (loading) {
    return (
      <>
        {header}
        <AnalyticsTabs />
        <Panel>
          <div className="muted">正在加载使用量数据…</div>
        </Panel>
      </>
    )
  }

  if (!stats) {
    return (
      <>
        {header}
        <AnalyticsTabs />
        {error ? <InfoBanner tone="warn">{error}</InfoBanner> : <Panel><div className="muted">暂无使用量数据。</div></Panel>}
      </>
    )
  }

  const { overview, daily, byAgent, byModel } = stats
  const callPoints = daily.map((item) => ({ label: shortDate(item.date), value: item.calls }))
  const dailyFirstCalls = daily[0]?.calls ?? 0
  const dailyLastCalls = daily[daily.length - 1]?.calls ?? 0
  const callChange = dailyFirstCalls > 0 ? ((dailyLastCalls - dailyFirstCalls) / dailyFirstCalls) * 100 : 0
  const peakDay = daily.length
    ? daily.reduce((peak, item) => (item.calls > peak.calls ? item : peak), daily[0])
    : null
  const sortedModels = [...byModel].sort((a, b) => b.calls - a.calls)
  const topModel = sortedModels[0] ?? null
  const modelTotalCalls = byModel.reduce((sum, item) => sum + item.calls, 0)
  const topModelShare = topModel && modelTotalCalls > 0 ? (topModel.calls / modelTotalCalls) * 100 : 0
  const sortedAgents = [...byAgent].sort((a, b) => b.calls - a.calls)
  const agentTotalCalls = byAgent.reduce((sum, item) => sum + item.calls, 0)
  const agentSlices = sortedAgents.map((agent, index) => ({
    label: agent.agentName,
    value: agent.calls,
    color: CHART_PALETTE[index % CHART_PALETTE.length],
  }))
  const lowestAgent = byAgent.length
    ? [...byAgent].sort((a, b) => a.successRate - b.successRate)[0]
    : null
  const periodLabel = overview.period || `${dateRange(period).startDate} ~ ${dateRange(period).endDate}`

  return (
    <>
      {header}
      <AnalyticsTabs />
      {error ? <InfoBanner tone="warn">{error}</InfoBanner> : null}

      <div className="stat-band">
        <div className="stat-card">
          <div className="stat-label">
            <Activity className="icon" aria-hidden="true" />
            总调用量
          </div>
          <div className="stat-value">{overview.totalCalls.toLocaleString()}</div>
          <div className={`stat-delta${callChange < 0 ? ' amber' : ''}`}>
            末日较首日 {callChange >= 0 ? '+' : ''}
            {callChange.toFixed(1)}%
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">
            <Layers className="icon" aria-hidden="true" />
            Token 消耗
          </div>
          <div className="stat-value">{formatCompact(overview.totalTokens)}</div>
          <div className="stat-delta">
            日均 {formatCompact(overview.totalTokens / Math.max(daily.length, 1))}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">
            <Gauge className="icon" aria-hidden="true" />
            平均响应时间
          </div>
          <div className="stat-value">{overview.avgResponseTime.toFixed(2)}s</div>
          <div className="stat-delta slate">覆盖 {daily.length} 天数据</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">
            <CheckCircle2 className="icon" aria-hidden="true" />
            平均成功率
          </div>
          <div className="stat-value">{overview.successRate.toFixed(1)}%</div>
          <div className="stat-delta">统计周期 {periodLabel}</div>
        </div>
      </div>

      <div className="split-layout">
        <Panel title="调用量趋势" sub={`近 ${daily.length} 日每日调用次数`}>
          {callPoints.length ? (
            <BarChart data={callPoints} height={220} ariaLabel="每日调用量柱状图" />
          ) : (
            <EmptyState title="暂无调用趋势" description="接口暂未返回每日调用数据。" />
          )}
        </Panel>

        <Panel title="模型用量排行" sub="按调用次数占比">
          {sortedModels.length ? (
            <div className="agent-rank">
              {sortedModels.slice(0, 5).map((model) => {
                const percentage = modelTotalCalls > 0 ? (model.calls / modelTotalCalls) * 100 : 0
                return (
                  <div className="agent-rank-row agent-rank-row--analytics" key={model.modelId}>
                    <span className="agent-rank-name">{model.modelName}</span>
                    <span className="bar-track">
                      <span
                        className="bar-fill"
                        style={{ width: `${Math.max(4, Math.min(100, percentage))}%` }}
                      />
                    </span>
                    <span className="muted">{model.calls.toLocaleString()} 次</span>
                    <span className="muted">{percentage.toFixed(1)}%</span>
                  </div>
                )
              })}
            </div>
          ) : (
            <EmptyState title="暂无模型用量" description="接口暂未返回模型调用数据。" />
          )}
        </Panel>
      </div>

      <div className="grid-2 mt-18">
        <Panel title="Agent 调用分布" sub="各 Agent 调用量占比">
          {agentSlices.length ? (
            <div className="donut-wrap">
              <DonutChart
                slices={agentSlices}
                centerValue={agentTotalCalls.toLocaleString()}
                centerLabel="Agent 调用合计"
                ariaLabel="Agent 调用分布"
              />
              <div className="legend-list">
                {sortedAgents.map((agent, index) => (
                  <div className="legend-row" key={agent.agentId}>
                    <span className="legend-name">
                      <i className={`legend-dot ${LEGEND_DOT_CLASSES[index] ?? ''}`} />
                      {agent.agentName}
                    </span>
                    <strong>
                      {agentTotalCalls > 0 ? ((agent.calls / agentTotalCalls) * 100).toFixed(0) : 0}%
                    </strong>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <EmptyState title="暂无 Agent 调用数据" description="接口暂未返回 Agent 维度统计。" />
          )}
        </Panel>

        <Panel title="使用洞察" sub="系统根据当前周期数据生成">
          <div className="option-list">
            {peakDay ? (
              <div className="option-row">
                <span className="inline">
                  <TrendingUp className="icon" aria-hidden="true" />
                  {shortDate(peakDay.date)} 调用量达到周期峰值 {peakDay.calls.toLocaleString()} 次
                </span>
                <span className="badge badge--teal">增长</span>
              </div>
            ) : null}
            {topModel ? (
              <div className="option-row">
                <span className="inline">
                  <Cpu className="icon" aria-hidden="true" />
                  {topModel.modelName} 承接了 {topModelShare.toFixed(1)}% 的模型调用
                </span>
                <span className="badge badge--azure">稳定</span>
              </div>
            ) : null}
            {lowestAgent ? (
              <div className="option-row">
                <span className="inline">
                  <AlertTriangle className="icon" aria-hidden="true" />
                  {lowestAgent.successRate >= 95
                    ? `全部 Agent 成功率均在 95% 以上，最低为 ${lowestAgent.agentName} ${lowestAgent.successRate.toFixed(1)}%`
                    : `${lowestAgent.agentName} 成功率偏低（${lowestAgent.successRate.toFixed(1)}%），建议检查`}
                </span>
                <span className={`badge ${lowestAgent.successRate >= 95 ? 'badge--teal' : 'badge--amber'}`}>
                  {lowestAgent.successRate >= 95 ? '稳定' : '关注'}
                </span>
              </div>
            ) : null}
            {!peakDay && !topModel && !lowestAgent ? <span className="muted">暂无足够数据生成洞察。</span> : null}
          </div>
        </Panel>
      </div>

      <Panel className="mt-18" title="Agent 使用明细" sub="按 Agent 维度查看调用量、Token 消耗与成功率">
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Agent</th>
                <th>调用量</th>
                <th>Token 消耗</th>
                <th>费用</th>
                <th>成功率</th>
              </tr>
            </thead>
            <tbody>
              {sortedAgents.map((agent) => (
                <tr key={agent.agentId}>
                  <td>{agent.agentName}</td>
                  <td>{agent.calls.toLocaleString()}</td>
                  <td>{formatCompact(agent.tokens)}</td>
                  <td>¥{agent.cost.toFixed(2)}</td>
                  <td>{agent.successRate.toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {sortedAgents.length === 0 ? <EmptyState title="暂无明细" description="接口暂未返回 Agent 使用明细。" /> : null}
      </Panel>
    </>
  )
}
