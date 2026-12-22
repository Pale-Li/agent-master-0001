export interface AgentConfigForm {
  temperature: number
  max_tokens: number
  top_p: number
  system_prompt: string
  rag_enabled: boolean
  retrieval_strategy: string
  top_k: number
  similarity_threshold: number
  tools_enabled: boolean
  welcome_message: string
  max_turns: number
  timeout: number
}

export const DEFAULT_AGENT_CONFIG: AgentConfigForm = {
  temperature: 0.7,
  max_tokens: 4096,
  top_p: 1,
  system_prompt: '',
  rag_enabled: false,
  retrieval_strategy: 'hybrid',
  top_k: 5,
  similarity_threshold: 0.7,
  tools_enabled: false,
  welcome_message: '',
  max_turns: 20,
  timeout: 30,
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function str(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

/** 后端 config 为 {model, prompt, rag, tools, advanced} 嵌套结构，兼容旧的扁平字段。 */
export function configToForm(config: Record<string, unknown> | null | undefined): AgentConfigForm {
  const root = asRecord(config)
  const model = asRecord(root.model)
  const prompt = asRecord(root.prompt)
  const rag = asRecord(root.rag)
  const tools = asRecord(root.tools)
  const advanced = asRecord(root.advanced)
  return {
    temperature: num(model.temperature ?? root.temperature, DEFAULT_AGENT_CONFIG.temperature),
    max_tokens: num(model.maxTokens ?? root.max_tokens, DEFAULT_AGENT_CONFIG.max_tokens),
    top_p: num(model.topP ?? root.top_p, DEFAULT_AGENT_CONFIG.top_p),
    system_prompt: str(prompt.systemPrompt ?? root.system_prompt, DEFAULT_AGENT_CONFIG.system_prompt),
    rag_enabled: bool(rag.enabled ?? root.rag_enabled, DEFAULT_AGENT_CONFIG.rag_enabled),
    retrieval_strategy: str(
      rag.retrievalStrategy ?? root.retrieval_strategy,
      DEFAULT_AGENT_CONFIG.retrieval_strategy,
    ),
    top_k: num(rag.topK ?? root.top_k, DEFAULT_AGENT_CONFIG.top_k),
    similarity_threshold: num(
      rag.similarityThreshold ?? root.similarity_threshold,
      DEFAULT_AGENT_CONFIG.similarity_threshold,
    ),
    tools_enabled: bool(tools.enabled ?? root.tools_enabled, DEFAULT_AGENT_CONFIG.tools_enabled),
    welcome_message: str(
      advanced.welcomeMessage ?? root.welcome_message,
      DEFAULT_AGENT_CONFIG.welcome_message,
    ),
    max_turns: num(advanced.maxTurns ?? root.max_turns, DEFAULT_AGENT_CONFIG.max_turns),
    timeout: num(advanced.timeout ?? root.timeout, DEFAULT_AGENT_CONFIG.timeout),
  }
}

/** 保存时转回后端嵌套结构，并保留表单未覆盖的既有字段（如知识库/工具 ID）。 */
export function formToConfig(
  form: AgentConfigForm,
  base?: Record<string, unknown> | null,
): Record<string, unknown> {
  const root = asRecord(base)
  return {
    ...root,
    model: {
      ...asRecord(root.model),
      temperature: form.temperature,
      maxTokens: form.max_tokens,
      topP: form.top_p,
    },
    prompt: {
      ...asRecord(root.prompt),
      systemPrompt: form.system_prompt,
    },
    rag: {
      ...asRecord(root.rag),
      enabled: form.rag_enabled,
      retrievalStrategy: form.retrieval_strategy,
      topK: form.top_k,
      similarityThreshold: form.similarity_threshold,
    },
    tools: {
      ...asRecord(root.tools),
      enabled: form.tools_enabled,
    },
    advanced: {
      ...asRecord(root.advanced),
      welcomeMessage: form.welcome_message,
      maxTurns: form.max_turns,
      timeout: form.timeout,
    },
  }
}
