import { useEffect, useState } from 'react'
import { CalendarDays, Download, ShieldCheck, TrendingUp, Wallet } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { EmptyState } from '@/components/dawn/EmptyState'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { useToast } from '@/components/dawn/Toast'
import { LineChart } from '@/components/charts/Charts'
import { analyticsService } from '@/services/analytics'
import type { CostStats } from '@/services/types/analytics'
import { AnalyticsTabs } from './AnalyticsTabs'

type Period = 'month' | 'last-month' | 'quarter' | 'year'

const PERIODS: Array<{ value: Period; label: string }> = [
  { value: 'month', label: '本月' },
  { value: 'last-month', label: '上月' },
  { value: 'quarter', label: '本季度' },
  { value: 'year', label: '本年' },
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
  if (period === 'last-month') {
    start.setMonth(start.getMonth() - 1, 1)
    end.setMonth(0, 1)
    end.setFullYear(start.getFullYear(), start.getMonth() + 1, 0)
  } else if (period === 'quarter') {
    start.setMonth(Math.floor(start.getMonth() / 3) * 3, 1)
  } else if (period === 'year') {
    start.setMonth(0, 1)
  } else {
    start.setDate(1)
  }
  return { startDate: toDateString(start), endDate: toDateString(end) }
}

function shortDate(value: string) {
  const parts = value.split('-')
  return parts.length >= 3 ? `${parts[1]}/${parts[2]}` : value
}

function downloadCostCsv(stats: CostStats) {
  const header = '日期,总费用,模型费用,工具费用,存储费用,其他费用'
  const lines = stats.daily.map((item) =>
    [item.date, item.total, item.model, item.tool, item.storage, item.other].join(','),
  )
  const blob = new Blob([`\ufeff${header}\n${lines.join('\n')}`], {
    type: 'text/csv;charset=utf-8',
  })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `cost-report-${toDateString(new Date())}.csv`
  anchor.click()
  URL.revokeObjectURL(url)
}

export default function AnalyticsCosts() {
  const showToast = useToast()
  const [stats, setStats] = useState<CostStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [period, setPeriod] = useState<Period>('month')

  useEffect(() => {
    const loadStats = async () => {
      setLoading(true)
      setError('')
      try {
        const data = await analyticsService.getCostStats(dateRange(period))
        setStats(data)
      } catch {
        setError('成本数据加载失败，请稍后重试。')
      } finally {
        setLoading(false)
      }
    }
    void loadStats()
  }, [period])

  const handleExport = () => {
    if (!stats) return
    try {
      downloadCostCsv(stats)
      showToast('成本报表已导出')
    } catch {
      showToast('导出失败，请稍后重试', 'warn')
    }
  }

  const header = (
    <PageHeader
      title="数据统计"
      sub="从使用量、成本与效果三个维度观察平台运行情况，辅助容量规划与优化决策。"
      actions={
        <div className="inline gap-8">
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
          <button className="btn btn-ghost btn-sm" type="button" onClick={handleExport} disabled={!stats}>
            <Download className="icon" aria-hidden="true" />
            <span>导出报表</span>
          </button>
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
          <div className="muted">正在加载成本数据…</div>
        </Panel>
      </>
    )
  }

  if (!stats) {
    return (
      <>
        {header}
        <AnalyticsTabs />
        {error ? <InfoBanner tone="warn">{error}</InfoBanner> : <Panel><div className="muted">暂无成本数据。</div></Panel>}
      </>
    )
  }

  const { overview, daily, byModel, byAgent, trend } = stats
  const dailyAvgCost = daily.length ? overview.totalCost / daily.length : 0
  const costPoints = daily.map((item) => ({ label: shortDate(item.date), value: item.total }))
  const sortedModels = [...byModel].sort((a, b) => b.cost - a.cost)
  const composition = [
    { label: '模型调用', value: overview.modelCost },
    { label: '工具调用', value: overview.toolCost },
    { label: '存储空间', value: overview.storageCost },
    { label: '其他费用', value: overview.otherCost },
  ]
  const sortedAgents = [...byAgent].sort((a, b) => b.cost - a.cost)
  const modelCostShare =
    overview.totalCost > 0 ? (overview.modelCost / overview.totalCost) * 100 : 0
  const changeLabel = `${trend.change >= 0 ? '+' : ''}${trend.change.toFixed(1)}%`
  const periodLabel = PERIODS.find((item) => item.value === period)?.label ?? '本期'

  return (
    <>
      {header}
      <AnalyticsTabs />
      {error ? <InfoBanner tone="warn">{error}</InfoBanner> : null}

      <div className="stat-band">
        <div className="stat-card">
          <div className="stat-label">
            <Wallet className="icon" aria-hidden="true" />
            {periodLabel}费用
          </div>
          <div className="stat-value">¥{overview.totalCost.toFixed(2)}</div>
          <div className={`stat-delta${trend.change > 0 ? ' amber' : ''}`}>较上期 {changeLabel}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">
            <CalendarDays className="icon" aria-hidden="true" />
            日均费用
          </div>
          <div className="stat-value">¥{dailyAvgCost.toFixed(2)}</div>
          <div className="stat-delta slate">基于 {daily.length} 天数据</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">
            <TrendingUp className="icon" aria-hidden="true" />
            预计费用
          </div>
          <div className="stat-value">¥{trend.forecast.toFixed(2)}</div>
          <div className="stat-delta slate">基于当前趋势预测</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">
            <ShieldCheck className="icon" aria-hidden="true" />
            模型费用
          </div>
          <div className="stat-value">¥{overview.modelCost.toFixed(2)}</div>
          <div className="stat-delta slate">占总成本 {modelCostShare.toFixed(1)}%</div>
        </div>
      </div>

      <div className="split-layout">
        <Panel title="成本趋势" sub={`近 ${daily.length} 日每日费用（CNY）`}>
          {costPoints.length ? (
            <LineChart
              data={costPoints}
              height={210}
              ariaLabel="每日成本趋势"
              formatValue={(value) => `¥${Math.round(value).toLocaleString()}`}
            />
          ) : (
            <EmptyState title="暂无成本趋势" description="接口暂未返回每日费用数据。" />
          )}
        </Panel>

        <div className="stack">
          <Panel title="模型成本明细">
            {sortedModels.length ? (
              <dl className="kv-list">
                {sortedModels.map((model) => (
                  <div className="kv-row" key={model.modelId}>
                    <dt>{model.modelName}</dt>
                    <dd>
                      ¥{model.cost.toFixed(2)}（{model.percentage.toFixed(1)}%）
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <EmptyState title="暂无模型成本" description="接口暂未返回模型费用明细。" />
            )}
          </Panel>

          <Panel title="费用构成" sub="按费用类型拆分当前周期总成本">
            <dl className="kv-list">
              {composition.map((item) => (
                <div className="kv-row" key={item.label}>
                  <dt>{item.label}</dt>
                  <dd>
                    ¥{item.value.toFixed(2)}
                    <span className="muted">
                      （{overview.totalCost > 0 ? ((item.value / overview.totalCost) * 100).toFixed(1) : '0.0'}%）
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
          </Panel>
        </div>
      </div>

      <Panel className="mt-18" title="Agent 成本明细" sub="按 Agent 维度查看费用与占比">
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Agent</th>
                <th>费用</th>
                <th>占比</th>
              </tr>
            </thead>
            <tbody>
              {sortedAgents.map((agent) => (
                <tr key={agent.agentId}>
                  <td>{agent.agentName}</td>
                  <td>¥{agent.cost.toFixed(2)}</td>
                  <td>
                    <div className="inline gap-8">
                      <span className="bar-track" style={{ width: 140 }}>
                        <span
                          className="bar-fill"
                          style={{ width: `${Math.max(3, Math.min(100, agent.percentage))}%` }}
                        />
                      </span>
                      <span>{agent.percentage.toFixed(1)}%</span>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {sortedAgents.length === 0 ? <EmptyState title="暂无 Agent 成本" description="接口暂未返回 Agent 费用明细。" /> : null}
      </Panel>
    </>
  )
}
