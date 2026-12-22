import { conversationService } from '@/services/conversation'

/**
 * 对话日志页面使用的视图类型。
 *
 * 后端真实字段以 `@/services/types/conversation` 为准（totalTokens / totalCost /
 * totalDuration 等）；演示 mock 中仍保留历史字段（tokenUsage / cost / duration、
 * userName、failed 状态），因此这里同时兼容两套字段，展示时优先使用真实字段。
 */
export interface ConversationView {
  id: string
  agentId?: string
  agentName: string
  userId?: string
  userName?: string
  status: string
  turnCount: number
  totalTokens?: number
  tokenUsage?: number
  totalCost?: number
  cost?: number
  totalDuration?: number
  duration?: number
  satisfaction?: string | number | null
  startedAt: string
  endedAt?: string
  errorMessage?: string
}

export interface ToolCallView {
  toolId?: string
  toolName?: string
  duration?: number
  status?: string
}

export interface ConversationTurnView {
  id: string
  role: 'user' | 'assistant' | string
  content: string
  timestamp: string
  tokenCount?: number
  toolCalls?: ToolCallView[]
}

export interface TraceTokenUsage {
  prompt?: number
  completion?: number
  total?: number
}

export interface TraceStepView {
  id?: string
  type: string
  name: string
  duration: number
  status?: string
  tokenUsage?: TraceTokenUsage
  metadata?: Record<string, unknown>
  detail?: Record<string, unknown>
  input?: unknown
  output?: unknown
}

export interface ConversationPageLike {
  data?: ConversationView[] | { items?: ConversationView[]; total?: number }
  items?: ConversationView[]
  total?: number
  page?: number
  pageSize?: number
}

interface ConversationApi {
  getConversations(params?: {
    page?: number
    pageSize?: number
    search?: string
    status?: string
  }): Promise<ConversationPageLike>
  getConversation(id: string): Promise<ConversationView>
  getConversationTurns(id: string): Promise<ConversationTurnView[]>
  getTraceSteps(turnId: string): Promise<TraceStepView[]>
  exportConversation(id: string, format: 'json' | 'txt'): Promise<Blob>
}

export const conversationApi = conversationService as unknown as ConversationApi

export function normalizeConversationPage(result: ConversationPageLike): {
  items: ConversationView[]
  total: number
  page: number
} {
  const payload = result.data
  const items = Array.isArray(payload)
    ? payload
    : payload?.items ?? result.items ?? []
  const total =
    result.total ??
    (Array.isArray(payload)
      ? items.length
      : payload?.total ?? result.items?.length ?? items.length)
  return { items, total, page: result.page ?? 1 }
}

export type BadgeTone = 'teal' | 'azure' | 'amber' | 'slate'

export function statusMeta(status: string): { label: string; tone: BadgeTone } {
  switch (status) {
    case 'completed':
      return { label: '已完成', tone: 'teal' }
    case 'active':
      return { label: '进行中', tone: 'azure' }
    case 'error':
    case 'failed':
      return { label: '异常', tone: 'amber' }
    case 'timeout':
      return { label: '超时', tone: 'amber' }
    default:
      return { label: status || '未知', tone: 'slate' }
  }
}

export function satisfactionMeta(value: ConversationView['satisfaction']): {
  label: string
  tone: BadgeTone
} | null {
  if (value === null || value === undefined || value === '') return null
  if (value === 'positive' || (typeof value === 'number' && value >= 4)) {
    return { label: '满意', tone: 'teal' }
  }
  if (value === 'negative' || (typeof value === 'number' && value <= 2)) {
    return { label: '不满意', tone: 'amber' }
  }
  return { label: typeof value === 'number' ? `${value} 分` : String(value), tone: 'slate' }
}

export function tokenTotal(item: ConversationView): number {
  return item.totalTokens ?? item.tokenUsage ?? 0
}

export function costTotal(item: ConversationView): number {
  return item.totalCost ?? item.cost ?? 0
}

export function durationTotal(item: ConversationView): number {
  return item.totalDuration ?? item.duration ?? 0
}

export function userLabel(item: ConversationView): string {
  return item.userName || item.userId || '匿名用户'
}

export function formatDateTime(value?: string): string {
  if (!value) return '-'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN', { hour12: false })
}

export function formatTime(value?: string): string {
  if (!value) return '-'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleTimeString('zh-CN', { hour12: false })
}

export function formatNumber(value: number): string {
  return value.toLocaleString('zh-CN')
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0 s'
  return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)} s`
}

export function formatCost(value: number): string {
  return `¥${value.toFixed(4)}`
}

const TRACE_TYPE_LABELS: Record<string, string> = {
  receive: '接收请求',
  retrieval: '知识库检索',
  tool_call: '工具调用',
  prompt_build: 'Prompt 构建',
  llm_call: '模型调用',
  response: '响应输出',
  llm: '模型调用',
  tool: '工具调用',
  prompt: 'Prompt 构建',
}

export function traceTypeLabel(type: string): string {
  return TRACE_TYPE_LABELS[type] ?? type
}

export function formatValue(value: unknown): string {
  if (value === null || value === undefined) return '-'
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}
