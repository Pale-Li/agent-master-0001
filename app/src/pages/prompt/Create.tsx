import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  FileText,
  History,
  ListTree,
  Loader2,
  Pencil,
  Plus,
  Save,
  Trash2,
  Upload,
} from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { Modal } from '@/components/dawn/Modal'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { promptService } from '@/services/prompt'
import type { PromptVariableSchema } from '@/services/prompt'

const CATEGORIES = [
  { value: 'customer-service', label: '客户服务' },
  { value: 'development', label: '研发提效' },
  { value: 'marketing', label: '内容创作' },
  { value: 'analysis', label: '数据分析' },
  { value: 'sales', label: '销售' },
  { value: 'technical', label: '技术' },
  { value: 'content', label: '内容' },
  { value: 'general', label: '通用' },
  { value: 'other', label: '其他' },
]

const VARIABLE_TYPES = ['string', 'number', 'boolean', 'text']

const DEFAULT_CONTENT = `# 角色设定\n你是{{company}}的专业助手。\n\n# 任务要求\n1. 友好专业\n2. 准确回答\n\n当前产品: {{product}}`

const EMPTY_VARIABLE: PromptVariableSchema = {
  name: '',
  type: 'string',
  description: '',
  required: true,
}

export default function PromptCreate() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const toast = useToast()
  const { hasPermission } = useAuth()
  const isEdit = Boolean(id)

  const [pageLoading, setPageLoading] = useState(isEdit)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const [formData, setFormData] = useState({
    name: '',
    description: '',
    category: 'general',
    tags: [] as string[],
    content: DEFAULT_CONTENT,
    variables: [] as PromptVariableSchema[],
  })

  const [newTag, setNewTag] = useState('')
  const [newVar, setNewVar] = useState<PromptVariableSchema>(EMPTY_VARIABLE)
  const [testValues, setTestValues] = useState<Record<string, string>>({})
  const [publishDialogOpen, setPublishDialogOpen] = useState(false)
  const [changelog, setChangelog] = useState('')

  const canSave = isEdit ? hasPermission('prompt:update') : hasPermission('prompt:create')
  const canPublish = hasPermission('prompt:publish')

  const loadPrompt = useCallback(async () => {
    try {
      setPageLoading(true)
      setError('')
      const prompt = await promptService.getPrompt(Number(id))
      setFormData({
        name: prompt.name,
        description: prompt.description ?? '',
        category: prompt.category,
        tags: prompt.tags,
        content: prompt.content,
        variables: prompt.variables,
      })
    } catch {
      setError('加载 Prompt 失败，请刷新重试')
    } finally {
      setPageLoading(false)
    }
  }, [id])

  useEffect(() => {
    if (isEdit) void loadPrompt()
  }, [isEdit, loadPrompt])

  const handleSaveDraft = async () => {
    if (!formData.name.trim()) {
      setError('请填写 Prompt 名称')
      return
    }
    try {
      setSaving(true)
      setError('')
      const payload = {
        name: formData.name.trim(),
        description: formData.description.trim(),
        category: formData.category,
        tags: formData.tags,
        content: formData.content,
        variables: formData.variables,
      }
      if (isEdit) {
        await promptService.updatePrompt(Number(id), payload)
        toast('Prompt 已保存')
      } else {
        await promptService.createPrompt(payload)
        toast('Prompt 已创建')
      }
      navigate('/prompts')
    } catch {
      setError('保存失败，请重试')
    } finally {
      setSaving(false)
    }
  }

  const handlePublish = async () => {
    if (!formData.name.trim()) {
      setError('请填写 Prompt 名称')
      setPublishDialogOpen(false)
      return
    }
    try {
      setSaving(true)
      setError('')
      let targetId = Number(id)
      if (!isEdit) {
        const created = await promptService.createPrompt({
          name: formData.name.trim(),
          description: formData.description.trim(),
          category: formData.category,
          tags: formData.tags,
          content: formData.content,
          variables: formData.variables,
        })
        targetId = created.id
      } else {
        await promptService.updatePrompt(targetId, {
          name: formData.name.trim(),
          description: formData.description.trim(),
          category: formData.category,
          tags: formData.tags,
          content: formData.content,
          variables: formData.variables,
        })
      }
      await promptService.publishPrompt(targetId, changelog.trim() || undefined)
      toast('Prompt 已发布')
      navigate('/prompts')
    } catch {
      setError('发布失败，请重试')
    } finally {
      setSaving(false)
      setPublishDialogOpen(false)
    }
  }

  const addTag = () => {
    const tag = newTag.trim()
    if (tag && !formData.tags.includes(tag)) {
      setFormData((current) => ({ ...current, tags: [...current.tags, tag] }))
      setNewTag('')
    }
  }

  const removeTag = (tag: string) =>
    setFormData((current) => ({ ...current, tags: current.tags.filter((item) => item !== tag) }))

  const addVariable = () => {
    if (!newVar.name.trim() || !newVar.description.trim()) {
      setError('变量名与描述为必填项')
      return
    }
    if (formData.variables.some((variable) => variable.name === newVar.name.trim())) {
      setError(`变量名 "${newVar.name.trim()}" 已存在`)
      return
    }
    setFormData((current) => ({
      ...current,
      variables: [...current.variables, { ...newVar, name: newVar.name.trim() }],
    }))
    setNewVar(EMPTY_VARIABLE)
    setError('')
  }

  const removeVariable = (name: string) =>
    setFormData((current) => ({
      ...current,
      variables: current.variables.filter((variable) => variable.name !== name),
    }))

  const toggleRequired = (name: string) =>
    setFormData((current) => ({
      ...current,
      variables: current.variables.map((variable) =>
        variable.name === name ? { ...variable, required: !variable.required } : variable,
      ),
    }))

  const previewContent =
    formData.content.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
      if (testValues[key]) return testValues[key]
      const variable = formData.variables.find((item) => item.name === key)
      return variable?.default_value ?? `[${key}]`
    }) || '（内容为空）'

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    void handleSaveDraft()
  }

  if (pageLoading) {
    return (
      <>
        <PageHeader
          back={{ label: '返回 Prompt 管理', href: '/prompts' }}
          title={isEdit ? '编辑 Prompt' : '新建 Prompt'}
          sub="编写提示词模板、定义变量并保存为可复用的 Prompt。"
        />
        <div className="panel">
          <div className="panel-body muted">加载 Prompt 信息...</div>
        </div>
      </>
    )
  }

  return (
    <>
      <PageHeader
        back={{ label: '返回 Prompt 管理', href: '/prompts' }}
        title={isEdit ? '编辑 Prompt' : '新建 Prompt'}
        sub={
          isEdit
            ? `ID: ${id} · 修改后需重新发布才能生效`
            : '编写提示词模板、定义变量并保存为可复用的 Prompt。'
        }
        actions={
          <>
            {isEdit ? (
              <button className="btn btn-ghost" type="button" onClick={() => navigate(`/prompts/${id}/versions`)}>
                <History className="icon" aria-hidden="true" />
                <span>版本历史</span>
              </button>
            ) : null}
            {canSave ? (
              <button className="btn btn-ghost" type="button" disabled={saving} onClick={() => void handleSaveDraft()}>
                {saving ? (
                  <Loader2 className="icon" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
                ) : (
                  <Save className="icon" aria-hidden="true" />
                )}
                <span>保存草稿</span>
              </button>
            ) : null}
            {canPublish ? (
              <button className="btn btn-primary" type="button" disabled={saving} onClick={() => setPublishDialogOpen(true)}>
                <Upload className="icon" aria-hidden="true" />
                <span>发布</span>
              </button>
            ) : null}
          </>
        }
      />

      {error ? (
        <div className="mb-14">
          <InfoBanner tone="warn">{error}</InfoBanner>
        </div>
      ) : null}

      <div className="form-layout">
        <form className="panel" onSubmit={handleSubmit}>
          <div className="panel-body pt-18">
            <section className="form-section">
              <h3 className="form-section-title">
                <FileText className="icon" aria-hidden="true" />
                基础信息
              </h3>
              <div className="form-grid">
                <div className="field-row">
                  <div className="field">
                    <label className="label" htmlFor="prompt-name">
                      Prompt 名称<span className="req">*</span>
                    </label>
                    <input
                      className="input"
                      id="prompt-name"
                      type="text"
                      value={formData.name}
                      onChange={(event) => setFormData((current) => ({ ...current, name: event.target.value }))}
                      placeholder="如 智能客服助手"
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="prompt-category">
                      分类
                    </label>
                    <select
                      className="select"
                      id="prompt-category"
                      value={formData.category}
                      onChange={(event) =>
                        setFormData((current) => ({ ...current, category: event.target.value }))
                      }
                    >
                      {CATEGORIES.map((category) => (
                        <option key={category.value} value={category.value}>
                          {category.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="field">
                  <span className="label">标签</span>
                  <div className="inline flex-wrap gap-6">
                    {formData.tags.map((tag) => (
                      <button
                        key={tag}
                        className="tag"
                        type="button"
                        onClick={() => removeTag(tag)}
                        title="点击移除标签"
                      >
                        {tag} ×
                      </button>
                    ))}
                    <input
                      className="input"
                      style={{ width: 170, height: 32 }}
                      value={newTag}
                      onChange={(event) => setNewTag(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') {
                          event.preventDefault()
                          addTag()
                        }
                      }}
                      placeholder="输入标签"
                      aria-label="新标签"
                    />
                    <button className="btn btn-ghost btn-sm" type="button" onClick={addTag}>
                      <Plus className="icon" aria-hidden="true" />
                      <span>添加标签</span>
                    </button>
                  </div>
                </div>
                <div className="field">
                  <label className="label" htmlFor="prompt-desc">
                    描述
                  </label>
                  <input
                    className="input"
                    id="prompt-desc"
                    type="text"
                    value={formData.description}
                    onChange={(event) =>
                      setFormData((current) => ({ ...current, description: event.target.value }))
                    }
                    placeholder="简要描述此 Prompt 的用途"
                  />
                </div>
              </div>
            </section>

            <section className="form-section">
              <h3 className="form-section-title">
                <Pencil className="icon" aria-hidden="true" />
                Prompt 正文
              </h3>
              <div className="field">
                <label className="label" htmlFor="prompt-content">
                  正文内容<span className="req">*</span>
                </label>
                <textarea
                  className="textarea"
                  id="prompt-content"
                  rows={7}
                  value={formData.content}
                  onChange={(event) => setFormData((current) => ({ ...current, content: event.target.value }))}
                  placeholder="在此输入 Prompt 内容..."
                />
                <p className="hint">
                  使用双花括号引用变量，例如 <span className="code">{'{{question}}'}</span>
                  ；变量名需与下方定义保持一致。
                </p>
              </div>
            </section>

            <section className="form-section">
              <h3 className="form-section-title">
                <ListTree className="icon" aria-hidden="true" />
                变量定义
              </h3>
              <div className="table-wrap table-box">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>变量名</th>
                      <th>类型</th>
                      <th>描述</th>
                      <th>必填</th>
                      <th className="actions-cell">操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {formData.variables.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="muted">
                          暂无变量，使用下方表单添加。
                        </td>
                      </tr>
                    ) : (
                      formData.variables.map((variable) => (
                        <tr key={variable.name}>
                          <td>
                            <span className="code">{`{{${variable.name}}}`}</span>
                          </td>
                          <td>{variable.type}</td>
                          <td>{variable.description}</td>
                          <td>
                            <input
                              type="checkbox"
                              checked={variable.required}
                              onChange={() => toggleRequired(variable.name)}
                              aria-label={`${variable.name} 必填`}
                            />
                          </td>
                          <td className="actions-cell">
                            <div className="row-actions">
                              <button
                                className="icon-btn danger"
                                type="button"
                                aria-label={`删除 ${variable.name} 变量`}
                                onClick={() => removeVariable(variable.name)}
                              >
                                <Trash2 className="icon" aria-hidden="true" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div
                className="mt-12"
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'minmax(90px, 1.1fr) 120px minmax(140px, 1.7fr) auto auto',
                  gap: 10,
                  alignItems: 'center',
                }}
              >
                <input
                  className="input"
                  placeholder="变量名"
                  value={newVar.name}
                  onChange={(event) => setNewVar((current) => ({ ...current, name: event.target.value }))}
                  aria-label="新变量名"
                />
                <select
                  className="select"
                  value={newVar.type}
                  onChange={(event) => setNewVar((current) => ({ ...current, type: event.target.value }))}
                  aria-label="变量类型"
                >
                  {VARIABLE_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
                <input
                  className="input"
                  placeholder="变量描述（必填）"
                  value={newVar.description}
                  onChange={(event) =>
                    setNewVar((current) => ({ ...current, description: event.target.value }))
                  }
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault()
                      addVariable()
                    }
                  }}
                  aria-label="变量描述"
                />
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={newVar.required}
                    onChange={(event) =>
                      setNewVar((current) => ({ ...current, required: event.target.checked }))
                    }
                  />
                  必填
                </label>
                <button className="btn btn-ghost btn-sm" type="button" onClick={addVariable}>
                  <Plus className="icon" aria-hidden="true" />
                  <span>添加变量</span>
                </button>
              </div>
            </section>

            <div className="form-actions">
              <button className="btn btn-ghost" type="button" onClick={() => navigate('/prompts')}>
                取消
              </button>
              <button className="btn btn-primary" type="submit" disabled={saving || !canSave}>
                <Save className="icon" aria-hidden="true" />
                <span>{saving ? '保存中...' : '保存 Prompt'}</span>
              </button>
            </div>
          </div>
        </form>

        <aside className="sticky-side">
          <Panel title="变量与预览" sub={`已定义 ${formData.variables.length} 个变量`}>
            <div className="inline flex-wrap gap-6 mb-10">
              {formData.variables.length === 0 ? (
                <span className="hint">尚未定义变量</span>
              ) : (
                formData.variables.map((variable) => (
                  <span key={variable.name} className="chip chip--mono">
                    {`{{${variable.name}}}`}
                  </span>
                ))
              )}
            </div>
            <div className="prompt-quote">{previewContent}</div>
            <p className="hint mt-10">预览中的变量值仅用于示意，实际调用时由运行时传入。</p>

            {formData.variables.length > 0 ? (
              <>
                <div className="divider" />
                <div className="stack-sm">
                  {formData.variables.map((variable) => (
                    <div className="field" key={variable.name}>
                      <label className="label" htmlFor={`test-value-${variable.name}`}>
                        <span className="code">{`{{${variable.name}}}`}</span>
                        <span className="hint"> — {variable.description}</span>
                        {variable.required ? <span className="req">*</span> : null}
                      </label>
                      {variable.type === 'text' ? (
                        <textarea
                          className="textarea"
                          id={`test-value-${variable.name}`}
                          rows={2}
                          value={testValues[variable.name] ?? ''}
                          onChange={(event) =>
                            setTestValues((current) => ({ ...current, [variable.name]: event.target.value }))
                          }
                          placeholder={variable.default_value ?? `输入 ${variable.name}`}
                        />
                      ) : (
                        <input
                          className="input"
                          id={`test-value-${variable.name}`}
                          value={testValues[variable.name] ?? ''}
                          onChange={(event) =>
                            setTestValues((current) => ({ ...current, [variable.name]: event.target.value }))
                          }
                          placeholder={variable.default_value ?? `输入 ${variable.name}`}
                        />
                      )}
                    </div>
                  ))}
                </div>
              </>
            ) : null}
          </Panel>

          <Panel title="发布说明">
            <InfoBanner>
              新建的 Prompt 初始版本为 <span className="code">v0.1</span>，状态为草稿；首次发布时按平台规则生成版本快照并更新当前版本号。
            </InfoBanner>
          </Panel>
        </aside>
      </div>

      <Modal
        open={publishDialogOpen}
        onClose={() => setPublishDialogOpen(false)}
        title="发布 Prompt 新版本"
        sub="发布后会生成新的版本快照并更新 Prompt 的当前版本号。"
        footer={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => setPublishDialogOpen(false)}>
              取消
            </button>
            <button className="btn btn-primary" type="button" disabled={saving} onClick={() => void handlePublish()}>
              <Upload className="icon" aria-hidden="true" />
              <span>{saving ? '发布中...' : '确认发布'}</span>
            </button>
          </>
        }
      >
        <div className="field">
          <label className="label" htmlFor="prompt-changelog">
            变更说明（可选）
          </label>
          <textarea
            className="textarea"
            id="prompt-changelog"
            rows={4}
            value={changelog}
            onChange={(event) => setChangelog(event.target.value)}
            placeholder="描述本次修改内容，如：优化回复语气"
          />
        </div>
        <InfoBanner>
          发布后将生成一份新的版本快照并设为当前版本，历史版本继续保留，可用于回滚；使用该 Prompt 的 Agent 配置不受影响。
        </InfoBanner>
      </Modal>
    </>
  )
}
