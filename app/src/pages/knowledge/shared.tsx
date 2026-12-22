const STATUS_MAP: Record<string, { label: string; tone: string }> = {
  ready: { label: '就绪', tone: 'teal' },
  indexing: { label: '索引中', tone: 'azure' },
  empty: { label: '空', tone: 'slate' },
  error: { label: '错误', tone: 'amber' },
  completed: { label: '已完成', tone: 'teal' },
  processing: { label: '处理中', tone: 'azure' },
  pending: { label: '等待中', tone: 'slate' },
  failed: { label: '处理失败', tone: 'amber' },
}

export function StatusBadge({ status }: { status: string }) {
  const item = STATUS_MAP[status] ?? { label: status || '-', tone: 'slate' }
  return <span className={`badge badge--${item.tone}`}>{item.label}</span>
}

const CHUNK_METHODS: Record<string, string> = {
  fixed: '固定长度',
  sentence: '按句分段',
  paragraph: '按段落',
}

export function chunkMethodLabel(method: string | null | undefined) {
  if (!method) return '-'
  return CHUNK_METHODS[method] ?? method
}

const RETRIEVAL_STRATEGIES: Record<string, string> = {
  vector: '向量检索',
  fulltext: '全文检索',
  hybrid: '混合检索',
}

export function retrievalLabel(strategy: string | null | undefined) {
  if (!strategy) return '-'
  return RETRIEVAL_STRATEGIES[strategy] ?? strategy
}

export function formatDateTime(value?: string | null) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('zh-CN', { hour12: false })
}

export function formatDate(value?: string | null) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('zh-CN')
}

export function firstChar(value: string | null | undefined) {
  const text = (value ?? '').trim()
  return text ? text.charAt(0).toUpperCase() : '知'
}

export function fileBadge(fileType: string | null | undefined) {
  return (fileType ?? 'file').toUpperCase().slice(0, 3)
}
