import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Check, Loader2, Wrench } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { toolService } from '@/services/tool'

const DEFAULT_CONFIG = `{
  "method": "GET",
  "url": "",
  "headers": {},
  "timeout": 10000
}`

const DEFAULT_FUNCTION = `{
  "name": "",
  "description": "",
  "parameters": {
    "type": "object",
    "properties": {},
    "required": []
  }
}`

interface ParsedJson {
  data: Record<string, unknown> | null
  error: string | null
}

function parseJson(text: string): ParsedJson {
  if (!text.trim()) return { data: null, error: null }
  try {
    const parsed = JSON.parse(text)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { data: null, error: 'JSON 顶层必须为对象' }
    }
    return { data: parsed as Record<string, unknown>, error: null }
  } catch (error) {
    return { data: null, error: error instanceof Error ? error.message : 'JSON 解析失败' }
  }
}

export default function ToolCreate() {
  const navigate = useNavigate()
  const { id } = useParams<{ id: string }>()
  const isEdit = Boolean(id)
  const toast = useToast()
  const { hasPermission } = useAuth()
  const canCreate = hasPermission('tool:create')
  const canUpdate = hasPermission('tool:update')
  const canSave = isEdit ? canUpdate : canCreate

  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [type, setType] = useState('http_api')
  const [configText, setConfigText] = useState(DEFAULT_CONFIG)
  const [functionText, setFunctionText] = useState(DEFAULT_FUNCTION)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    if (!id) return
    let active = true
    toolService
      .getTool(Number(id))
      .then((tool) => {
        if (!active) return
        setName(tool.name)
        setDescription(tool.description ?? "")
        setType(tool.type)
        setConfigText(JSON.stringify(tool.config ?? {}, null, 2))
        setFunctionText(JSON.stringify(tool.function_definition ?? {}, null, 2))
      })
      .catch(() => toast("加载工具失败，请稍后重试", "warn"))
    return () => {
      active = false
    }
  }, [id, toast])

  const configParsed = useMemo(() => parseJson(configText), [configText])
  const functionParsed = useMemo(() => parseJson(functionText), [functionText])

  const definition = functionParsed.data ?? {}
  const parameters = (definition.parameters ?? {}) as {
    properties?: Record<string, { type?: string; description?: string }>
    required?: string[]
  }
  const propertyEntries = Object.entries(parameters.properties ?? {})
  const requiredList = parameters.required ?? []
  const requiredEntries = propertyEntries.filter(([key]) => requiredList.includes(key))
  const optionalEntries = propertyEntries.filter(([key]) => !requiredList.includes(key))

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim()) {
      toast('工具名称不能为空', 'warn')
      return
    }
    if (configParsed.error) {
      toast('工具配置 JSON 格式不正确', 'warn')
      return
    }
    if (functionParsed.error) {
      toast('Function Calling 定义 JSON 格式不正确', 'warn')
      return
    }
    try {
      setLoading(true)
      const functionDefinition: Record<string, unknown> = { ...(functionParsed.data ?? {}) }
      if (!functionDefinition.name) {
        functionDefinition.name = name.trim().toLowerCase().replace(/\s+/g, '_')
      }
      if (!functionDefinition.description) {
        functionDefinition.description = description.trim()
      }
      const payload = {
        name: name.trim(),
        description: description.trim() || undefined,
        type,
        config: configParsed.data ?? {},
        function_definition: functionDefinition,
      }
      if (isEdit) {
        await toolService.updateTool(Number(id), payload)
        toast('工具已更新')
        navigate(`/tools/${id}`)
      } else {
        const created = await toolService.createTool(payload)
        toast('工具已创建')
        navigate(`/tools/${created.id}`)
      }
    } catch (error) {
      console.error(isEdit ? '更新工具失败:' : '创建工具失败:', error)
      toast(isEdit ? '更新工具失败' : '创建工具失败', 'warn')
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <Link className="back-link" to="/tools">
        <span aria-hidden="true">←</span>
        <span>返回工具管理</span>
      </Link>
      <PageHeader
        title={isEdit ? '编辑工具' : '注册工具'}
        sub={isEdit ? '修改工具配置与 Function Calling 描述。' : '注册一个新的工具并定义其配置与 Function Calling 描述。'}
        actions={
          <Link className="btn btn-ghost" to="/tools">
            取消
          </Link>
        }
      />

      <div className="form-layout">
        <form className="panel" onSubmit={handleSubmit}>
          <div className="panel-body pt-18">
            <section className="form-section">
              <h3 className="form-section-title">
                <Wrench className="icon" aria-hidden="true" />
                基本信息
              </h3>
              <div className="form-grid">
                <div className="field-row">
                  <div className="field">
                    <label className="label" htmlFor="tool-name">
                      工具名称<span className="req">*</span>
                    </label>
                    <input
                      className="input"
                      id="tool-name"
                      type="text"
                      value={name}
                      placeholder="如 天气查询"
                      onChange={(event) => setName(event.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label className="label" htmlFor="tool-type">
                      工具类型<span className="req">*</span>
                    </label>
                    <select
                      className="select"
                      id="tool-type"
                      value={type}
                      onChange={(event) => setType(event.target.value)}
                    >
                      <option value="http_api">HTTP API</option>
                      <option value="builtin">内置工具 builtin</option>
                      <option value="custom_function">自定义函数 custom_function</option>
                    </select>
                    <p className="hint">类型用于区分工具实现方式，注册后请按对应类型填写配置。</p>
                  </div>
                </div>
                <div className="field">
                  <label className="label" htmlFor="tool-desc">
                    描述
                  </label>
                  <input
                    className="input"
                    id="tool-desc"
                    type="text"
                    value={description}
                    placeholder="描述工具的功能和用途"
                    onChange={(event) => setDescription(event.target.value)}
                  />
                </div>
              </div>
            </section>

            <section className="form-section">
              <h3 className="form-section-title">
                <Wrench className="icon" aria-hidden="true" />
                工具配置（JSON）
              </h3>
              <div className="field">
                <label className="label" htmlFor="tool-config">
                  配置内容
                </label>
                <textarea
                  className="textarea mono"
                  id="tool-config"
                  rows={7}
                  value={configText}
                  onChange={(event) => setConfigText(event.target.value)}
                />
                {configParsed.error ? (
                  <p className="hint" style={{ color: 'var(--amber)' }}>
                    JSON 格式错误：{configParsed.error}
                  </p>
                ) : (
                  <p className="hint">按工具类型填写配置；保存前请确认 JSON 合法。</p>
                )}
              </div>
            </section>

            <section className="form-section">
              <h3 className="form-section-title">
                <Wrench className="icon" aria-hidden="true" />
                Function Calling 定义（JSON）
              </h3>
              <div className="field">
                <label className="label" htmlFor="tool-fn">
                  函数定义
                </label>
                <textarea
                  className="textarea mono"
                  id="tool-fn"
                  rows={10}
                  value={functionText}
                  onChange={(event) => setFunctionText(event.target.value)}
                />
                {functionParsed.error ? (
                  <p className="hint" style={{ color: 'var(--amber)' }}>
                    JSON 格式错误：{functionParsed.error}
                  </p>
                ) : (
                  <p className="hint">遵循 OpenAI Function Calling 格式。</p>
                )}
              </div>
            </section>

            {!canSave ? (
              <InfoBanner tone="warn">
                当前账号没有 {isEdit ? 'tool:update' : 'tool:create'} 权限，无法{isEdit ? '编辑' : '注册'}工具。
              </InfoBanner>
            ) : null}

            <div className="form-actions">
              <Link className="btn btn-ghost" to="/tools">
                取消
              </Link>
              <button className="btn btn-primary" type="submit" disabled={loading || !canSave}>
                {loading ? (
                  <Loader2 className="icon" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
                ) : (
                  <Check className="icon" aria-hidden="true" />
                )}
                <span>{loading ? '保存中…' : isEdit ? '保存修改' : '保存工具'}</span>
              </button>
            </div>
          </div>
        </form>

        <aside className="sticky-side">
          <Panel title="函数调用预览" sub="Agent 调用时看到的工具描述">
            <dl className="kv-list">
              <div className="kv-row">
                <dt>函数名</dt>
                <dd>
                  <span className="code">{String(definition.name ?? '') || '未填写'}</span>
                </dd>
              </div>
              <div className="kv-row">
                <dt>用途</dt>
                <dd>{String(definition.description ?? '') || '未填写'}</dd>
              </div>
              <div className="kv-row">
                <dt>必填参数</dt>
                <dd>
                  {requiredEntries.length === 0
                    ? '无'
                    : requiredEntries.map(([key, value]) => (
                        <span className="inline" key={key}>
                          <span className="code">{key}</span>
                          <span className="muted">({value.type || 'string'})</span>
                        </span>
                      ))}
                </dd>
              </div>
              <div className="kv-row">
                <dt>可选参数</dt>
                <dd>
                  {optionalEntries.length === 0
                    ? '无'
                    : optionalEntries.map(([key, value]) => (
                        <span className="inline" key={key}>
                          <span className="code">{key}</span>
                          <span className="muted">({value.type || 'string'})</span>
                        </span>
                      ))}
                </dd>
              </div>
            </dl>
            <div className="prompt-quote azure mt-12">
              Agent 会根据 Function Calling 定义决定何时调用该工具，并将参数以 JSON 形式传入。
            </div>
          </Panel>

          <Panel title="权限提示">
            <InfoBanner>
              注册工具需要 <span className="code">tool:create</span> 权限；测试工具需要{' '}
              <span className="code">tool:test</span> 权限；启用/禁用与编辑都需要{' '}
              <span className="code">tool:update</span>。
            </InfoBanner>
          </Panel>
        </aside>
      </div>
    </>
  )
}
