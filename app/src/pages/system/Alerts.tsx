import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCheck,
  Info,
  Mail,
  Pencil,
  Plus,
  Search,
  Webhook,
} from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { EmptyState } from '@/components/dawn/EmptyState'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { Modal } from '@/components/dawn/Modal'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { mockSystemService } from '@/services/mock/system'

interface AlertRow {
  id: string
  type: 'error' | 'warning' | 'info' | string
  title: string
  message: string
  source: string
  severity: 'low' | 'medium' | 'high' | 'critical' | string
  status: 'active' | 'acknowledged' | 'resolved' | string
  count: number
  firstOccurredAt: string
  lastOccurredAt: string
  acknowledgedBy: string | null
  acknowledgedAt?: string
  resolvedAt?: string
}

interface AlertService {
  getSystemAlerts(params?: { status?: string; severity?: string }): Promise<AlertRow[]>
  acknowledgeAlert(id: string): Promise<void>
  resolveAlert(id: string): Promise<void>
}

const systemApi = mockSystemService as unknown as AlertService

interface AlertRuleRow {
  id: string
  name: string
  target: string
  condition: string
  channel: string
  lastTriggered: string
  enabled: boolean
}

const INITIAL_RULES: AlertRuleRow[] = [
  { id: "rule-1", name: "Agent 成功率下降", target: "智能客服助手", condition: "成功率 < 90%，持续 5 分钟", channel: "邮件、站内消息", lastTriggered: "12-17 16:08", enabled: true },
  { id: "rule-2", name: "响应延迟过高", target: "全部 Agent", condition: "平均响应 > 3 秒，持续 3 分钟", channel: "站内消息", lastTriggered: "12-16 11:24", enabled: true },
  { id: "rule-3", name: "异常请求激增", target: "全部 Agent", condition: "异常请求 > 20 次/小时", channel: "邮件", lastTriggered: "12-15 09:40", enabled: true },
  { id: "rule-4", name: "模型调用限额", target: "全部模型", condition: "日调用量 > 50,000", channel: "站内消息", lastTriggered: "—", enabled: false },
  { id: "rule-5", name: "知识库索引失败", target: "全部知识库", condition: "文档处理失败", channel: "邮件、站内消息", lastTriggered: "12-12 14:02", enabled: true },
]

const STATUS_FILTERS = [
  { value: 'all', label: '全部' },
  { value: 'active', label: '活跃' },
  { value: 'acknowledged', label: '已确认' },
  { value: 'resolved', label: '已解决' },
]

const SEVERITY_META: Record<string, { label: string; tone: string }> = {
  critical: { label: '严重', tone: 'amber' },
  high: { label: '高', tone: 'amber' },
  medium: { label: '中', tone: 'azure' },
  low: { label: '低', tone: 'slate' },
}

function severityMeta(severity: string): { label: string; tone: string } {
  return SEVERITY_META[severity] ?? { label: severity || '未知', tone: 'slate' }
}

function statusMeta(status: string): { label: string; tone: string } {
  switch (status) {
    case 'active':
      return { label: '活跃', tone: 'amber' }
    case 'acknowledged':
      return { label: '已确认', tone: 'azure' }
    case 'resolved':
      return { label: '已解决', tone: 'teal' }
    default:
      return { label: status || '未知', tone: 'slate' }
  }
}

function formatDateTime(value?: string): string {
  if (!value) return '-'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false })
}

export default function SystemAlerts() {
  const toast = useToast()
  const { user } = useAuth()
  const [alerts, setAlerts] = useState<AlertRow[]>([])
  const [loading, setLoading] = useState(true)
  const [status, setStatus] = useState('all')
  const [severity, setSeverity] = useState('all')
  const [search, setSearch] = useState('')
  const [ruleOpen, setRuleOpen] = useState(false)
  const [rules, setRules] = useState<AlertRuleRow[]>(INITIAL_RULES)
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null)
  const [ruleForm, setRuleForm] = useState({
    name: '',
    target: '全部 Agent',
    condition: '',
    channel: '邮件、站内消息',
    enabled: true,
  })

  const currentUserName = user?.username ?? '未登录'
  const currentRole = user?.roles?.[0]?.name ?? (user?.is_superuser ? '超级管理员' : '成员')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    void (async () => {
      try {
        const data = await systemApi.getSystemAlerts()
        if (!cancelled) setAlerts(Array.isArray(data) ? data : [])
      } catch {
        if (!cancelled) toast('加载告警列表失败，请稍后重试', 'warn')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [toast])

  const stats = useMemo(
    () => ({
      active: alerts.filter((item) => item.status === 'active').length,
      acknowledged: alerts.filter((item) => item.status === 'acknowledged').length,
      resolved: alerts.filter((item) => item.status === 'resolved').length,
      total: alerts.length,
    }),
    [alerts],
  )

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase()
    return alerts.filter((item) => {
      if (status !== 'all' && item.status !== status) return false
      if (severity !== 'all' && item.severity !== severity) return false
      if (!keyword) return true
      return (
        item.title.toLowerCase().includes(keyword) ||
        item.message.toLowerCase().includes(keyword) ||
        item.source.toLowerCase().includes(keyword)
      )
    })
  }, [alerts, status, severity, search])

  const recent = useMemo(
    () =>
      [...alerts]
        .sort(
          (a, b) =>
            new Date(b.lastOccurredAt).getTime() - new Date(a.lastOccurredAt).getTime(),
        )
        .slice(0, 3),
    [alerts],
  )

  const handleAcknowledge = async (alert: AlertRow) => {
    try {
      await systemApi.acknowledgeAlert(alert.id)
      setAlerts((current) =>
        current.map((item) =>
          item.id === alert.id
            ? {
                ...item,
                status: 'acknowledged',
                acknowledgedAt: new Date().toISOString(),
                acknowledgedBy: currentUserName,
              }
            : item,
        ),
      )
      toast('告警已确认（演示数据）')
    } catch {
      toast('确认告警失败，请稍后重试', 'warn')
    }
  }

  const handleResolve = async (alert: AlertRow) => {
    try {
      await systemApi.resolveAlert(alert.id)
      setAlerts((current) =>
        current.map((item) =>
          item.id === alert.id
            ? { ...item, status: 'resolved', resolvedAt: new Date().toISOString() }
            : item,
        ),
      )
      toast('告警已解决（演示数据）')
    } catch {
      toast('解决告警失败，请稍后重试', 'warn')
    }
  }

  const openRule = (rule?: AlertRuleRow) => {
    if (rule) {
      setEditingRuleId(rule.id)
      setRuleForm({
        name: rule.name,
        target: rule.target,
        condition: rule.condition,
        channel: rule.channel,
        enabled: rule.enabled,
      })
    } else {
      setEditingRuleId(null)
      setRuleForm({
        name: '',
        target: '全部 Agent',
        condition: '',
        channel: '邮件、站内消息',
        enabled: true,
      })
    }
    setRuleOpen(true)
  }

  const toggleRule = (ruleId: string) => {
    setRules((current) =>
      current.map((rule) => (rule.id === ruleId ? { ...rule, enabled: !rule.enabled } : rule)),
    )
    toast('规则状态已更新（演示数据）')
  }

  const handleSaveRule = () => {
    if (!ruleForm.name.trim()) {
      toast('请填写规则名称', 'warn')
      return
    }
    if (editingRuleId) {
      setRules((current) =>
        current.map((rule) =>
          rule.id === editingRuleId
            ? {
                ...rule,
                name: ruleForm.name.trim(),
                target: ruleForm.target,
                condition: ruleForm.condition,
                channel: ruleForm.channel,
                enabled: ruleForm.enabled,
              }
            : rule,
        ),
      )
    } else {
      setRules((current) => [
        ...current,
        {
          id: `rule-${Date.now()}`,
          name: ruleForm.name.trim(),
          target: ruleForm.target,
          condition: ruleForm.condition,
          channel: ruleForm.channel,
          lastTriggered: '—',
          enabled: ruleForm.enabled,
        },
      ])
    }
    setRuleOpen(false)
    setEditingRuleId(null)
    setRuleForm({
      name: '',
      target: '全部 Agent',
      condition: '',
      channel: '邮件、站内消息',
      enabled: true,
    })
    toast(editingRuleId ? '告警规则已更新（演示数据）' : '告警规则已创建（演示数据）')
  }

  return (
    <>
      <PageHeader
        title="告警规则"
        sub="查看 Agent、模型与知识库的运行告警，及时确认并处理异常事件。"
        actions={
          <button className="btn btn-primary" type="button" onClick={() => openRule()}>
            <Plus className="icon" aria-hidden="true" />
            <span>新建告警规则</span>
          </button>
        }
      />

      <div className="mb-14">
        <InfoBanner>
          当前为演示数据，后端接口待接入。确认与解决操作仅更新本次页面状态。
          当前操作人：{currentUserName}（{currentRole}）。
        </InfoBanner>
      </div>

      <div className="mini-metrics">
        <div className="mini-metric">
          <span>活跃告警</span>
          <strong>{stats.active}</strong>
        </div>
        <div className="mini-metric">
          <span>已确认</span>
          <strong>{stats.acknowledged}</strong>
        </div>
        <div className="mini-metric">
          <span>已解决</span>
          <strong>{stats.resolved}</strong>
        </div>
        <div className="mini-metric">
          <span>告警总数</span>
          <strong>{stats.total}</strong>
        </div>
      </div>

      <section className="panel mb-14">
        <div className="panel-head">
          <div>
            <h3 className="panel-title">规则列表</h3>
            <p className="panel-sub">共 {rules.length} 条规则，{rules.filter((rule) => rule.enabled).length} 条启用</p>
          </div>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>规则名称</th>
                <th>监控对象</th>
                <th>触发条件</th>
                <th>通知方式</th>
                <th>最近触发</th>
                <th>启用</th>
                <th className="actions-cell">操作</th>
              </tr>
            </thead>
            <tbody>
              {rules.map((rule) => (
                <tr key={rule.id}>
                  <td><span className="cell-main">{rule.name}</span></td>
                  <td>{rule.target}</td>
                  <td><span className="hint">{rule.condition || "—"}</span></td>
                  <td>{rule.channel}</td>
                  <td><span className="hint">{rule.lastTriggered}</span></td>
                  <td>
                    <button
                      className="switch"
                      type="button"
                      role="switch"
                      aria-checked={rule.enabled}
                      aria-label={`切换 ${rule.name} 开关`}
                      onClick={() => toggleRule(rule.id)}
                    />
                  </td>
                  <td className="actions-cell">
                    <button className="icon-btn" type="button" title="编辑规则" aria-label={`编辑 ${rule.name}`} onClick={() => openRule(rule)}>
                      <Pencil className="icon" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="split-layout">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h3 className="panel-title">告警事件</h3>
              <p className="panel-sub">
                共 {filtered.length} 条告警，{stats.active} 条活跃
              </p>
            </div>
            <div className="panel-tools">
              <select
                className="select"
                aria-label="筛选告警级别"
                value={severity}
                onChange={(event) => setSeverity(event.target.value)}
                style={{ width: 130 }}
              >
                <option value="all">全部级别</option>
                <option value="critical">严重</option>
                <option value="high">高</option>
                <option value="medium">中</option>
                <option value="low">低</option>
              </select>
            </div>
          </div>
          <div className="panel-body mb-14">
            <div className="toolbar">
              <div className="toolbar-left">
                <label className="search-field">
                  <Search className="icon" aria-hidden="true" />
                  <input
                    type="search"
                    placeholder="搜索告警标题或来源"
                    aria-label="搜索告警"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </label>
                <div className="segmented">
                  {STATUS_FILTERS.map((filter) => (
                    <button
                      key={filter.value}
                      className={status === filter.value ? 'is-active' : ''}
                      type="button"
                      onClick={() => setStatus(filter.value)}
                    >
                      {filter.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>告警</th>
                  <th>来源</th>
                  <th>级别</th>
                  <th>状态</th>
                  <th>出现次数</th>
                  <th>最近发生</th>
                  <th className="actions-cell">操作</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={7}>
                      <div className="empty-state">正在加载告警…</div>
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={7}>
                      <EmptyState
                        title="暂无告警"
                        description="调整筛选条件，或当前系统运行正常。"
                      />
                    </td>
                  </tr>
                ) : (
                  filtered.map((alert) => {
                    const level = severityMeta(alert.severity)
                    const state = statusMeta(alert.status)
                    const TypeIcon = alert.type === 'info' ? Info : AlertTriangle
                    return (
                      <tr key={alert.id}>
                        <td>
                          <div className="cell-title">
                            <span className="cell-avatar amber">
                              <TypeIcon className="icon" aria-hidden="true" />
                            </span>
                            <div>
                              <span className="cell-main">{alert.title}</span>
                              <div className="cell-sub">{alert.message}</div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="code">{alert.source}</span>
                        </td>
                        <td>
                          <span className={`badge badge--${level.tone}`}>{level.label}</span>
                        </td>
                        <td>
                          <span className={`badge badge--${state.tone}`}>{state.label}</span>
                        </td>
                        <td>{alert.count}</td>
                        <td>
                          <span className="hint">{formatDateTime(alert.lastOccurredAt)}</span>
                        </td>
                        <td className="actions-cell">
                          <div className="row-actions">
                            {alert.status === 'active' ? (
                              <button
                                className="btn btn-ghost btn-sm"
                                type="button"
                                onClick={() => void handleAcknowledge(alert)}
                              >
                                <Check className="icon-sm" aria-hidden="true" />
                                <span>确认</span>
                              </button>
                            ) : null}
                            {alert.status !== 'resolved' ? (
                              <button
                                className="btn btn-ghost btn-sm"
                                type="button"
                                onClick={() => void handleResolve(alert)}
                              >
                                <CheckCheck className="icon-sm" aria-hidden="true" />
                                <span>解决</span>
                              </button>
                            ) : (
                              <span className="hint">已解决</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        <aside className="sticky-side">
          <section className="panel">
            <div className="panel-head">
              <div>
                <h3 className="panel-title">近期告警</h3>
                <p className="panel-sub">最近 {recent.length} 条告警事件</p>
              </div>
              <div className="panel-tools">
                <Link className="btn btn-ghost btn-sm" to="/system/audit">
                  审计日志
                </Link>
              </div>
            </div>
            <div className="panel-body">
              {recent.length === 0 ? (
                <EmptyState title="暂无近期告警" />
              ) : (
                <div className="events">
                  {recent.map((alert) => {
                    const state = statusMeta(alert.status)
                    const tone =
                      state.tone === 'teal' ? 'teal' : state.tone === 'azure' ? 'azure' : 'amber'
                    const Icon = alert.type === 'info' ? Info : AlertTriangle
                    return (
                      <div className="event-row" key={alert.id}>
                        <span className={`event-icon ${tone}`}>
                          <Icon className="icon" aria-hidden="true" />
                        </span>
                        <div className="event-body">
                          <p>
                            <strong>{alert.title}</strong>
                          </p>
                          <time>
                            {formatDateTime(alert.lastOccurredAt)}，{state.label}
                          </time>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <h3 className="panel-title">通知渠道</h3>
              </div>
            </div>
            <div className="panel-body">
              <div className="option-list">
                <div className="option-row">
                  <span className="inline">
                    <Mail className="icon" aria-hidden="true" />
                    邮件通知
                  </span>
                  <span className="badge badge--teal">已启用</span>
                </div>
                <div className="option-row">
                  <span className="inline">
                    <Bell className="icon" aria-hidden="true" />
                    站内消息
                  </span>
                  <span className="badge badge--teal">已启用</span>
                </div>
                <div className="option-row">
                  <span className="inline">
                    <Webhook className="icon" aria-hidden="true" />
                    Webhook
                  </span>
                  <span className="badge badge--slate">未配置</span>
                </div>
              </div>
            </div>
          </section>
        </aside>
      </div>

      <Modal
        open={ruleOpen}
        onClose={() => setRuleOpen(false)}
        title={editingRuleId ? "编辑告警规则" : "新建告警规则"}
        sub="配置监控对象、触发条件与通知方式（演示数据）"
        footer={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => setRuleOpen(false)}>
              取消
            </button>
            <button className="btn btn-primary" type="button" onClick={handleSaveRule}>
              <Check className="icon" aria-hidden="true" />
              <span>保存规则</span>
            </button>
          </>
        }
      >
        <div className="form-grid">
          <div className="field">
            <label className="label" htmlFor="alert-rule-name">
              规则名称<span className="req">*</span>
            </label>
            <input
              className="input"
              id="alert-rule-name"
              type="text"
              placeholder="如 Agent 成功率下降"
              value={ruleForm.name}
              onChange={(event) =>
                setRuleForm((current) => ({ ...current, name: event.target.value }))
              }
            />
          </div>
          <div className="field-row">
            <div className="field">
              <label className="label" htmlFor="alert-rule-target">
                监控对象
              </label>
              <select
                className="select"
                id="alert-rule-target"
                value={ruleForm.target}
                onChange={(event) =>
                  setRuleForm((current) => ({ ...current, target: event.target.value }))
                }
              >
                <option>全部 Agent</option>
                <option>智能客服助手</option>
                <option>全部模型</option>
                <option>全部知识库</option>
              </select>
            </div>
            <div className="field">
              <label className="label" htmlFor="alert-rule-channel">
                通知方式
              </label>
              <select
                className="select"
                id="alert-rule-channel"
                value={ruleForm.channel}
                onChange={(event) =>
                  setRuleForm((current) => ({ ...current, channel: event.target.value }))
                }
              >
                <option>邮件、站内消息</option>
                <option>站内消息</option>
                <option>邮件</option>
              </select>
            </div>
          </div>
          <div className="field">
            <label className="label" htmlFor="alert-rule-cond">
              触发条件
            </label>
            <input
              className="input"
              id="alert-rule-cond"
              type="text"
              placeholder="如 成功率 < 90%，持续 5 分钟"
              value={ruleForm.condition}
              onChange={(event) =>
                setRuleForm((current) => ({ ...current, condition: event.target.value }))
              }
            />
          </div>
          <div className="option-row">
            <span>启用规则</span>
            <button
              className="switch"
              type="button"
              role="switch"
              aria-checked={ruleForm.enabled}
              aria-label="启用规则"
              onClick={() =>
                setRuleForm((current) => ({ ...current, enabled: !current.enabled }))
              }
            />
          </div>
          <InfoBanner tone="warn">
            当前为演示数据，保存后不会写入后端，也不会真正触发告警。
          </InfoBanner>
        </div>
      </Modal>
    </>
  )
}
