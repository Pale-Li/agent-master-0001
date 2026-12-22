import { useEffect, useState } from 'react'
import { modelService, type ModelRead } from '@/services/model'

export interface StatusMeta {
  label: string
  badge: string
}

const STATUS_META: Record<string, StatusMeta> = {
  active: { label: '运行中', badge: 'badge badge--teal' },
  inactive: { label: '已停用', badge: 'badge badge--slate' },
  error: { label: '异常', badge: 'badge badge--amber' },
  draft: { label: '草稿', badge: 'badge badge--slate' },
}

export function statusMeta(status: string): StatusMeta {
  return STATUS_META[status] ?? { label: status || '未知', badge: 'badge badge--slate' }
}

const TYPE_LABELS: Record<string, string> = {
  conversation: '对话型',
  conversational: '对话型',
  analysis: '分析型',
  analytical: '分析型',
  creative: '创作型',
  tool: '工具型',
  workflow: '工作流',
}

export function typeLabel(type: string): string {
  return TYPE_LABELS[type] ?? (type || '未知')
}

export function avatarText(name: string | null | undefined): string {
  const trimmed = (name ?? '').trim()
  return trimmed ? trimmed.charAt(0) : 'A'
}

const AVATAR_TONES = ['', 'teal', 'cyan', 'amber']

export function avatarTone(seed: string): string {
  let total = 0
  for (const char of seed) total += char.charCodeAt(0)
  return AVATAR_TONES[total % AVATAR_TONES.length]
}

export function formatNumber(value: number | null | undefined): string {
  return Number(value || 0).toLocaleString('zh-CN')
}

export function ratePercent(value: number | null | undefined): string {
  const rate = Number(value || 0)
  const percent = rate > 0 && rate <= 1 ? rate * 100 : rate
  return `${percent.toFixed(1)}%`
}

export function formatDateTime(value?: string | null): string {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('zh-CN', { hour12: false })
}

export function formatDate(value?: string | null): string {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString('zh-CN')
}

export function useModels(): ModelRead[] {
  const [models, setModels] = useState<ModelRead[]>([])

  useEffect(() => {
    let active = true
    modelService
      .getModels({ page: 1, page_size: 100 })
      .then((result) => {
        if (active) setModels(result.items)
      })
      .catch(() => {
        // 缺少 model:list 权限或接口不可用时，回退为展示模型 ID
      })
    return () => {
      active = false
    }
  }, [])

  return models
}

export function modelLabel(models: ModelRead[], id?: number | null): string {
  if (id === null || id === undefined) return '未配置'
  const model = models.find((item) => item.id === id)
  if (!model) return `模型 #${id}`
  return model.provider_name ? `${model.name}（${model.provider_name}）` : model.name
}
