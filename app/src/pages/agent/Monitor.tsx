import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Layers,
  MessageSquare,
  RefreshCw,
} from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { EmptyState } from '@/components/dawn/EmptyState'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { useToast } from '@/components/dawn/Toast'
import { agentService } from '@/services/agent'
import type { AgentRead } from '@/services/agent'
import { AgentBackLink, StatusBadge } from './shared-ui'
import {
  formatDateTime,
  formatNumber,
  modelLabel,
  ratePercent,
  statusMeta,
  useModels,
} from './shared'

type Range = '24h' | '7d'

const CHART_LEFT = 44
const CHART_RIGHT = 642
const CHART_TOP = 14
const CHART_BOTTOM = 162

const X_LABELS: Record<Range, string[]> = {
  '24h': ['00:00', '04:00', '08:00', '12:00', '16:00', '20:00', '现在'],
  '7d': ['第 1 天', '第 2 天', '第 3 天', '第 4 天', '第 5 天', '第 6 天', '今天'],
}

const WEIGHTS: Record<Range, number[]> = {
  '24h': [0.12, 0.11, 0.15, 0.19, 0.17, 0.15, 0.11],
  '7d': [0.11, 0.12, 0.14, 0.17, 0.16, 0.15, 0.15],
}

function buildSeries(total: number, range: Range): number[] {
  return WEIGHTS[range].map((weight) => Math.round(total * weight))
}

export default function AgentMonitor() {
  const { id } = useParams<{ id: string }>()
  const toast = useToast()
  const models = useModels()

  const [agent, setAgent] = useState<AgentRead | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [range, setRange] = useState<Range>('24h')

  const loadAgent = useCallback(async () => {
    if (!id) return
    setLoading(true)
    try {
      const agentData = await agentService.getAgent(Number(id))
      setAgent(agentData)
    } catch (error) {
      console.error('加载监控数据失败:', error)
      toast('加载监控数据失败，请稍后重试', 'warn')
    } finally {
      setLoading(false)
    }
  }, [id, toast])

  useEffect(() => {
    void loadAgent()
  }, [loadAgent])

  const handleRefresh = async () => {
    if (!id) return
    setRefreshing(true)
    try {
      const agentData = await agentService.getAgent(Number(id))
      setAgent(agentData)
      toast('监控数据已刷新')
    } catch (error) {
      console.error('刷新监控数据失败:', error)
      toast('刷新失败，请稍后重试', 'warn')
    } finally {
      setRefreshing(false)
    }
  }

  if (loading) {
    return (
      <>
        <AgentBackLink to={id ? `/agents/${id}` : '/agents'} label="返回 Agent 详情" />
        <div className="panel">
          <div className="panel-body muted">加载中…</div>
        </div>
      </>
    )
  }

  if (!agent) {
    return (
      <>
        <AgentBackLink to="/agents" label="返回 Agent 管理" />
        <EmptyState title="未找到 Agent" description="该 Agent 可能已被删除，或当前账号没有访问权限。" />
      </>
    )
  }

  const rawRate = agent.success_rate
  const rate = rawRate > 0 && rawRate <= 1 ? rawRate * 100 : rawRate
  const calls = agent.call_count_7d || 0
  const errorCount = Math.max(0, Math.round(calls * (1 - rate / 100)))
  const dailyAverage = Math.round(calls / 7)
  const rangeTotal = range === '7d' ? calls : calls / 7
  const series = buildSeries(rangeTotal, range)
  const maxValue = Math.max(1, ...series)
  const points = series.map((value, index) => ({
    x: CHART_LEFT + (index / (series.length - 1)) * (CHART_RIGHT - CHART_LEFT),
    y: CHART_BOTTOM - (value / maxValue) * (CHART_BOTTOM - CHART_TOP),
  }))
  const linePath = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
    .join(' ')
  const areaPath = `${linePath} L${CHART_RIGHT} ${CHART_BOTTOM} L${CHART_LEFT} ${CHART_BOTTOM} Z`
  const gridValues = [1, 0.75, 0.5, 0.25, 0]
  const xLabels = X_LABELS[range]
  const status = statusMeta(agent.status)

  return (
    <>
      <AgentBackLink to={`/agents/${agent.id}`} label="返回 Agent 详情" />
      <PageHeader
        title="运行监控"
        sub={`${agent.name} 最近 7 日的调用表现与健康状态。`}
        actions={
          <>
            <button
              className="btn btn-ghost"
              type="button"
              disabled={refreshing}
              onClick={() => void handleRefresh()}
            >
              <RefreshCw className="icon" aria-hidden="true" />
              <span>{refreshing ? '刷新中…' : '刷新数据'}</span>
            </button>
            <Link className="btn btn-primary" to={`/agents/${agent.id}/test`}>
              <MessageSquare className="icon" aria-hidden="true" />
              <span>对话测试</span>
            </Link>
          </>
        }
      />

      <div className="stat-band">
        <div className="stat-card">
          <div className="stat-label">
            <CheckCircle2 className="icon" aria-hidden="true" />
            成功率
          </div>
          <div className="stat-value">{ratePercent(agent.success_rate)}</div>
          <div className="stat-delta">按近 7 日数据</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">
            <Activity className="icon" aria-hidden="true" />
            近 7 日调用
          </div>
          <div className="stat-value">{formatNumber(calls)}</div>
          <div className="stat-delta">日均 {formatNumber(dailyAverage)} 次</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">
            <Layers className="icon" aria-hidden="true" />
            当前版本
          </div>
          <div className="stat-value">{agent.version || '-'}</div>
          <div className="stat-delta slate">{status.label}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">
            <AlertTriangle className="icon" aria-hidden="true" />
            异常请求
          </div>
          <div className="stat-value">{formatNumber(errorCount)}</div>
          <div className={`stat-delta${errorCount > 0 ? ' amber' : ''}`}>
            {errorCount > 0 ? '按成功率估算' : '未发现明显异常'}
          </div>
        </div>
      </div>

      <InfoBanner>
        演示提示：调用趋势与耗时分布由本地规则合成，仅用于展示监控界面；接入监控接口后将显示真实数据。
      </InfoBanner>

      <div className="split-layout">
        <div className="stack">
          <Panel
            title="调用趋势"
            sub={range === '24h' ? '按 4 小时聚合的调用次数' : '按天聚合的调用次数'}
            tools={
              <div className="segmented" role="group" aria-label="选择时间范围">
                <button
                  type="button"
                  className={range === '24h' ? 'is-active' : ''}
                  onClick={() => setRange('24h')}
                >
                  近 24 小时
                </button>
                <button
                  type="button"
                  className={range === '7d' ? 'is-active' : ''}
                  onClick={() => setRange('7d')}
                >
                  近 7 天
                </button>
              </div>
            }
          >
            <svg className="chart-svg" viewBox="0 0 660 190" role="img" aria-label="调用趋势图">
              {gridValues.map((fraction) => {
                const y = CHART_BOTTOM - fraction * (CHART_BOTTOM - CHART_TOP)
                return (
                  <g key={fraction}>
                    <line
                      x1={CHART_LEFT}
                      y1={y}
                      x2={CHART_RIGHT}
                      y2={y}
                      stroke="#dbe9f6"
                      strokeWidth={1}
                      strokeDasharray="3 4"
                    />
                    <text className="chart-axis-label" x={36} y={y + 3.5} textAnchor="end">
                      {formatNumber(Math.round(maxValue * fraction))}
                    </text>
                  </g>
                )
              })}
              {points.map((point, index) => (
                <text
                  key={xLabels[index]}
                  className="chart-axis-label"
                  x={point.x.toFixed(1)}
                  y={182}
                  textAnchor="middle"
                >
                  {xLabels[index]}
                </text>
              ))}
              <path d={areaPath} fill="#1565d8" fillOpacity={0.1} />
              <path
                d={linePath}
                fill="none"
                stroke="#1565d8"
                strokeWidth={2.4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {points.map((point, index) => (
                <circle
                  key={`point-${xLabels[index]}`}
                  cx={point.x}
                  cy={point.y}
                  r={2.6}
                  fill="#ffffff"
                  stroke="#1565d8"
                  strokeWidth={1.8}
                />
              ))}
            </svg>
            <div className="chart-legend mt-8">
              <span className="legend-item">
                <i className="legend-dot" />
                调用量
              </span>
              <span className="hint">基于真实近 7 日调用量按比例估算</span>
            </div>
          </Panel>

          <Panel
            title="最近运行记录"
            sub="最新会话执行结果"
            tools={
              <Link className="btn btn-ghost btn-sm" to="/conversations">
                查看全部会话
              </Link>
            }
          >
            <EmptyState
              title="暂无运行记录"
              description="后端暂未提供 Agent 执行明细接口，接入后可在此展示最新会话的时间、结果、耗时与 Tokens。"
            />
          </Panel>
        </div>

        <aside className="sticky-side">
          <Panel title="当前状态">
            <dl className="kv-list">
              <div className="kv-row">
                <dt>运行状态</dt>
                <dd>
                  <StatusBadge status={agent.status} />
                </dd>
              </div>
              <div className="kv-row">
                <dt>当前版本</dt>
                <dd>
                  <span className="code">{agent.version || '-'}</span>
                </dd>
              </div>
              <div className="kv-row">
                <dt>绑定模型</dt>
                <dd>{modelLabel(models, agent.model_id)}</dd>
              </div>
              <div className="kv-row">
                <dt>创建时间</dt>
                <dd>{formatDateTime(agent.created_at)}</dd>
              </div>
              <div className="kv-row">
                <dt>最近更新</dt>
                <dd>{formatDateTime(agent.updated_at)}</dd>
              </div>
              <div className="kv-row">
                <dt>近 7 日调用</dt>
                <dd>{formatNumber(calls)}</dd>
              </div>
            </dl>
            <div className="mt-12">
              <InfoBanner tone={errorCount > 0 ? 'warn' : 'success'}>
                {errorCount > 0
                  ? `按成功率估算约有 ${formatNumber(errorCount)} 次异常请求，建议结合对话日志进一步排查。`
                  : '近期未发现明显异常请求。'}
              </InfoBanner>
            </div>
          </Panel>

          <Panel title="耗时分布" sub="按响应时间区间统计">
            <p className="hint">
              后端未提供逐次耗时明细，暂无耗时分布数据。接入监控明细后可按响应时间区间展示。
            </p>
          </Panel>
        </aside>
      </div>
    </>
  )
}
