import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Download, Wrench } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { EmptyState } from '@/components/dawn/EmptyState'
import { useToast } from '@/components/dawn/Toast'
import {
  conversationApi,
  costTotal,
  durationTotal,
  formatCost,
  formatDateTime,
  formatDuration,
  formatNumber,
  formatTime,
  formatValue,
  satisfactionMeta,
  statusMeta,
  tokenTotal,
  traceTypeLabel,
  userLabel,
  type ConversationTurnView,
  type ConversationView,
  type TraceStepView,
} from './data'

const META_LABELS: Record<string, string> = {
  toolName: '工具',
  toolId: '工具 ID',
  knowledgeBaseId: '知识库',
  topK: 'Top K',
  model: '模型',
  prompt: 'Prompt',
}

function metaLabel(key: string) {
  return META_LABELS[key] ?? key
}

export default function ConversationDetail() {
  const { id } = useParams<{ id: string }>()
  const toast = useToast()
  const [conversation, setConversation] = useState<ConversationView | null>(null)
  const [turns, setTurns] = useState<ConversationTurnView[]>([])
  const [selectedTurn, setSelectedTurn] = useState<string | null>(null)
  const [traceSteps, setTraceSteps] = useState<TraceStepView[]>([])
  const [traceLoading, setTraceLoading] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!id) return
    let cancelled = false
    setLoading(true)
    void (async () => {
      try {
        const [conversationData, turnsData] = await Promise.all([
          conversationApi.getConversation(id),
          conversationApi.getConversationTurns(id),
        ])
        if (cancelled) return
        setConversation(conversationData)
        setTurns(turnsData)
        for (const turn of turnsData.filter((item) => item.role === 'assistant')) {
          const steps = await conversationApi.getTraceSteps(turn.id)
          if (cancelled) return
          if (steps.length > 0) {
            setSelectedTurn(turn.id)
            setTraceSteps(steps)
            break
          }
        }
      } catch {
        if (cancelled) return
        setConversation(null)
        toast('加载会话详情失败，请稍后重试', 'warn')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [id, toast])

  const handleSelectTurn = async (turn: ConversationTurnView) => {
    setSelectedTurn(turn.id)
    setTraceLoading(true)
    try {
      const steps = await conversationApi.getTraceSteps(turn.id)
      setTraceSteps(steps)
    } catch {
      setTraceSteps([])
      toast('加载链路追踪失败', 'warn')
    } finally {
      setTraceLoading(false)
    }
  }

  const handleExport = async () => {
    if (!id) return
    try {
      const blob = await conversationApi.exportConversation(id, 'json')
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `conversation-${id}.json`
      link.click()
      URL.revokeObjectURL(url)
      toast('会话记录已导出')
    } catch {
      toast('导出会话失败，请稍后重试', 'warn')
    }
  }

  const backLink = (
    <Link className="back-link" to="/conversations">
      <span aria-hidden="true">←</span>
      <span>返回对话日志</span>
    </Link>
  )

  if (loading) {
    return (
      <>
        {backLink}
        <PageHeader title="会话详情" sub="正在加载会话记录…" />
        <section className="panel">
          <div className="panel-body">
            <div className="empty-state">正在加载会话详情…</div>
          </div>
        </section>
      </>
    )
  }

  if (!conversation) {
    return (
      <>
        {backLink}
        <PageHeader title="会话详情" sub="未找到对应的会话记录。" />
        <section className="panel">
          <div className="panel-body">
            <EmptyState
              title="会话不存在或已被删除"
              description="请返回列表后重新选择会话。"
              action={
                <Link className="btn btn-primary" to="/conversations">
                  返回对话日志
                </Link>
              }
            />
          </div>
        </section>
      </>
    )
  }

  const meta = statusMeta(conversation.status)
  const satisfaction = satisfactionMeta(conversation.satisfaction)
  const selectedTurnInfo = turns.find((turn) => turn.id === selectedTurn)
  const userInitial = userLabel(conversation).charAt(0) || '访'

  return (
    <>
      {backLink}
      <PageHeader
        title={
          <>
            会话详情 <span className="code">{conversation.id}</span>
          </>
        }
        sub={
          <>
            Agent：{conversation.agentName} · 用户：{userLabel(conversation)} ·{' '}
            {conversation.turnCount} 轮 · 开始于 {formatDateTime(conversation.startedAt)}
          </>
        }
        actions={
          <>
            {satisfaction ? (
              <span className={`badge badge--${satisfaction.tone}`}>{satisfaction.label}</span>
            ) : null}
            <span className={`badge badge--${meta.tone}`}>{meta.label}</span>
            <button className="btn btn-ghost" type="button" onClick={handleExport}>
              <Download className="icon" aria-hidden="true" />
              <span>导出</span>
            </button>
          </>
        }
      />

      <div className="mini-metrics">
        <div className="mini-metric">
          <span>对话轮数</span>
          <strong>{conversation.turnCount}</strong>
        </div>
        <div className="mini-metric">
          <span>Token 消耗</span>
          <strong>{formatNumber(tokenTotal(conversation))}</strong>
        </div>
        <div className="mini-metric">
          <span>费用</span>
          <strong>{formatCost(costTotal(conversation))}</strong>
        </div>
        <div className="mini-metric">
          <span>总耗时</span>
          <strong>{formatDuration(durationTotal(conversation))}</strong>
        </div>
      </div>

      <div className="split-layout">
        <section className="panel chat-panel">
          <div className="chat-head">
            <div>
              <strong>{conversation.agentName}</strong>
              <div className="hint">
                用户 {userLabel(conversation)} · {formatDateTime(conversation.startedAt)}
              </div>
            </div>
            <span className={`badge badge--${meta.tone}`}>{meta.label}</span>
          </div>
          <div className="chat-body">
            {turns.length === 0 ? (
              <EmptyState title="暂无对话内容" description="该会话没有记录到任何消息。" />
            ) : (
              turns.map((turn) => {
                const isUser = turn.role === 'user'
                const selected = selectedTurn === turn.id
                return (
                  <div
                    key={turn.id}
                    className={`msg${isUser ? ' is-user' : ''}`}
                    role="button"
                    tabIndex={0}
                    aria-label={`查看 ${isUser ? '用户' : 'Agent'} 消息的链路追踪`}
                    onClick={() => void handleSelectTurn(turn)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        void handleSelectTurn(turn)
                      }
                    }}
                    style={
                      selected
                        ? { outline: '2px solid var(--cyan)', outlineOffset: 2, borderRadius: 16 }
                        : { cursor: 'pointer' }
                    }
                  >
                    <span className="msg-avatar">{isUser ? userInitial : '辰'}</span>
                    <div className="msg-bubble">
                      <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{turn.content}</p>
                      {turn.toolCalls && turn.toolCalls.length > 0 ? (
                        <div className="mt-8">
                          {turn.toolCalls.map((tool, index) => (
                            <div className="cite-card" key={`${turn.id}-tool-${index}`}>
                              <Wrench className="icon" aria-hidden="true" />
                              <span>
                                {tool.toolName ?? '工具调用'} · {tool.duration ?? 0} ms ·{' '}
                                {tool.status === 'success'
                                  ? '成功'
                                  : tool.status ?? '已完成'}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : null}
                      <div className="msg-meta">
                        <span>{formatTime(turn.timestamp)}</span>
                        {turn.tokenCount ? <span>{turn.tokenCount} tokens</span> : null}
                        {selected ? <span>已加载追踪</span> : null}
                      </div>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </section>

        <aside className="sticky-side">
          <section className="panel">
            <div className="panel-head">
              <div>
                <h3 className="panel-title">链路追踪</h3>
                <p className="panel-sub">
                  {selectedTurnInfo
                    ? `${selectedTurnInfo.role === 'user' ? '用户' : 'Agent'}消息 · ${formatTime(
                        selectedTurnInfo.timestamp,
                      )}`
                    : '点击左侧消息查看执行步骤'}
                </p>
              </div>
              <div className="panel-tools">
                {traceLoading ? (
                  <span className="hint">加载中…</span>
                ) : selectedTurn ? (
                  <span className="chip chip--azure">{traceSteps.length} 个步骤</span>
                ) : null}
              </div>
            </div>
            <div className="panel-body">
              {!selectedTurn ? (
                <EmptyState
                  title="尚未选择消息"
                  description="点击左侧任意消息，查看该轮的检索、工具调用与模型耗时。"
                />
              ) : traceLoading ? (
                <div className="empty-state">正在加载链路追踪…</div>
              ) : traceSteps.length === 0 ? (
                <EmptyState
                  title="该轮暂无追踪数据"
                  description="演示数据仅为部分轮次生成了执行步骤。"
                />
              ) : (
                <div className="timeline">
                  {traceSteps.map((step, index) => {
                    const metadata = step.metadata ?? step.detail
                    return (
                      <div className="timeline-item" key={step.id ?? `${step.type}-${index}`}>
                        <div className="timeline-head">
                          <span className="timeline-title">{step.name || traceTypeLabel(step.type)}</span>
                          <span className="badge badge--slate">{traceTypeLabel(step.type)}</span>
                          {step.status ? (
                            <span
                              className={`badge badge--${
                                step.status === 'success' ? 'teal' : 'amber'
                              }`}
                            >
                              {step.status === 'success' ? '成功' : '失败'}
                            </span>
                          ) : null}
                          <span className="chip chip--slate">{step.duration} ms</span>
                        </div>
                        <div className="timeline-body">
                          {step.tokenUsage ? (
                            <p>
                              Token：输入 {step.tokenUsage.prompt ?? '-'} / 输出{' '}
                              {step.tokenUsage.completion ?? '-'}
                            </p>
                          ) : null}
                          {metadata
                            ? Object.entries(metadata).map(([key, value]) => (
                                <p key={key}>
                                  {metaLabel(key)}：{formatValue(value)}
                                </p>
                              ))
                            : null}
                          {step.input !== undefined || step.output !== undefined ? (
                            <details className="mt-8">
                              <summary className="hint">查看输入 / 输出</summary>
                              {step.input !== undefined ? (
                                <pre className="code-block mt-8">
                                  {`输入\n${formatValue(step.input)}`}
                                </pre>
                              ) : null}
                              {step.output !== undefined ? (
                                <pre className="code-block mt-8">
                                  {`输出\n${formatValue(step.output)}`}
                                </pre>
                              ) : null}
                            </details>
                          ) : null}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </section>
        </aside>
      </div>
    </>
  )
}
