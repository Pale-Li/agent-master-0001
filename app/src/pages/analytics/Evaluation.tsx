import { useEffect, useState } from 'react'
import { AlertTriangle, Lightbulb, MessageSquare, Star, ThumbsDown, ThumbsUp } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { EmptyState } from '@/components/dawn/EmptyState'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { analyticsService } from '@/services/analytics'
import type { EvaluationDistribution, EvaluationImprovement, EvaluationStats } from '@/services/types/analytics'
import { AnalyticsTabs } from './AnalyticsTabs'

type Period = '7d' | '30d' | 'month'

const PERIODS: Array<{ value: Period; label: string }> = [
  { value: '7d', label: '近 7 天' },
  { value: '30d', label: '近 30 天' },
  { value: 'month', label: '本月' },
]

const PRIORITY: Record<EvaluationImprovement['priority'], { label: string; className: string }> = {
  high: { label: '高', className: 'badge--amber' },
  medium: { label: '中', className: 'badge--azure' },
  low: { label: '低', className: 'badge--slate' },
}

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

export default function AnalyticsEvaluation() {
  const [stats, setStats] = useState<EvaluationStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [period, setPeriod] = useState<Period>('7d')

  useEffect(() => {
    const loadStats = async () => {
      setLoading(true)
      setError('')
      try {
        const data = await analyticsService.getEvaluationStats(dateRange(period))
        setStats(data)
      } catch {
        setError('效果评估数据加载失败，请稍后重试。')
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
          <div className="muted">正在加载效果评估数据…</div>
        </Panel>
      </>
    )
  }

  if (!stats) {
    return (
      <>
        {header}
        <AnalyticsTabs />
        {error ? <InfoBanner tone="warn">{error}</InfoBanner> : <Panel><div className="muted">暂无效果评估数据。</div></Panel>}
      </>
    )
  }

  const { overview, distribution, byAgent, issues, improvements } = stats
  const totalEvaluations = overview.totalEvaluations
  const distributionRows = [5, 4, 3, 2, 1].map((score) => {
    const key = `score${score}` as keyof EvaluationDistribution
    const count = distribution[key] ?? 0
    return {
      score,
      count,
      percentage: totalEvaluations > 0 ? (count / totalEvaluations) * 100 : 0,
    }
  })
  const sortedAgents = [...byAgent].sort((a, b) => b.avgScore - a.avgScore)
  const bestAgent = sortedAgents[0] ?? null
  const periodLabel = overview.period || `${dateRange(period).startDate} ~ ${dateRange(period).endDate}`

  return (
    <>
      {header}
      <AnalyticsTabs />
      {error ? <InfoBanner tone="warn">{error}</InfoBanner> : null}

      <div className="stat-band">
        <div className="stat-card">
          <div className="stat-label">
            <Star className="icon" aria-hidden="true" />
            平均满意度
          </div>
          <div className="stat-value">
            {overview.avgSatisfaction.toFixed(1)}
            <small>/ 5</small>
          </div>
          <div className="stat-delta slate">
            {bestAgent ? `最高 ${bestAgent.agentName} ${bestAgent.avgScore.toFixed(1)} 分` : `周期 ${periodLabel}`}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">
            <MessageSquare className="icon" aria-hidden="true" />
            评价总数
          </div>
          <div className="stat-value">{totalEvaluations.toLocaleString()}</div>
          <div className="stat-delta slate">统计周期 {periodLabel}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">
            <ThumbsUp className="icon" aria-hidden="true" />
            好评率
          </div>
          <div className="stat-value">{overview.positiveRate.toFixed(1)}%</div>
          <div className="stat-delta">中性评价 {overview.neutralRate.toFixed(1)}%</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">
            <ThumbsDown className="icon" aria-hidden="true" />
            差评率
          </div>
          <div className="stat-value">{overview.negativeRate.toFixed(1)}%</div>
          <div className={`stat-delta${overview.negativeRate > 5 ? ' amber' : ''}`}>
            常见问题 {issues.length} 类
          </div>
        </div>
      </div>

      <div className="grid-2">
        <Panel title="评分分布" sub="按 1–5 星统计的评价数量与占比">
          <div className="stack-sm">
            {distributionRows.map((row) => (
              <div key={row.score}>
                <div className="kv-row">
                  <dt>
                    {row.score} 星
                  </dt>
                  <dd>
                    {row.count.toLocaleString()}
                    <span className="muted">（{row.percentage.toFixed(1)}%）</span>
                  </dd>
                </div>
                <span className="bar-track mt-8" style={{ display: 'block' }}>
                  <span
                    className={`bar-fill${row.score >= 4 ? ' teal' : row.score === 3 ? '' : ' amber'}`}
                    style={{ width: `${Math.max(2, Math.min(100, row.percentage))}%` }}
                  />
                </span>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Agent 评估明细" sub="按平均评分从高到低排序">
          {sortedAgents.length ? (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Agent</th>
                    <th>平均评分</th>
                    <th>好评率</th>
                    <th>评价数</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedAgents.map((agent) => (
                    <tr key={agent.agentId}>
                      <td>{agent.agentName}</td>
                      <td>{agent.avgScore.toFixed(1)}</td>
                      <td>{agent.positiveRate.toFixed(1)}%</td>
                      <td>{agent.evaluations.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="暂无评估记录" description="接口暂未返回 Agent 评估数据。" />
          )}
        </Panel>
      </div>

      <div className="grid-2 mt-18">
        <Panel title="常见问题" sub="用户反馈中出现频次较高的问题类型">
          {issues.length ? (
            <div className="option-list">
              {issues.map((issue) => (
                <div className="option-row" key={issue.issue}>
                  <span className="inline">
                    <AlertTriangle className="icon" aria-hidden="true" />
                    {issue.issue}
                    <span className="muted">出现 {issue.count} 次</span>
                  </span>
                  <span className={`badge ${issue.percentage >= 20 ? 'badge--amber' : 'badge--slate'}`}>
                    {issue.percentage.toFixed(1)}%
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState title="暂无常见问题" description="当前周期未归集到问题反馈。" />
          )}
        </Panel>

        <Panel title="改进建议" sub="根据评价内容整理出的优化方向">
          {improvements.length ? (
            <div className="option-list">
              {improvements.map((improvement) => {
                const priority = PRIORITY[improvement.priority]
                return (
                  <div className="option-row" key={improvement.suggestion}>
                    <span className="inline">
                      <Lightbulb className="icon" aria-hidden="true" />
                      {improvement.suggestion}
                      <span className="muted">{improvement.mentions} 次提及</span>
                    </span>
                    <span className={`badge ${priority.className}`}>{priority.label}</span>
                  </div>
                )
              })}
            </div>
          ) : (
            <EmptyState title="暂无改进建议" description="当前周期未生成改进建议。" />
          )}
        </Panel>
      </div>
    </>
  )
}
