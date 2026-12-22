import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Copy, Loader2, Pencil, Play, Power, Trash2 } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { EmptyState } from '@/components/dawn/EmptyState'
import { Modal } from '@/components/dawn/Modal'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { toolService } from '@/services/tool'
import type { ToolRead } from '@/services/tool'
import { ToolStatusBadge, percent, toolTypeLabel } from './shared'

interface ToolTestResult {
  success: boolean
  output: unknown
  error: string | null
  latency_ms: number
}

export default function ToolDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const toast = useToast()
  const { hasPermission } = useAuth()
  const toolId = Number(id)

  const [tool, setTool] = useState<ToolRead | null>(null)
  const [loading, setLoading] = useState(true)
  const [toggling, setToggling] = useState(false)
  const [testInput, setTestInput] = useState('{}')
  const [testResult, setTestResult] = useState<ToolTestResult | null>(null)
  const [testing, setTesting] = useState(false)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const canUpdate = hasPermission('tool:update')
  const canDelete = hasPermission('tool:delete')
  const canTest = hasPermission('tool:test')

  useEffect(() => {
    if (!Number.isFinite(toolId)) return
    void loadTool()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolId])

  async function loadTool() {
    try {
      setLoading(true)
      const data = await toolService.getTool(toolId)
      setTool(data)
    } catch (error) {
      console.error('加载工具失败:', error)
      toast('加载工具失败', 'warn')
    } finally {
      setLoading(false)
    }
  }

  async function handleToggle() {
    if (!tool) return
    try {
      setToggling(true)
      if (tool.status === 'enabled') {
        await toolService.disableTool(tool.id)
        toast(`已禁用工具 ${tool.name}`)
      } else {
        await toolService.enableTool(tool.id)
        toast(`已启用工具 ${tool.name}`)
      }
      await loadTool()
    } catch (error) {
      console.error('切换工具状态失败:', error)
      toast('切换工具状态失败', 'warn')
    } finally {
      setToggling(false)
    }
  }

  async function handleTest() {
    let input: Record<string, unknown>
    try {
      const parsed = JSON.parse(testInput || '{}')
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        toast('输入参数必须为 JSON 对象', 'warn')
        return
      }
      input = parsed as Record<string, unknown>
    } catch (error) {
      console.error('输入参数解析失败:', error)
      toast('输入参数不是合法的 JSON', 'warn')
      return
    }
    try {
      setTesting(true)
      const result = await toolService.testTool(toolId, input)
      setTestResult(result)
      toast(result.success ? '工具测试成功' : '工具测试失败', result.success ? 'success' : 'warn')
    } catch (error) {
      console.error('工具测试失败:', error)
      toast('工具测试失败', 'warn')
    } finally {
      setTesting(false)
    }
  }

  async function handleDelete() {
    try {
      setDeleting(true)
      await toolService.deleteTool(toolId)
      toast('工具已删除')
      navigate('/tools')
    } catch (error) {
      console.error('删除工具失败:', error)
      toast('删除工具失败', 'warn')
    } finally {
      setDeleting(false)
    }
  }

  async function handleCopy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      toast('已复制到剪贴板')
    } catch (error) {
      console.error('复制失败:', error)
      toast('复制失败，请手动选择复制', 'warn')
    }
  }

  if (loading && !tool) {
    return (
      <div className="empty-state">
        <Loader2 className="icon icon-lg" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
        <strong>正在加载工具…</strong>
      </div>
    )
  }

  if (!tool) {
    return (
      <EmptyState
        title="工具不存在"
        description="该工具可能已被删除，或当前账号无权访问。"
        action={
          <Link className="btn btn-ghost btn-sm" to="/tools">
            返回工具管理
          </Link>
        }
      />
    )
  }

  const configText = tool.config ? JSON.stringify(tool.config, null, 2) : ''
  const functionText = tool.function_definition ? JSON.stringify(tool.function_definition, null, 2) : ''

  return (
    <>
      <Link className="back-link" to="/tools">
        <span aria-hidden="true">←</span>
        <span>返回工具管理</span>
      </Link>
      <PageHeader
        title={tool.name}
        sub={
          <span className="inline">
            <ToolStatusBadge status={tool.status} />{' '}
            <span className="muted">{tool.description || '未填写描述'}</span>
          </span>
        }
        actions={
          <>
            {canUpdate ? (
              <Link className="btn btn-ghost" to={`/tools/${tool.id}/edit`}>
                <Pencil className="icon" aria-hidden="true" />
                <span>编辑工具</span>
              </Link>
            ) : null}
            {canUpdate ? (
              <button className="btn btn-quiet" type="button" disabled={toggling} onClick={() => void handleToggle()}>
                {toggling ? (
                  <Loader2 className="icon" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
                ) : (
                  <Power className="icon" aria-hidden="true" />
                )}
                <span>{tool.status === 'enabled' ? '禁用' : '启用'}</span>
              </button>
            ) : null}
            {canDelete ? (
              <button className="btn btn-ghost" type="button" onClick={() => setDeleteOpen(true)}>
                <Trash2 className="icon" aria-hidden="true" />
                <span>删除</span>
              </button>
            ) : null}
          </>
        }
      />

      <div className="split-layout">
        <div className="stack">
          <Panel title="基本信息">
            <dl className="kv-list">
              <div className="kv-row">
                <dt>工具名称</dt>
                <dd>{tool.name}</dd>
              </div>
              <div className="kv-row">
                <dt>工具类型</dt>
                <dd>{toolTypeLabel(tool.type)}</dd>
              </div>
              <div className="kv-row">
                <dt>状态</dt>
                <dd>
                  <ToolStatusBadge status={tool.status} />
                </dd>
              </div>
              <div className="kv-row">
                <dt>创建者</dt>
                <dd>{tool.created_by || '-'}</dd>
              </div>
              <div className="kv-row">
                <dt>描述</dt>
                <dd>{tool.description || '-'}</dd>
              </div>
            </dl>
          </Panel>

          <Panel
            title="工具配置"
            sub="HTTP API / 自定义函数请求配置"
            tools={
              configText ? (
                <button
                  className="icon-btn"
                  type="button"
                  title="复制配置"
                  onClick={() => void handleCopy(configText)}
                >
                  <Copy className="icon" aria-hidden="true" />
                </button>
              ) : null
            }
          >
            {configText ? (
              <div className="code-block">{configText}</div>
            ) : (
              <p className="muted">该工具未配置 config。</p>
            )}
          </Panel>

          <Panel
            title="Function Calling 定义"
            sub="OpenAI Function Calling 格式"
            tools={
              functionText ? (
                <button
                  className="icon-btn"
                  type="button"
                  title="复制函数定义"
                  onClick={() => void handleCopy(functionText)}
                >
                  <Copy className="icon" aria-hidden="true" />
                </button>
              ) : null
            }
          >
            {functionText ? (
              <div className="code-block">{functionText}</div>
            ) : (
              <p className="muted">该工具未配置 function_definition。</p>
            )}
          </Panel>
        </div>

        <aside className="sticky-side">
          <Panel title="运行统计" sub="近 7 天">
            <div className="mini-metrics grid-3-tight">
              <div className="mini-metric">
                <span>调用次数</span>
                <strong>{tool.call_count_7d.toLocaleString()}</strong>
              </div>
              <div className="mini-metric">
                <span>成功率</span>
                <strong>{percent(tool.success_rate)}</strong>
              </div>
              <div className="mini-metric">
                <span>平均延迟</span>
                <strong>{tool.avg_latency.toFixed(0)}ms</strong>
              </div>
            </div>
          </Panel>

          <Panel title="测试工具" sub="传入参数查看真实执行结果">
            <div className="field">
              <label className="label" htmlFor="tool-test-input">
                输入参数（JSON）
              </label>
              <textarea
                className="textarea mono"
                id="tool-test-input"
                rows={4}
                value={testInput}
                onChange={(event) => setTestInput(event.target.value)}
              />
            </div>
            <div className="mt-10">
              <button
                className="btn btn-primary btn-sm"
                type="button"
                disabled={testing || !canTest}
                onClick={() => void handleTest()}
              >
                {testing ? (
                  <Loader2 className="icon" style={{ animation: 'spin 0.9s linear infinite' }} aria-hidden="true" />
                ) : (
                  <Play className="icon" aria-hidden="true" />
                )}
                <span>{testing ? '执行中…' : '运行测试'}</span>
              </button>
            </div>
            {!canTest ? (
              <div className="mt-12">
                <InfoBanner tone="warn">当前账号没有 tool:test 权限，无法执行工具测试。</InfoBanner>
              </div>
            ) : null}
            {testResult ? (
              <div className="result-card mt-12">
                <div className="result-head">
                  <span className={testResult.success ? 'badge badge--teal' : 'badge badge--amber'}>
                    {testResult.success ? '执行成功' : '执行失败'}
                  </span>
                  <span className="hint">耗时 {testResult.latency_ms} ms</span>
                </div>
                {testResult.error ? (
                  <p className="segment-content">{testResult.error}</p>
                ) : (
                  <div className="code-block">{JSON.stringify(testResult.output, null, 2)}</div>
                )}
              </div>
            ) : null}
          </Panel>

          {canDelete ? (
            <Panel title="引用关系">
              <InfoBanner tone="warn">删除工具会影响已绑定该工具的 Agent 配置，请先确认引用关系。</InfoBanner>
            </Panel>
          ) : null}
        </aside>
      </div>

      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="删除工具？"
        sub="删除后不可恢复，请谨慎操作"
        footer={
          <>
            <button className="btn btn-ghost" type="button" onClick={() => setDeleteOpen(false)}>
              取消
            </button>
            <button className="btn btn-warn" type="button" disabled={deleting} onClick={() => void handleDelete()}>
              {deleting ? '删除中…' : '确认删除'}
            </button>
          </>
        }
      >
        <InfoBanner tone="warn">
          删除工具后，Agent 配置中对该工具的逻辑引用将失效。当前目标：<strong>{tool.name}</strong>。
        </InfoBanner>
      </Modal>
    </>
  )
}
