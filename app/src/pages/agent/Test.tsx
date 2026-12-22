import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { RotateCcw, Send } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { EmptyState } from '@/components/dawn/EmptyState'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { useToast } from '@/components/dawn/Toast'
import { agentService } from '@/services/agent'
import type { AgentRead } from '@/services/agent'
import { AgentBackLink, StatusBadge } from './shared-ui'
import { avatarText, modelLabel, useModels } from './shared'
import { configToForm } from './config'

interface ChatMessage {
  id: number
  role: 'assistant' | 'user'
  content: string
  meta?: string
}

function buildWelcome(agent: AgentRead | null): string {
  const configured = agent ? configToForm(agent.config).welcome_message : ''
  if (configured.trim()) return configured
  return agent ? `你好，我是 ${agent.name}，请问有什么可以帮你？` : '你好，请问有什么可以帮你？'
}

function buildReply(question: string, agent: AgentRead | null): string {
  const name = agent?.name ?? 'Agent'
  if (question.includes('回滚')) {
    return `进入「${name}」详情页的「版本历史」，找到希望恢复的版本，点击「回滚到此版本」并确认即可。回滚后配置会切换为该版本快照，Agent 状态会重置为已停用，需要重新启动。`
  }
  if (question.includes('创建') || question.includes('新建')) {
    return '在「Agent 管理」中点击右上角的「新建 Agent」，填写名称并选择绑定模型，配置系统提示词；按需启用知识库检索与工具调用后保存，即可在详情页发布版本。'
  }
  return `（本地模拟回复）已收到你的问题：「${question}」。当前后端尚未提供 Agent 对话测试接口，因此这里无法返回真实模型回答。你仍可查看左侧配置，确认模型、温度以及知识库和工具开关是否符合预期。`
}

export default function AgentTest() {
  const { id } = useParams<{ id: string }>()
  const toast = useToast()
  const models = useModels()

  const [agent, setAgent] = useState<AgentRead | null>(null)
  const [loading, setLoading] = useState(true)
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [ragEnabled, setRagEnabled] = useState(false)
  const [toolsEnabled, setToolsEnabled] = useState(false)
  const [streamEnabled, setStreamEnabled] = useState(true)

  const nextId = useRef(2)
  const timerRef = useRef<number | null>(null)
  const bodyRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!id) return
    let active = true
    const loadAgent = async () => {
      setLoading(true)
      try {
        const agentData = await agentService.getAgent(Number(id))
        if (!active) return
        setAgent(agentData)
        const formConfig = configToForm(agentData.config)
        setRagEnabled(formConfig.rag_enabled)
        setToolsEnabled(formConfig.tools_enabled)
        setMessages([
          { id: 1, role: 'assistant', content: buildWelcome(agentData), meta: '欢迎语 · 模拟会话' },
        ])
        nextId.current = 2
      } catch (error) {
        console.error('加载 Agent 失败:', error)
        toast('加载 Agent 配置失败，请稍后重试', 'warn')
      } finally {
        if (active) setLoading(false)
      }
    }
    void loadAgent()
    return () => {
      active = false
    }
  }, [id, toast])

  useEffect(() => {
    const element = bodyRef.current
    if (element) element.scrollTop = element.scrollHeight
  }, [messages, sending])

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    },
    [],
  )

  const handleSend = () => {
    const text = input.trim()
    if (!text || sending) return
    const userId = nextId.current++
    setMessages((current) => [
      ...current,
      { id: userId, role: 'user', content: text },
    ])
    setInput('')
    setSending(true)
    timerRef.current = window.setTimeout(() => {
      const replyId = nextId.current++
      setMessages((current) => [
        ...current,
        {
          id: replyId,
          role: 'assistant',
          content: buildReply(text, agent),
          meta: '本地模拟 · 后端未提供测试接口',
        },
      ])
      setSending(false)
      timerRef.current = null
    }, 420)
  }

  const handleClear = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    setSending(false)
    setInput('')
    nextId.current = 2
    setMessages([
      { id: 1, role: 'assistant', content: buildWelcome(agent), meta: '欢迎语 · 模拟会话' },
    ])
    toast('对话已清空')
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
        <EmptyState
          title="未找到 Agent"
          description="该 Agent 可能已被删除，或当前账号没有访问权限。"
        />
      </>
    )
  }

  const userCount = messages.filter((message) => message.role === 'user').length
  const modelConfig = (agent.config?.model ?? {}) as Record<string, unknown>
  const temperature = modelConfig.temperature ?? agent.config?.temperature ?? '-'
  const assistantAvatar = avatarText(agent.name)

  return (
    <>
      <AgentBackLink to={`/agents/${agent.id}`} label="返回 Agent 详情" />
      <PageHeader
        title="对话测试"
        sub="使用当前 Agent 配置与知识库进行模拟对话，验证回答质量与引用来源。"
        actions={
          <button className="btn btn-ghost" type="button" onClick={handleClear}>
            <RotateCcw className="icon" aria-hidden="true" />
            <span>清空对话</span>
          </button>
        }
      />

      <div className="chat-shell">
        <aside className="sticky-side">
          <Panel title="测试配置" sub="当前生效的会话参数">
            <dl className="kv-list">
              <div className="kv-row">
                <dt>Agent</dt>
                <dd>{agent.name}</dd>
              </div>
              <div className="kv-row">
                <dt>版本</dt>
                <dd>
                  <span className="code">{agent.version || '-'}</span>
                </dd>
              </div>
              <div className="kv-row">
                <dt>模型</dt>
                <dd>{modelLabel(models, agent.model_id)}</dd>
              </div>
              <div className="kv-row">
                <dt>温度</dt>
                <dd>{String(temperature)}</dd>
              </div>
            </dl>

            <hr className="divider" />

            <div className="option-list">
              <div className="option-row">
                <span>启用知识库检索</span>
                <button
                  className="switch"
                  type="button"
                  role="switch"
                  aria-checked={ragEnabled}
                  aria-label="启用知识库检索"
                  onClick={() => setRagEnabled((value) => !value)}
                />
              </div>
              <div className="option-row">
                <span>启用工具调用</span>
                <button
                  className="switch"
                  type="button"
                  role="switch"
                  aria-checked={toolsEnabled}
                  aria-label="启用工具调用"
                  onClick={() => setToolsEnabled((value) => !value)}
                />
              </div>
              <div className="option-row">
                <span>流式输出</span>
                <button
                  className="switch"
                  type="button"
                  role="switch"
                  aria-checked={streamEnabled}
                  aria-label="流式输出"
                  onClick={() => setStreamEnabled((value) => !value)}
                />
              </div>
            </div>

            <div className="mt-12">
              <InfoBanner tone="warn">
                当前后端未提供 Agent 测试对话接口，发送消息将返回本地模拟回复，仅用于验证界面交互。
              </InfoBanner>
            </div>
          </Panel>
        </aside>

        <section className="panel chat-panel" aria-label="对话测试">
          <div className="chat-head">
            <div className="inline">
              <span className="cell-avatar">{assistantAvatar}</span>
              <div>
                <strong className="cell-main d-block">{agent.name}</strong>
                <span className="hint">
                  {agent.version || '-'}，{modelLabel(models, agent.model_id)}
                </span>
              </div>
              <StatusBadge status={agent.status} />
            </div>
            <span className="chip chip--slate">已发送 {userCount} 轮测试</span>
          </div>

          <div className="chat-body" ref={bodyRef}>
            {messages.map((message) => (
              <div
                key={message.id}
                className={`msg${message.role === 'user' ? ' is-user' : ''}`}
              >
                <span className="msg-avatar">
                  {message.role === 'user' ? '我' : assistantAvatar}
                </span>
                <div className="msg-bubble">
                  <p style={{ whiteSpace: 'pre-line' }}>{message.content}</p>
                  {message.meta ? (
                    <div className="msg-meta">
                      <span>{message.meta}</span>
                    </div>
                  ) : null}
                </div>
              </div>
            ))}
            {sending ? (
              <div className="msg">
                <span className="msg-avatar">{assistantAvatar}</span>
                <div className="msg-bubble muted">正在生成模拟回复…</div>
              </div>
            ) : null}
          </div>

          <form
            className="chat-composer"
            onSubmit={(event) => {
              event.preventDefault()
              handleSend()
            }}
          >
            <textarea
              name="message"
              placeholder="输入测试问题，按 Enter 发送，Shift + Enter 换行"
              aria-label="测试问题"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  handleSend()
                }
              }}
            />
            <button
              className="chat-send"
              type="submit"
              aria-label="发送消息"
              disabled={sending || !input.trim()}
            >
              <Send className="icon" aria-hidden="true" />
            </button>
          </form>
        </section>
      </div>
    </>
  )
}
