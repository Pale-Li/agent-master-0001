import { useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  BookOpen,
  Bot,
  Check,
  Cpu,
  FileText,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { agentService } from '@/services/agent'
import { AgentBackLink } from './shared-ui'
import { modelLabel, typeLabel, useModels } from './shared'
import {
  DEFAULT_AGENT_CONFIG,
  configToForm,
  formToConfig,
  type AgentConfigForm,
} from './config'

interface AgentFormState {
  name: string
  description: string
  type: string
  model_id?: number
  config: AgentConfigForm
}

const INITIAL_FORM: AgentFormState = {
  name: '',
  description: '',
  type: 'conversation',
  model_id: undefined,
  config: { ...DEFAULT_AGENT_CONFIG },
}

function normalizeType(type: string): string {
  if (type === 'conversational') return 'conversation'
  if (type === 'analytical') return 'analysis'
  return type || 'conversation'
}

function toNumber(value: string, fallback: number): number {
  const parsed = Number(value)
  return Number.isNaN(parsed) ? fallback : parsed
}

export default function AgentCreate() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const toast = useToast()
  const { hasPermission } = useAuth()
  const models = useModels()

  const canPublish = hasPermission('agent:publish')
  const [formData, setFormData] = useState<AgentFormState>(INITIAL_FORM)
  const [baseConfig, setBaseConfig] = useState<Record<string, unknown> | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!id) {
      setFormData(INITIAL_FORM)
      setBaseConfig(null)
      return
    }
    let active = true
    const loadAgent = async () => {
      try {
        const agent = await agentService.getAgent(Number(id))
        if (!active) return
        setBaseConfig(agent.config ?? null)
        setFormData({
          name: agent.name,
          description: agent.description ?? '',
          type: normalizeType(agent.type),
          model_id: agent.model_id ?? undefined,
          config: configToForm(agent.config),
        })
      } catch (error) {
        console.error('加载 Agent 失败:', error)
        toast('加载 Agent 配置失败，请稍后重试', 'warn')
      }
    }
    void loadAgent()
    return () => {
      active = false
    }
  }, [id, toast])

  const setConfig = (patch: Partial<AgentConfigForm>) =>
    setFormData((current) => ({ ...current, config: { ...current.config, ...patch } }))

  const save = async (publishAfterSave: boolean) => {
    if (!formData.name.trim()) {
      toast('请填写 Agent 名称', 'warn')
      return
    }
    setSaving(true)
    try {
      const payload = {
        name: formData.name.trim(),
        description: formData.description,
        type: formData.type,
        model_id: formData.model_id,
        config: formToConfig(formData.config, baseConfig),
      }
      const saved = id
        ? await agentService.updateAgent(Number(id), payload)
        : await agentService.createAgent(payload)
      if (publishAfterSave && canPublish) {
        await agentService.publishAgent(saved.id, '保存配置后立即发布')
      }
      toast(publishAfterSave && canPublish ? 'Agent 已保存并发布' : 'Agent 配置已保存')
      navigate(`/agents/${saved.id}`)
    } catch (error) {
      console.error('保存 Agent 失败:', error)
      toast('保存失败，请稍后重试', 'warn')
    } finally {
      setSaving(false)
    }
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void save(false)
  }

  return (
    <>
      <AgentBackLink to="/agents" label="返回 Agent 管理" />
      <PageHeader
        title={id ? '编辑 Agent' : '新建 Agent'}
        sub="配置 Agent 的基础信息、模型、系统提示词与知识库工具，保存后可以发布版本。"
        actions={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => navigate('/agents')}>
              <span>取消</span>
            </button>
            <button
              className="btn btn-primary"
              type="button"
              disabled={saving || !canPublish}
              title={canPublish ? undefined : '缺少 agent:publish 权限'}
              onClick={() => void save(true)}
            >
              <Check className="icon" aria-hidden="true" />
              <span>{saving ? '保存中…' : '保存并发布'}</span>
            </button>
          </>
        }
      />

      <div className="form-layout">
        <form className="panel" onSubmit={handleSubmit}>
          <div className="panel-body pt-18">
            <section className="form-section" id="section-basic">
              <h3 className="form-section-title">
                <Bot className="icon" aria-hidden="true" />
                基础信息
              </h3>
              <div className="form-grid">
                <div className="field-row">
                  <div className="field">
                    <label className="label" htmlFor="agent-name">
                      Agent 名称<span className="req">*</span>
                    </label>
                    <input
                      className="input"
                      id="agent-name"
                      type="text"
                      required
                      placeholder="请输入 Agent 名称"
                      value={formData.name}
                      onChange={(event) =>
                        setFormData((current) => ({ ...current, name: event.target.value }))
                      }
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="agent-type">
                      Agent 类型<span className="req">*</span>
                    </label>
                    <select
                      className="select"
                      id="agent-type"
                      value={formData.type}
                      onChange={(event) =>
                        setFormData((current) => ({ ...current, type: event.target.value }))
                      }
                    >
                      <option value="conversation">对话型 conversation</option>
                      <option value="analysis">分析型 analysis</option>
                      <option value="creative">创作型 creative</option>
                      <option value="tool">工具型 tool</option>
                      <option value="workflow">工作流 workflow</option>
                    </select>
                  </div>
                </div>
                <div className="field">
                  <label className="label" htmlFor="agent-desc">
                    描述
                  </label>
                  <textarea
                    className="textarea"
                    id="agent-desc"
                    rows={2}
                    placeholder="简要说明 Agent 的用途"
                    value={formData.description}
                    onChange={(event) =>
                      setFormData((current) => ({ ...current, description: event.target.value }))
                    }
                  />
                </div>
              </div>
            </section>

            <section className="form-section" id="section-model">
              <h3 className="form-section-title">
                <Cpu className="icon" aria-hidden="true" />
                模型与推理
              </h3>
              <div className="form-grid">
                <div className="field-row">
                  <div className="field">
                    <label className="label" htmlFor="agent-model">
                      绑定模型
                    </label>
                    <select
                      className="select"
                      id="agent-model"
                      value={formData.model_id ?? ''}
                      onChange={(event) =>
                        setFormData((current) => ({
                          ...current,
                          model_id: event.target.value ? Number(event.target.value) : undefined,
                        }))
                      }
                    >
                      <option value="">未绑定</option>
                      {models.map((model) => (
                        <option key={model.id} value={model.id}>
                          {modelLabel(models, model.id)}
                        </option>
                      ))}
                    </select>
                    <p className="hint">
                      模型来自模型管理；缺少 model:list 权限时选择器可能为空，可稍后在详情页确认。
                    </p>
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="agent-temp">
                      温度 temperature
                    </label>
                    <input
                      className="input"
                      id="agent-temp"
                      type="number"
                      min={0}
                      max={2}
                      step={0.1}
                      value={formData.config.temperature}
                      onChange={(event) =>
                        setConfig({ temperature: toNumber(event.target.value, 0) })
                      }
                    />
                    <p className="hint">范围 0–2，数值越高回答越发散。</p>
                  </div>
                </div>
                <div className="field-row">
                  <div className="field">
                    <label className="label" htmlFor="agent-maxtokens">
                      最大输出 Tokens
                    </label>
                    <input
                      className="input"
                      id="agent-maxtokens"
                      type="number"
                      min={1}
                      value={formData.config.max_tokens}
                      onChange={(event) =>
                        setConfig({ max_tokens: toNumber(event.target.value, 4096) })
                      }
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="agent-top-p">
                      Top P
                    </label>
                    <input
                      className="input"
                      id="agent-top-p"
                      type="number"
                      min={0}
                      max={1}
                      step={0.1}
                      value={formData.config.top_p}
                      onChange={(event) => setConfig({ top_p: toNumber(event.target.value, 1) })}
                    />
                  </div>
                </div>
              </div>
            </section>

            <section className="form-section" id="section-prompt">
              <h3 className="form-section-title">
                <FileText className="icon" aria-hidden="true" />
                系统提示词
              </h3>
              <div className="field">
                <label className="label" htmlFor="agent-prompt">
                  System Prompt
                </label>
                <textarea
                  className="textarea"
                  id="agent-prompt"
                  rows={4}
                  placeholder="定义 Agent 的角色、任务和约束条件"
                  value={formData.config.system_prompt}
                  onChange={(event) => setConfig({ system_prompt: event.target.value })}
                />
                <p className="hint">提示词会作为每次对话的系统消息发送给模型，可引用 {'{变量}'} 占位符。</p>
              </div>
            </section>

            <section className="form-section" id="section-rag">
              <h3 className="form-section-title">
                <BookOpen className="icon" aria-hidden="true" />
                知识库与工具
              </h3>
              <div className="field">
                <span className="label">知识库检索</span>
                <div className="option-list">
                  <div className="option-row">
                    <label className="checkbox-row">
                      <input
                        className="checkbox"
                        type="checkbox"
                        checked={formData.config.rag_enabled}
                        onChange={(event) => setConfig({ rag_enabled: event.target.checked })}
                      />
                      启用知识库检索
                    </label>
                    <button
                      className="switch"
                      type="button"
                      role="switch"
                      aria-checked={formData.config.rag_enabled}
                      aria-label="启用知识库检索"
                      onClick={() => setConfig({ rag_enabled: !formData.config.rag_enabled })}
                    />
                  </div>
                </div>
                {formData.config.rag_enabled ? (
                  <div className="field-row field-row--3 mt-12">
                    <div className="field">
                      <label className="label" htmlFor="agent-retrieval">
                        检索策略
                      </label>
                      <select
                        className="select"
                        id="agent-retrieval"
                        value={formData.config.retrieval_strategy}
                        onChange={(event) => setConfig({ retrieval_strategy: event.target.value })}
                      >
                        <option value="vector">向量检索</option>
                        <option value="fulltext">全文检索</option>
                        <option value="hybrid">混合检索</option>
                      </select>
                    </div>
                    <div className="field">
                      <label className="label" htmlFor="agent-top-k">
                        Top K
                      </label>
                      <input
                        className="input"
                        id="agent-top-k"
                        type="number"
                        min={1}
                        value={formData.config.top_k}
                        onChange={(event) => setConfig({ top_k: toNumber(event.target.value, 5) })}
                      />
                    </div>
                    <div className="field">
                      <label className="label" htmlFor="agent-threshold">
                        相似度阈值
                      </label>
                      <input
                        className="input"
                        id="agent-threshold"
                        type="number"
                        min={0}
                        max={1}
                        step={0.05}
                        value={formData.config.similarity_threshold}
                        onChange={(event) =>
                          setConfig({ similarity_threshold: toNumber(event.target.value, 0.7) })
                        }
                      />
                    </div>
                  </div>
                ) : null}
              </div>
              <div className="field mt-12">
                <span className="label">工具调用</span>
                <div className="option-list">
                  <div className="option-row">
                    <label className="checkbox-row">
                      <input
                        className="checkbox"
                        type="checkbox"
                        checked={formData.config.tools_enabled}
                        onChange={(event) => setConfig({ tools_enabled: event.target.checked })}
                      />
                      启用工具调用
                    </label>
                    <button
                      className="switch"
                      type="button"
                      role="switch"
                      aria-checked={formData.config.tools_enabled}
                      aria-label="启用工具调用"
                      onClick={() => setConfig({ tools_enabled: !formData.config.tools_enabled })}
                    />
                  </div>
                </div>
                <p className="hint">启用后由后端按工具配置执行调用，具体工具范围在工具管理中维护。</p>
              </div>
            </section>

            <section className="form-section" id="section-advanced">
              <h3 className="form-section-title">
                <SlidersHorizontal className="icon" aria-hidden="true" />
                高级配置
              </h3>
              <div className="form-grid">
                <div className="field">
                  <label className="label" htmlFor="agent-welcome">
                    欢迎语
                  </label>
                  <input
                    className="input"
                    id="agent-welcome"
                    type="text"
                    placeholder="Agent 的第一句话"
                    value={formData.config.welcome_message}
                    onChange={(event) => setConfig({ welcome_message: event.target.value })}
                  />
                </div>
                <div className="field-row">
                  <div className="field">
                    <label className="label" htmlFor="agent-max-turns">
                      对话轮数限制
                    </label>
                    <input
                      className="input"
                      id="agent-max-turns"
                      type="number"
                      min={1}
                      value={formData.config.max_turns}
                      onChange={(event) => setConfig({ max_turns: toNumber(event.target.value, 20) })}
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="agent-timeout">
                      超时时间（秒）
                    </label>
                    <input
                      className="input"
                      id="agent-timeout"
                      type="number"
                      min={1}
                      value={formData.config.timeout}
                      onChange={(event) => setConfig({ timeout: toNumber(event.target.value, 30) })}
                    />
                  </div>
                </div>
              </div>
            </section>

            <div className="form-actions">
              <button className="btn btn-ghost" type="button" onClick={() => navigate('/agents')}>
                取消
              </button>
              <button className="btn btn-primary" type="submit" disabled={saving}>
                <Wrench className="icon" aria-hidden="true" />
                <span>{saving ? '保存中…' : id ? '保存修改' : '保存配置'}</span>
              </button>
            </div>
          </div>
        </form>

        <aside className="sticky-side">
          <Panel title="页面导航">
            <nav className="section-nav" aria-label="页面内导航">
              <a href="#section-basic">基础信息</a>
              <a href="#section-model">模型与推理</a>
              <a href="#section-prompt">系统提示词</a>
              <a href="#section-rag">知识库与工具</a>
              <a href="#section-advanced">高级配置</a>
            </nav>
          </Panel>

          <Panel title="配置预览" sub="保存前核对关键字段">
            <dl className="kv-list">
              <div className="kv-row">
                <dt>Agent 名称</dt>
                <dd>{formData.name || '未填写'}</dd>
              </div>
              <div className="kv-row">
                <dt>类型</dt>
                <dd>{typeLabel(formData.type)}</dd>
              </div>
              <div className="kv-row">
                <dt>绑定模型</dt>
                <dd>{modelLabel(models, formData.model_id)}</dd>
              </div>
              <div className="kv-row">
                <dt>温度</dt>
                <dd>{formData.config.temperature}</dd>
              </div>
              <div className="kv-row">
                <dt>最大输出</dt>
                <dd>{formData.config.max_tokens} Tokens</dd>
              </div>
              <div className="kv-row">
                <dt>知识库检索</dt>
                <dd>{formData.config.rag_enabled ? '已启用' : '未启用'}</dd>
              </div>
              <div className="kv-row">
                <dt>工具调用</dt>
                <dd>{formData.config.tools_enabled ? '已启用' : '未启用'}</dd>
              </div>
            </dl>
            <div className="mt-12">
              <InfoBanner>
                新建后的 Agent 默认处于草稿状态，版本号为 v0.1；首次发布后生成 v1.0 版本快照。
              </InfoBanner>
            </div>
          </Panel>
        </aside>
      </div>
    </>
  )
}
