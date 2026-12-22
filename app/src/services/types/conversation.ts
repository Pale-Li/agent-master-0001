export interface Conversation {
  id: string
  agentId: string
  agentName: string
  userId: string
  userName?: string
  status: 'active' | 'completed' | 'error' | 'failed'
  turnCount: number
  totalTokens?: number
  totalCost?: number
  totalDuration?: number
  tokenUsage?: number
  cost?: number
  duration?: number
  satisfaction?: 'positive' | 'negative' | number | null
  startedAt: string
  endedAt?: string
  tags?: string[]
  errorMessage?: string
}

export interface ConversationDetail extends Conversation {
  turns: ConversationTurn[]
  annotation?: ConversationAnnotation
}

export interface ConversationTurn {
  id: string
  conversationId?: string
  role: 'user' | 'assistant'
  content: string
  timestamp: string
  tokenCount?: number
  toolCalls?: unknown[]
  trace?: TurnTrace
}

export interface TurnTrace {
  steps: TraceStep[]
  inputTokens: number
  outputTokens: number
  totalDuration: number
  model: string
}

export interface TraceStep {
  id?: string
  turnId?: string
  startTime?: string
  endTime?: string
  type: 'receive' | 'retrieval' | 'tool_call' | 'prompt_build' | 'llm_call' | 'response' | 'llm' | 'tool'
  name: string
  duration: number
  status?: string
  detail?: Record<string, unknown>
  tokenUsage?: {
    prompt?: number
    completion?: number
    total?: number
  }
  metadata?: Record<string, unknown>
  input?: unknown
  output?: unknown
}

export interface ConversationAnnotation {
  rating: number
  tags: string[]
  notes: string
  annotatedBy: string
  annotatedAt: string
}
