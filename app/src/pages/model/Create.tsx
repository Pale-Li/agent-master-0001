import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Check, Cpu, Layers, Loader2, Plus, Save, TrendingUp } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { modelService } from '@/services/model'
import type { ProviderRead } from '@/services/model'

const CAPABILITY_OPTIONS = [
  { value: 'chat', label: '对话 chat' },
  { value: 'completion', label: '补全 completion' },
  { value: 'embedding', label: '向量 embedding' },
  { value: 'vision', label: '视觉理解 vision' },
  { value: 'image', label: '图像生成 image' },
  { value: 'audio', label: '音频 audio' },
  { value: 'function_calling', label: '工具调用 function_call' },
]

const CAPABILITY_LABELS: Record<string, string> = {
  chat: '对话',
  completion: '补全',
  embedding: '向量',
  vision: '视觉',
  image: '图像',
  audio: '音频',
  function_calling: '工具调用',
  function_call: '工具调用',
  streaming: '流式',
  long_context: '长上下文',
}

const CURRENCIES = ['K tokens', 'M tokens', '1K tokens']

function formatContext(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(value % 1_000_000 === 0 ? 0 : 1)}M`
  if (value >= 1_000) return `${(value / 1_000).toFixed(value % 1_000 === 0 ? 0 : 1)}K`
  return String(value)
}

export default function ModelCreate() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const toast = useToast()
  const { hasPermission } = useAuth()
  const isEdit = Boolean(id)

  const [loading, setLoading] = useState(isEdit)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [providers, setProviders] = useState<ProviderRead[]>([])
  const [formData, setFormData] = useState({
    name: '',
    model_id: '',
    provider_id: 0,
    capabilities: [] as string[],
    context_length: 4096,
    input_price: 0,
    output_price: 0,
    currency: 'K tokens',
    is_default: false,
    description: '',
  })

  const canSave = isEdit ? hasPermission('model:update') : hasPermission('model:create')

  const loadProviders = useCallback(async () => {
    try {
      const res = await modelService.getProviders({ page: 1, page_size: 100 })
      setProviders(res.items)
    } catch (error) {
      console.error('加载供应商失败:', error)
      toast('加载供应商列表失败', 'warn')
    }
  }, [toast])

  const loadModel = useCallback(async () => {
    try {
      setLoading(true)
      const model = await modelService.getModel(Number(id))
      setFormData({
        name: model.name,
        model_id: model.model_id,
        provider_id: model.provider_id,
        capabilities: model.capabilities,
        context_length: model.context_length,
        input_price: model.input_price,
        output_price: model.output_price,
        currency: model.currency,
        is_default: model.is_default,
        description: model.description ?? '',
      })
    } catch (error) {
      console.error('加载模型失败:', error)
      setError('加载模型失败，请刷新后重试')
    } finally {
      setLoading(false)
    }
  }, [id])

  useEffect(() => {
    void loadProviders()
    if (id) void loadModel()
  }, [id, loadModel, loadProviders])

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!formData.provider_id) {
      setError('请选择供应商')
      return
    }
    if (!formData.name.trim() || !formData.model_id.trim()) {
      setError('请填写模型名称与模型标识')
      return
    }
    try {
      setSaving(true)
      setError('')
      const basePayload = {
        name: formData.name.trim(),
        capabilities: formData.capabilities,
        context_length: formData.context_length,
        input_price: formData.input_price,
        output_price: formData.output_price,
        currency: formData.currency,
        is_default: formData.is_default,
        description: formData.description.trim(),
      }
      if (isEdit) {
        await modelService.updateModel(Number(id), basePayload)
        toast('模型已更新')
      } else {
        await modelService.createModel({
          ...basePayload,
          model_id: formData.model_id.trim(),
          provider_id: formData.provider_id,
        })
        toast('模型已创建')
      }
      navigate('/models')
    } catch (error) {
      console.error('保存模型失败:', error)
      setError('保存模型失败，请稍后重试')
    } finally {
      setSaving(false)
    }
  }

  const toggleCapability = (capability: string) =>
    setFormData((current) => ({
      ...current,
      capabilities: current.capabilities.includes(capability)
        ? current.capabilities.filter((item) => item !== capability)
        : [...current.capabilities, capability],
    }))

  const selectedProvider = providers.find((provider) => provider.id === formData.provider_id)

  if (loading) {
    return (
      <>
        <PageHeader
          back={{ label: '返回模型管理', href: '/models' }}
          title={isEdit ? '编辑模型' : '添加模型'}
          sub="配置模型参数和定价信息。"
        />
        <div className="panel">
          <div className="panel-body muted">加载模型信息...</div>
        </div>
      </>
    )
  }

  return (
    <>
      <PageHeader
        back={{ label: '返回模型管理', href: '/models' }}
        title={isEdit ? '编辑模型' : '添加模型'}
        sub={isEdit ? '修改模型能力、上下文与价格配置。' : '登记一个新的语言模型并配置其供应商、能力与计价信息。'}
        actions={
          <button className="btn btn-ghost" type="button" onClick={() => navigate('/models')}>
            取消
          </button>
        }
      />

      {error ? <InfoBanner tone="warn">{error}</InfoBanner> : null}

      <div className="form-layout" style={{ marginTop: error ? 14 : 0 }}>
        <form className="panel" onSubmit={handleSubmit}>
          <div className="panel-body pt-18">
            <section className="form-section">
              <h3 className="form-section-title">
                <Cpu className="icon" aria-hidden="true" />
                基本信息
              </h3>
              <div className="form-grid">
                <div className="field-row">
                  <div className="field">
                    <label className="label" htmlFor="model-name">
                      模型名称<span className="req">*</span>
                    </label>
                    <input
                      className="input"
                      id="model-name"
                      type="text"
                      value={formData.name}
                      onChange={(event) => setFormData((current) => ({ ...current, name: event.target.value }))}
                      placeholder="如 GPT-4o"
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="model-id">
                      模型标识<span className="req">*</span>
                    </label>
                    <input
                      className="input"
                      id="model-id"
                      type="text"
                      value={formData.model_id}
                      onChange={(event) =>
                        setFormData((current) => ({ ...current, model_id: event.target.value }))
                      }
                      placeholder="如 gpt-4o"
                      readOnly={isEdit}
                    />
                    <p className="hint">{isEdit ? '模型标识只读，不可修改。' : 'API 调用时使用的实际模型标识符。'}</p>
                  </div>
                </div>
                <div className="field-row">
                  <div className="field">
                    <label className="label" htmlFor="model-provider">
                      所属供应商<span className="req">*</span>
                    </label>
                    <select
                      className="select"
                      id="model-provider"
                      value={formData.provider_id || ''}
                      disabled={isEdit}
                      onChange={(event) =>
                        setFormData((current) => ({ ...current, provider_id: Number(event.target.value) }))
                      }
                    >
                      <option value="">选择供应商</option>
                      {providers.map((provider) => (
                        <option key={provider.id} value={provider.id}>
                          {provider.name}
                        </option>
                      ))}
                    </select>
                    {providers.length === 0 ? (
                      <p className="hint">
                        暂无供应商，请先
                        <button
                          className="btn btn-quiet btn-sm"
                          type="button"
                          onClick={() => navigate('/models/providers')}
                        >
                          <Plus className="icon" aria-hidden="true" />
                          添加供应商
                        </button>
                      </p>
                    ) : (
                      <p className="hint">{isEdit ? '编辑时供应商不可修改。' : '模型将归属到所选供应商。'}</p>
                    )}
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="model-ctx">
                      上下文长度（tokens）<span className="req">*</span>
                    </label>
                    <input
                      className="input"
                      id="model-ctx"
                      type="number"
                      min={1}
                      value={formData.context_length}
                      onChange={(event) =>
                        setFormData((current) => ({
                          ...current,
                          context_length: Number.parseInt(event.target.value, 10) || 0,
                        }))
                      }
                      placeholder="4096"
                    />
                    <p className="hint">当前约为 {formatContext(formData.context_length)} tokens</p>
                  </div>
                </div>
                <div className="field">
                  <label className="label" htmlFor="model-desc">
                    描述
                  </label>
                  <textarea
                    className="textarea"
                    id="model-desc"
                    rows={2}
                    value={formData.description}
                    onChange={(event) =>
                      setFormData((current) => ({ ...current, description: event.target.value }))
                    }
                    placeholder="模型简介"
                  />
                </div>
              </div>
            </section>

            <section className="form-section">
              <h3 className="form-section-title">
                <Layers className="icon" aria-hidden="true" />
                能力标签
              </h3>
              <div className="inline flex-wrap gap-18">
                {CAPABILITY_OPTIONS.map((capability) => (
                  <label key={capability.value} className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={formData.capabilities.includes(capability.value)}
                      onChange={() => toggleCapability(capability.value)}
                    />
                    {capability.label}
                  </label>
                ))}
              </div>
            </section>

            <section className="form-section">
              <h3 className="form-section-title">
                <TrendingUp className="icon" aria-hidden="true" />
                价格与状态
              </h3>
              <div className="form-grid">
                <div className="field-row field-row--3">
                  <div className="field">
                    <label className="label" htmlFor="model-in">
                      输入价格<span className="req">*</span>
                    </label>
                    <input
                      className="input"
                      id="model-in"
                      type="number"
                      min={0}
                      step="0.0001"
                      value={formData.input_price}
                      onChange={(event) =>
                        setFormData((current) => ({
                          ...current,
                          input_price: Number.parseFloat(event.target.value) || 0,
                        }))
                      }
                      placeholder="0.0000"
                    />
                    <p className="hint">每 {formData.currency}</p>
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="model-out">
                      输出价格<span className="req">*</span>
                    </label>
                    <input
                      className="input"
                      id="model-out"
                      type="number"
                      min={0}
                      step="0.0001"
                      value={formData.output_price}
                      onChange={(event) =>
                        setFormData((current) => ({
                          ...current,
                          output_price: Number.parseFloat(event.target.value) || 0,
                        }))
                      }
                      placeholder="0.0000"
                    />
                    <p className="hint">每 {formData.currency}</p>
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="model-currency">
                      计价单位
                    </label>
                    <select
                      className="select"
                      id="model-currency"
                      value={formData.currency}
                      onChange={(event) =>
                        setFormData((current) => ({ ...current, currency: event.target.value }))
                      }
                    >
                      {CURRENCIES.map((currency) => (
                        <option key={currency} value={currency}>
                          {currency}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="option-row">
                  <span className="setting-copy">
                    <strong>设为默认模型</strong>
                    <span>新建 Agent 时优先选择此模型</span>
                  </span>
                  <button
                    className="switch"
                    type="button"
                    role="switch"
                    aria-checked={formData.is_default}
                    aria-label="设为默认模型"
                    onClick={() =>
                      setFormData((current) => ({ ...current, is_default: !current.is_default }))
                    }
                  />
                </div>
              </div>
            </section>

            <div className="form-actions">
              <button className="btn btn-ghost" type="button" onClick={() => navigate('/models')}>
                取消
              </button>
              <button className="btn btn-primary" type="submit" disabled={saving || !canSave}>
                {saving ? (
                  <Loader2 className="icon" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
                ) : (
                  <Save className="icon" aria-hidden="true" />
                )}
                <span>{saving ? '保存中...' : isEdit ? '保存修改' : '保存模型'}</span>
              </button>
            </div>
          </div>
        </form>

        <aside className="sticky-side">
          <Panel title="模型卡片预览" sub="保存后在列表中展示的样式">
            <div className="role-card is-featured">
              <div className="role-card-head">
                <span className="inline">
                  <span className="cell-avatar">
                    {(formData.name || '模').charAt(0).toUpperCase()}
                  </span>
                  <div>
                    <strong className="cell-main d-block">{formData.name || '未命名模型'}</strong>
                    <span className="hint">{formData.model_id || 'model-id'}</span>
                  </div>
                </span>
                <span className="badge badge--teal">可用</span>
              </div>
              <p className="mt-12">{formData.description || '模型简介将展示在这里。'}</p>
              <div className="inline flex-wrap gap-6 mt-8">
                {formData.capabilities.length === 0 ? (
                  <span className="hint">未选择能力标签</span>
                ) : (
                  formData.capabilities.slice(0, 4).map((capability) => (
                    <span key={capability} className="chip chip--slate">
                      {CAPABILITY_LABELS[capability] ?? capability}
                    </span>
                  ))
                )}
              </div>
              <dl className="kv-list mt-12">
                <div className="kv-row">
                  <dt>供应商</dt>
                  <dd>{selectedProvider?.name ?? '未选择'}</dd>
                </div>
                <div className="kv-row">
                  <dt>上下文</dt>
                  <dd>{formatContext(formData.context_length)}</dd>
                </div>
                <div className="kv-row">
                  <dt>价格</dt>
                  <dd>
                    ${formData.input_price} / ${formData.output_price}
                  </dd>
                </div>
                <div className="kv-row">
                  <dt>默认模型</dt>
                  <dd>
                    {formData.is_default ? (
                      <span className="chip chip--teal">
                        <Check className="icon" aria-hidden="true" />
                        是
                      </span>
                    ) : (
                      '否'
                    )}
                  </dd>
                </div>
              </dl>
            </div>
          </Panel>

          <Panel title="权限提示">
            <InfoBanner>
              创建与编辑模型分别需要 <span className="code">model:create</span> 与{' '}
              <span className="code">model:update</span> 权限；供应商下拉加载需要{' '}
              <span className="code">provider:list</span> 权限。
            </InfoBanner>
          </Panel>
        </aside>
      </div>
    </>
  )
}
