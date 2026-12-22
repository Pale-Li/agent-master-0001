const TOOL_STATUS: Record<string, { label: string; tone: string }> = {
  enabled: { label: '已启用', tone: 'teal' },
  disabled: { label: '已禁用', tone: 'slate' },
  error: { label: '异常', tone: 'amber' },
}

export function ToolStatusBadge({ status }: { status: string }) {
  const item = TOOL_STATUS[status] ?? { label: status || '-', tone: 'slate' }
  return <span className={`badge badge--${item.tone}`}>{item.label}</span>
}

const TOOL_TYPES: Record<string, string> = {
  builtin: '内置工具',
  http_api: 'HTTP API',
  custom_function: '自定义函数',
  api: 'HTTP API',
  function: '自定义函数',
  database: '数据库',
}

export function toolTypeLabel(type: string | null | undefined) {
  if (!type) return '-'
  return TOOL_TYPES[type] ?? type
}

export function percent(value: number | null | undefined) {
  if (value === null || value === undefined || Number.isNaN(value)) return '-'
  return `${value.toFixed(1)}%`
}
