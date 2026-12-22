import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  Copy,
  Loader2,
  Pencil,
  Play,
  RotateCcw,
  Send,
  Sparkles,
  Star,
  Wrench,
} from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { EmptyState } from '@/components/dawn/EmptyState'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { modelService } from '@/services/model'
import type { ModelRead } from '@/services/model'
import { API_BASE } from '@/services/config'
import { tokenStorage } from '@/services/api/client'

interface ToolCall {
  id: string
  type: string
  function: {
    name: string
    arguments: string
  }
}

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  toolCalls?: ToolCall[]
}

interface StreamDelta {
  content?: string
  tool_calls?: ToolCall[]
}

interface StreamPayload {
  choices?: Array<{ delta?: StreamDelta }>
  conversation_id?: number
  usage?: { completion_tokens?: number }
}

const CAPABILITY_LABELS: Record<string, string> = {
  chat: '对话',
  completion: '补全',
  embedding: '向量',
  image: '图像',
  audio: '音频',
  vision: '视觉',
  function_calling: '工具调用',
  function_call: '工具调用',
  streaming: '流式',
  long_context: '长上下文',
}

const STATUS_META: Record<string, { label: string; badge: string }> = {
  available: { label: '可用', badge: 'badge--teal' },
  unavailable: { label: '不可用', badge: 'badge--slate' },
  rate_limited: { label: '限流中', badge: 'badge--amber' },
  error: { label: '异常', badge: 'badge--amber' },
}

function formatContext(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value % 1_000_000 === 0 ? 0 : 1)}M`
  if (value >= 1_000) return `${(value / 1_000).toFixed(value % 1_000 === 0 ? 0 : 1)}K`
  return String(value)
}

export default function ModelTest() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const toast = useToast()
  const { hasPermission } = useAuth()

  const [model, setModel] = useState<ModelRead | null>(null)
  const [loading, setLoading] = useState(true)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [streaming, setStreaming] = useState(false)
  const [conversationId, setConversationId] = useState<number | null>(null)
  const [currentAssistantMessage, setCurrentAssistantMessage] = useState('')
  const [currentToolCalls, setCurrentToolCalls] = useState<ToolCall[]>([])
  const [error, setError] = useState('')
  const [firstTokenMs, setFirstTokenMs] = useState<number | null>(null)
  const [totalMs, setTotalMs] = useState<number | null>(null)
  const [outputTokens, setOutputTokens] = useState<number | null>(null)

  const controllerRef = useRef<AbortController | null>(null)
  const contentRef = useRef('')
  const toolCallsRef = useRef<ToolCall[]>([])
  const messagesEndRef = useRef<HTMLDivElement | null>(null)

  const loadModel = useCallback(async () => {
    if (!id) return
    try {
      setLoading(true)
      const data = await modelService.getModel(Number(id))
      setModel(data)
    } catch (error) {
      console.error('加载模型失败:', error)
      toast('加载模型失败，请稍后重试', 'warn')
    } finally {
      setLoading(false)
    }
  }, [id, toast])

  useEffect(() => {
    void loadModel()
  }, [loadModel])

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, streaming, currentAssistantMessage, currentToolCalls])

  useEffect(() => () => controllerRef.current?.abort(), [])

  const simulateStreaming = useCallback(async (prompt: string, startedAt: number) => {
    const reply = `（本地模拟回复）已收到你的问题：「${prompt}」。后端尚未提供模型对话接口，这里返回本地模拟内容，仅用于验证界面交互。`
    let firstAt: number | null = null
    for (const char of reply) {
      if (firstAt === null) {
        firstAt = performance.now()
        setFirstTokenMs(Math.round(firstAt - startedAt))
      }
      contentRef.current += char
      setCurrentAssistantMessage(contentRef.current)
      await new Promise((resolve) => window.setTimeout(resolve, 10))
    }
    setOutputTokens(Math.max(1, Math.ceil(reply.length / 2)))
    setMessages((current) => [...current, { role: "assistant", content: reply }])
    setTotalMs(Math.round(performance.now() - startedAt))
  }, [])

  const handleSend = async () => {
    if (!input.trim() || sending || !model) return

    const prompt = input.trim()
    setMessages((current) => [...current, { role: 'user', content: prompt }])
    setInput('')
    setSending(true)
    setStreaming(true)
    setError('')
    setCurrentAssistantMessage('')
    setCurrentToolCalls([])
    setFirstTokenMs(null)
    setTotalMs(null)
    setOutputTokens(null)
    contentRef.current = ''
    toolCallsRef.current = []

    const startedAt = performance.now()
    let firstChunkAt: number | null = null

    try {
      controllerRef.current?.abort()
      controllerRef.current = new AbortController()

      const response = await fetch(`${API_BASE}/chat/stream`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tokenStorage.get() ?? ''}`,
        },
        body: JSON.stringify({
          message: prompt,
          model_id: Number(id),
          conversation_id: conversationId ?? undefined,
        }),
        signal: controllerRef.current.signal,
      })

      if (!response.ok) {
        if (response.status === 404) {
          await simulateStreaming(prompt, startedAt)
          return
        }
        throw new Error(`HTTP error! status: ${response.status}`)
      }

      const reader = response.body?.getReader()
      if (!reader) throw new Error('No response body')

      const decoder = new TextDecoder()
      let buffer = ''
      let finished = false

      while (!finished) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })

        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''

        for (const rawLine of lines) {
          const line = rawLine.trim()
          if (!line.startsWith('data:')) continue
          const dataStr = line.slice(5).trim()
          if (dataStr === '[DONE]') {
            finished = true
            break
          }
          try {
            const data = JSON.parse(dataStr) as StreamPayload
            if (data.conversation_id) setConversationId(data.conversation_id)
            if (data.usage?.completion_tokens) setOutputTokens(data.usage.completion_tokens)
            const delta = data.choices?.[0]?.delta
            if (!delta) continue
            if (delta.content) {
              if (firstChunkAt === null) firstChunkAt = performance.now()
              contentRef.current += delta.content
              setCurrentAssistantMessage(contentRef.current)
            }
            if (delta.tool_calls) {
              toolCallsRef.current = [...toolCallsRef.current, ...delta.tool_calls]
              setCurrentToolCalls([...toolCallsRef.current])
            }
          } catch (parseError) {
            console.error('解析流式数据失败:', parseError)
          }
        }
      }

      if (contentRef.current || toolCallsRef.current.length > 0) {
        setMessages((current) => [
          ...current,
          {
            role: 'assistant',
            content: contentRef.current,
            toolCalls: toolCallsRef.current.length > 0 ? [...toolCallsRef.current] : undefined,
          },
        ])
      }
      setFirstTokenMs(firstChunkAt === null ? null : Math.round(firstChunkAt - startedAt))
      setTotalMs(Math.round(performance.now() - startedAt))
    } catch (requestError) {
      if (requestError instanceof DOMException && requestError.name === 'AbortError') return
      console.error('发送消息失败:', requestError)
      setError('请求失败，请检查模型连接或后端服务是否可用。')
      setMessages((current) => [
        ...current,
        { role: 'assistant', content: '抱歉，处理您的请求时出现错误。' },
      ])
    } finally {
      setSending(false)
      setStreaming(false)
      setCurrentAssistantMessage('')
      setCurrentToolCalls([])
    }
  }

  const handleClear = () => {
    controllerRef.current?.abort()
    setMessages([])
    setConversationId(null)
    setError('')
    setCurrentAssistantMessage('')
    setCurrentToolCalls([])
    setFirstTokenMs(null)
    setTotalMs(null)
    setOutputTokens(null)
    toast('会话已清空')
  }

  const lastAssistant = [...messages].reverse().find((message) => message.role === 'assistant')

  const handleCopy = async () => {
    if (!lastAssistant?.content) {
      toast('暂无可复制的响应内容', 'warn')
      return
    }
    try {
      await navigator.clipboard.writeText(lastAssistant.content)
      toast('已复制响应内容')
    } catch {
      toast('复制失败，请手动选择文本', 'warn')
    }
  }

  if (loading) {
    return (
      <>
        <PageHeader
          back={{ label: '返回模型管理', href: '/models' }}
          title="模型测试"
          sub="验证模型连接与响应效果。"
        />
        <div className="panel">
          <div className="panel-body muted">加载模型信息...</div>
        </div>
      </>
    )
  }

  if (!model) {
    return (
      <>
        <PageHeader
          back={{ label: '返回模型管理', href: '/models' }}
          title="模型测试"
          sub="验证模型连接与响应效果。"
        />
        <div className="panel">
          <EmptyState
            title="模型不存在"
            description="该模型可能已被删除，请返回模型列表重新选择。"
            action={
              <button className="btn btn-primary" type="button" onClick={() => navigate('/models')}>
                返回模型列表
              </button>
            }
          />
        </div>
      </>
    )
  }

  const status = STATUS_META[model.status] ?? { label: model.status, badge: 'badge--slate' }

  return (
    <>
      <PageHeader
        back={{ label: '返回模型管理', href: '/models' }}
        title="模型测试"
        sub="验证模型连接与响应效果，流式查看模型输出。"
        actions={
          hasPermission('model:update') ? (
            <button
              className="btn btn-ghost"
              type="button"
              onClick={() => navigate(`/models/${model.id}/edit`)}
            >
              <Pencil className="icon" aria-hidden="true" />
              <span>编辑模型</span>
            </button>
          ) : undefined
        }
      />

      <InfoBanner>演示提示：后端尚未提供 /chat/stream 接口时，发送消息会返回本地模拟回复。</InfoBanner>

      <Panel className="mb-18">
        <div className="panel-head">
          <div className="inline">
            <span className="cell-avatar avatar-lg">{model.name.charAt(0).toUpperCase()}</span>
            <div>
              <h3 className="panel-title">{model.name}</h3>
              <p className="panel-sub">
                <span className="code">{model.model_id}</span>，供应商 {model.provider_name}，上下文{' '}
                {formatContext(model.context_length)}
              </p>
            </div>
          </div>
          <div className="panel-tools">
            <span className={`badge ${status.badge}`}>{status.label}</span>
            {model.is_default ? (
              <span className="chip chip--azure">
                <Star className="icon" aria-hidden="true" />
                默认模型
              </span>
            ) : null}
          </div>
        </div>
        <div className="panel-body">
          <div className="inline flex-wrap gap-8">
            {model.capabilities.map((capability) => (
              <span key={capability} className="chip chip--slate">
                {CAPABILITY_LABELS[capability] ?? capability}
              </span>
            ))}
            <span className="chip chip--slate">
              ${model.input_price} / ${model.output_price} 每 {model.currency}
            </span>
          </div>
        </div>
      </Panel>

      {error ? (
        <div className="mb-14">
          <InfoBanner tone="warn">{error}</InfoBanner>
        </div>
      ) : null}

      <div className="split-layout reverse">
        <aside className="sticky-side">
          <Panel title="测试输入" sub="输入一段提示词查看模型响应">
            <div className="form-grid">
              <div className="field">
                <label className="label" htmlFor="test-prompt">
                  提示词
                </label>
                <textarea
                  className="textarea"
                  id="test-prompt"
                  rows={5}
                  value={input}
                  disabled={sending}
                  onChange={(event) => setInput(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault()
                      void handleSend()
                    }
                  }}
                  placeholder="例如：请用三句话解释 RAG 与模型微调的区别。"
                />
                <p className="hint">Enter 发送，Shift + Enter 换行；输出通过流式接口实时返回。</p>
              </div>
              <button
                className="btn btn-primary"
                type="button"
                disabled={sending || !input.trim()}
                onClick={() => void handleSend()}
              >
                {sending ? (
                  <Loader2 className="icon" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
                ) : (
                  <Play className="icon" aria-hidden="true" />
                )}
                <span>{sending ? '生成中...' : '开始测试'}</span>
              </button>
              <button className="btn btn-ghost" type="button" disabled={messages.length === 0} onClick={handleClear}>
                <RotateCcw className="icon" aria-hidden="true" />
                <span>清空会话</span>
              </button>
            </div>
          </Panel>
          <Panel title="连接信息">
            <dl className="kv-list">
              <div className="kv-row">
                <dt>供应商</dt>
                <dd>{model.provider_name}</dd>
              </div>
              <div className="kv-row">
                <dt>状态</dt>
                <dd>
                  <span className={`badge ${status.badge}`}>{status.label}</span>
                </dd>
              </div>
              <div className="kv-row">
                <dt>会话 ID</dt>
                <dd>{conversationId ?? '尚未创建'}</dd>
              </div>
              <div className="kv-row">
                <dt>上下文</dt>
                <dd>{formatContext(model.context_length)}</dd>
              </div>
            </dl>
          </Panel>
        </aside>

        <section className="panel chat-panel" aria-label="模型响应结果">
          <div className="chat-head">
            <div>
              <h3 className="panel-title">响应结果</h3>
              <p className="panel-sub">本次调用返回的流式内容</p>
            </div>
            <div className="panel-tools">
              <span className={`badge ${streaming ? 'badge--azure' : 'badge--teal'}`}>
                {streaming ? '生成中' : '就绪'}
              </span>
              <button
                className="icon-btn"
                type="button"
                title="复制结果"
                aria-label="复制结果"
                onClick={() => void handleCopy()}
              >
                <Copy className="icon" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="chat-body">
            <div className="mini-metrics" style={{ marginBottom: 4 }}>
              <div className="mini-metric">
                <span>首字延迟</span>
                <strong>{firstTokenMs === null ? '—' : `${firstTokenMs} ms`}</strong>
              </div>
              <div className="mini-metric">
                <span>总耗时</span>
                <strong>{totalMs === null ? '—' : `${(totalMs / 1000).toFixed(2)} s`}</strong>
              </div>
              <div className="mini-metric">
                <span>输出 Tokens</span>
                <strong>{outputTokens ?? '—'}</strong>
              </div>
              <div className="mini-metric">
                <span>会话消息</span>
                <strong>{messages.length}</strong>
              </div>
            </div>

            {messages.length === 0 && !streaming ? (
              <EmptyState
                title="开始与模型对话吧"
                description="在左侧输入提示词，结果会以对话形式展示在这里。"
              />
            ) : null}

            {messages.map((message, index) => (
              <div key={`${message.role}-${index}`} className={`msg${message.role === 'user' ? ' is-user' : ''}`}>
                <span className="msg-avatar">
                  {message.role === 'user' ? '我' : model.name.charAt(0).toUpperCase()}
                </span>
                <div>
                  <div className="msg-bubble">
                    {message.content ? <span style={{ whiteSpace: 'pre-wrap' }}>{message.content}</span> : null}
                    {message.toolCalls?.map((toolCall, toolIndex) => (
                      <div className="cite-card" key={`${toolCall.id}-${toolIndex}`}>
                        <Wrench className="icon" aria-hidden="true" />
                        <span>
                          <strong>{toolCall.function.name}</strong> {toolCall.function.arguments}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="msg-meta">
                    {message.role === 'user' ? '你' : model.name}
                    {message.role === 'assistant' ? (
                      <span className="chip chip--teal">
                        <Sparkles className="icon" aria-hidden="true" />
                        已完成
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
            ))}

            {streaming ? (
              <div className="msg">
                <span className="msg-avatar">{model.name.charAt(0).toUpperCase()}</span>
                <div>
                  <div className="msg-bubble">
                    {currentAssistantMessage ? (
                      <span style={{ whiteSpace: 'pre-wrap' }}>{currentAssistantMessage}</span>
                    ) : null}
                    {currentToolCalls.map((toolCall, toolIndex) => (
                      <div className="cite-card" key={`${toolCall.id}-${toolIndex}`}>
                        <Wrench className="icon" aria-hidden="true" />
                        <span>
                          <strong>{toolCall.function.name}</strong> {toolCall.function.arguments}
                        </span>
                      </div>
                    ))}
                    {!currentAssistantMessage && currentToolCalls.length === 0 ? (
                      <span className="inline muted">
                        <Loader2
                          className="icon"
                          style={{ animation: 'spin 0.9s linear infinite' }}
                          aria-hidden="true"
                        />
                        模型思考中...
                      </span>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}
            <div ref={messagesEndRef} />
          </div>

          <div className="chat-composer">
            <span className="hint">
              模型 {model.model_id} · 流式输出 · 回车发送
            </span>
            <button
              className="chat-send"
              type="button"
              aria-label="发送消息"
              disabled={sending || !input.trim()}
              onClick={() => void handleSend()}
            >
              {sending ? (
                <Loader2 className="icon" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
              ) : (
                <Send className="icon" aria-hidden="true" />
              )}
            </button>
          </div>
        </section>
      </div>
    </>
  )
}
