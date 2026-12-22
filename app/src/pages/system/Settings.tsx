import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Check, RotateCcw, Save, ShieldCheck } from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { mockSystemService } from '@/services/mock/system'

interface SettingsData {
  basic: {
    siteName: string
    siteUrl: string
    logo?: string
    favicon?: string
    timezone: string
    language: string
  }
  security: {
    passwordMinLength: number
    passwordRequireUppercase: boolean
    passwordRequireNumber: boolean
    passwordRequireSpecial: boolean
    sessionTimeout: number
    maxLoginAttempts: number
    lockoutDuration: number
    enableTwoFactor: boolean
  }
  notification: {
    enableEmail: boolean
    emailProvider: string
    smtpHost: string
    smtpPort: number
    smtpUser: string
    smtpFrom: string
    enableWebhook: boolean
    webhookUrl: string
  }
  storage: {
    provider: string
    region: string
    bucket: string
    maxFileSize: number
    allowedFileTypes: string[]
  }
  model: {
    defaultProvider: string
    defaultModel: string
    maxTokens: number
    temperature: number
    timeout: number
  }
  rateLimit: {
    enableRateLimit: boolean
    defaultLimit: number
    windowSize: number
    enableIpWhitelist: boolean
    ipWhitelist: string[]
  }
}

interface SettingsService {
  getSettings(): Promise<SettingsData>
  updateSettings(data: Partial<SettingsData>): Promise<SettingsData>
}

const systemApi = mockSystemService as unknown as SettingsService

const LANGUAGE_LABELS: Record<string, string> = {
  'zh-CN': '简体中文',
  'en-US': 'English',
}

const TIMEZONE_LABELS: Record<string, string> = {
  'Asia/Shanghai': 'Asia/Shanghai (UTC+8)',
  UTC: 'UTC (UTC+0)',
}

export default function SystemSettings() {
  const toast = useToast()
  const { user } = useAuth()
  const [settings, setSettings] = useState<SettingsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const currentUserName = user?.username ?? '未登录'
  const currentRole = user?.roles?.[0]?.name ?? (user?.is_superuser ? '超级管理员' : '成员')

  const loadSettings = useCallback(async () => {
    setLoading(true)
    try {
      const data = await systemApi.getSettings()
      setSettings(data)
    } catch {
      toast('加载系统配置失败，请稍后重试', 'warn')
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => {
    void loadSettings()
  }, [loadSettings])

  const handleSave = async (event: FormEvent) => {
    event.preventDefault()
    if (!settings) return
    setSaving(true)
    try {
      await systemApi.updateSettings(settings)
      toast('系统配置已保存（演示数据，后端接口待接入）')
    } catch {
      toast('保存系统配置失败，请稍后重试', 'warn')
    } finally {
      setSaving(false)
    }
  }

  const handleReset = async () => {
    await loadSettings()
    toast('已恢复为当前保存值（原型演示）')
  }

  if (loading && !settings) {
    return (
      <>
        <PageHeader title="系统配置" sub="管理平台基础信息、认证安全与通知配置。" />
        <section className="panel">
          <div className="panel-body">
            <div className="empty-state">正在加载系统配置…</div>
          </div>
        </section>
      </>
    )
  }

  if (!settings) {
    return (
      <>
        <PageHeader title="系统配置" sub="管理平台基础信息、认证安全与通知配置。" />
        <section className="panel">
          <div className="panel-body">
            <div className="empty-state">系统配置加载失败，请刷新页面重试。</div>
          </div>
        </section>
      </>
    )
  }

  const passwordPolicy = [
    `长度 ≥ ${settings.security.passwordMinLength} 位`,
    settings.security.passwordRequireUppercase ? '含大写字母' : '',
    settings.security.passwordRequireNumber ? '含数字' : '',
    settings.security.passwordRequireSpecial ? '含特殊字符' : '',
  ]
    .filter(Boolean)
    .join('，')

  return (
    <>
      <PageHeader
        title="系统配置"
        sub="管理平台基础信息、认证安全与通知配置。密钥与敏感配置不在页面中明文展示。"
        actions={
          <button className="btn btn-ghost" type="button" onClick={() => void handleReset()}>
            <RotateCcw className="icon" aria-hidden="true" />
            <span>重置修改</span>
          </button>
        }
      />

      <div className="mb-14">
        <InfoBanner>
          当前为演示数据，后端接口待接入。以下配置项仅用于界面演示，实际配置以服务端 .env 与
          Settings 为准。当前操作人：{currentUserName}（{currentRole}）。
        </InfoBanner>
      </div>

      <div className="settings-layout">
        <form onSubmit={(event) => void handleSave(event)}>
          <div className="stack">
            <section className="panel">
              <div className="panel-head">
                <div>
                  <h3 className="panel-title">基础设置</h3>
                  <p className="panel-sub">平台展示名称与区域设置</p>
                </div>
              </div>
              <div className="panel-body">
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>平台名称</strong>
                    <span>展示在登录页、侧边栏与浏览器标题</span>
                  </div>
                  <div className="setting-control">
                    <input
                      className="input"
                      type="text"
                      aria-label="平台名称"
                      value={settings.basic.siteName}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          basic: { ...settings.basic, siteName: event.target.value },
                        })
                      }
                    />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>平台地址</strong>
                    <span>用于生成回调地址与外部跳转链接</span>
                  </div>
                  <div className="setting-control">
                    <input
                      className="input"
                      type="text"
                      aria-label="平台地址"
                      value={settings.basic.siteUrl}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          basic: { ...settings.basic, siteUrl: event.target.value },
                        })
                      }
                    />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>默认语言</strong>
                    <span>控制台界面默认语言</span>
                  </div>
                  <div className="setting-control">
                    <select
                      className="select"
                      aria-label="默认语言"
                      value={settings.basic.language}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          basic: { ...settings.basic, language: event.target.value },
                        })
                      }
                    >
                      {Object.entries(LANGUAGE_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>时区</strong>
                    <span>用于日志时间与统计日切</span>
                  </div>
                  <div className="setting-control">
                    <select
                      className="select"
                      aria-label="时区"
                      value={settings.basic.timezone}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          basic: { ...settings.basic, timezone: event.target.value },
                        })
                      }
                    >
                      {Object.entries(TIMEZONE_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </section>

            <section className="panel">
              <div className="panel-head">
                <div>
                  <h3 className="panel-title">认证与安全</h3>
                  <p className="panel-sub">登录认证相关策略，密钥不在页面展示</p>
                </div>
              </div>
              <div className="panel-body">
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>会话超时时间</strong>
                    <span>长时间无操作后自动退出登录</span>
                  </div>
                  <div className="setting-control">
                    <input
                      className="input"
                      type="number"
                      min={5}
                      aria-label="会话超时时间（分钟）"
                      value={Math.round(settings.security.sessionTimeout / 60)}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          security: {
                            ...settings.security,
                            sessionTimeout: (Number(event.target.value) || 0) * 60,
                          },
                        })
                      }
                    />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>最大登录尝试次数</strong>
                    <span>超过后账户将被临时锁定</span>
                  </div>
                  <div className="setting-control">
                    <input
                      className="input"
                      type="number"
                      min={1}
                      aria-label="最大登录尝试次数"
                      value={settings.security.maxLoginAttempts}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          security: {
                            ...settings.security,
                            maxLoginAttempts: Number(event.target.value) || 0,
                          },
                        })
                      }
                    />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>锁定时长（分钟）</strong>
                    <span>达到最大尝试次数后的锁定时间</span>
                  </div>
                  <div className="setting-control">
                    <input
                      className="input"
                      type="number"
                      min={1}
                      aria-label="锁定时长（分钟）"
                      value={Math.round(settings.security.lockoutDuration / 60)}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          security: {
                            ...settings.security,
                            lockoutDuration: (Number(event.target.value) || 0) * 60,
                          },
                        })
                      }
                    />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>双因素认证</strong>
                    <span>开启后用户可绑定手机验证码增强登录安全</span>
                  </div>
                  <div className="setting-control">
                    <button
                      className="switch"
                      type="button"
                      role="switch"
                      aria-checked={settings.security.enableTwoFactor}
                      aria-label="双因素认证"
                      onClick={() =>
                        setSettings({
                          ...settings,
                          security: {
                            ...settings.security,
                            enableTwoFactor: !settings.security.enableTwoFactor,
                          },
                        })
                      }
                    />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>密码策略</strong>
                    <span>{passwordPolicy}；密码使用 bcrypt 哈希存储</span>
                  </div>
                  <div className="setting-control">
                    <span className="chip chip--teal">
                      <ShieldCheck className="icon" aria-hidden="true" />
                      已启用
                    </span>
                  </div>
                </div>
              </div>
            </section>

            <section className="panel">
              <div className="panel-head">
                <div>
                  <h3 className="panel-title">模型默认值</h3>
                  <p className="panel-sub">新建 Agent 时使用的默认模型参数</p>
                </div>
              </div>
              <div className="panel-body">
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>默认供应商</strong>
                    <span>模型调用时优先使用的供应商</span>
                  </div>
                  <div className="setting-control">
                    <select
                      className="select"
                      aria-label="默认供应商"
                      value={settings.model.defaultProvider}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          model: { ...settings.model, defaultProvider: event.target.value },
                        })
                      }
                    >
                      <option value="openai">OpenAI</option>
                      <option value="azure">Azure OpenAI</option>
                      <option value="anthropic">Anthropic</option>
                      <option value="local">本地模型</option>
                    </select>
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>默认模型</strong>
                    <span>Agent 未显式绑定模型时使用</span>
                  </div>
                  <div className="setting-control">
                    <input
                      className="input"
                      type="text"
                      aria-label="默认模型"
                      value={settings.model.defaultModel}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          model: { ...settings.model, defaultModel: event.target.value },
                        })
                      }
                    />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>最大 Token</strong>
                    <span>单次请求允许的最大输出 Token 数</span>
                  </div>
                  <div className="setting-control">
                    <input
                      className="input"
                      type="number"
                      min={1}
                      aria-label="最大 Token"
                      value={settings.model.maxTokens}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          model: { ...settings.model, maxTokens: Number(event.target.value) || 0 },
                        })
                      }
                    />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>默认 Temperature</strong>
                    <span>取值 0–2，越大输出越发散</span>
                  </div>
                  <div className="setting-control">
                    <input
                      className="input"
                      type="number"
                      min={0}
                      max={2}
                      step={0.1}
                      aria-label="默认 Temperature"
                      value={settings.model.temperature}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          model: {
                            ...settings.model,
                            temperature: Number(event.target.value) || 0,
                          },
                        })
                      }
                    />
                  </div>
                </div>
              </div>
            </section>

            <section className="panel">
              <div className="panel-head">
                <div>
                  <h3 className="panel-title">通知与存储</h3>
                  <p className="panel-sub">告警通知与对象存储配置</p>
                </div>
              </div>
              <div className="panel-body">
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>告警邮件通知</strong>
                    <span>出现告警时向运维邮箱发送邮件</span>
                  </div>
                  <div className="setting-control">
                    <button
                      className="switch"
                      type="button"
                      role="switch"
                      aria-checked={settings.notification.enableEmail}
                      aria-label="告警邮件通知"
                      onClick={() =>
                        setSettings({
                          ...settings,
                          notification: {
                            ...settings.notification,
                            enableEmail: !settings.notification.enableEmail,
                          },
                        })
                      }
                    />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>SMTP 服务器</strong>
                    <span>邮件通知使用的 SMTP 主机与端口</span>
                  </div>
                  <div className="setting-control">
                    <input
                      className="input"
                      type="text"
                      aria-label="SMTP 服务器"
                      value={settings.notification.smtpHost}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          notification: {
                            ...settings.notification,
                            smtpHost: event.target.value,
                          },
                        })
                      }
                    />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>SMTP 端口</strong>
                    <span>常用 465（SSL）或 587（STARTTLS）</span>
                  </div>
                  <div className="setting-control">
                    <input
                      className="input"
                      type="number"
                      min={1}
                      aria-label="SMTP 端口"
                      value={settings.notification.smtpPort}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          notification: {
                            ...settings.notification,
                            smtpPort: Number(event.target.value) || 0,
                          },
                        })
                      }
                    />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>发件人邮箱</strong>
                    <span>告警邮件显示的发件地址</span>
                  </div>
                  <div className="setting-control">
                    <input
                      className="input"
                      type="text"
                      aria-label="发件人邮箱"
                      value={settings.notification.smtpFrom}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          notification: {
                            ...settings.notification,
                            smtpFrom: event.target.value,
                          },
                        })
                      }
                    />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>Webhook 地址</strong>
                    <span>告警事件推送到外部系统的回调地址</span>
                  </div>
                  <div className="setting-control">
                    <input
                      className="input"
                      type="text"
                      aria-label="Webhook 地址"
                      value={settings.notification.webhookUrl}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          notification: {
                            ...settings.notification,
                            webhookUrl: event.target.value,
                          },
                        })
                      }
                    />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>存储服务商</strong>
                    <span>知识库文档对象存储，本地开发可不启用</span>
                  </div>
                  <div className="setting-control">
                    <select
                      className="select"
                      aria-label="存储服务商"
                      value={settings.storage.provider}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          storage: { ...settings.storage, provider: event.target.value },
                        })
                      }
                    >
                      <option value="aliyun-oss">阿里云 OSS</option>
                      <option value="minio">MinIO</option>
                      <option value="s3">Amazon S3</option>
                      <option value="local">本地存储</option>
                    </select>
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>Bucket</strong>
                    <span>文档存储使用的对象存储桶</span>
                  </div>
                  <div className="setting-control">
                    <input
                      className="input"
                      type="text"
                      aria-label="Bucket"
                      value={settings.storage.bucket}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          storage: { ...settings.storage, bucket: event.target.value },
                        })
                      }
                    />
                  </div>
                </div>
                <div className="setting-row">
                  <div className="setting-copy">
                    <strong>最大文件大小（MB）</strong>
                    <span>单个知识库文档允许上传的最大体积</span>
                  </div>
                  <div className="setting-control">
                    <input
                      className="input"
                      type="number"
                      min={1}
                      aria-label="最大文件大小（MB）"
                      value={Math.round(settings.storage.maxFileSize / 1024 / 1024)}
                      onChange={(event) =>
                        setSettings({
                          ...settings,
                          storage: {
                            ...settings.storage,
                            maxFileSize: (Number(event.target.value) || 0) * 1024 * 1024,
                          },
                        })
                      }
                    />
                  </div>
                </div>
              </div>
            </section>

            <div className="form-actions">
              <Link className="btn btn-ghost" to="/">
                取消
              </Link>
              <button
                className={`btn btn-primary${saving ? ' is-loading' : ''}`}
                type="submit"
                disabled={saving}
              >
                <Save className="icon" aria-hidden="true" />
                <span>{saving ? '保存中…' : '保存设置'}</span>
              </button>
            </div>
          </div>
        </form>

        <aside className="sticky-side">
          <section className="panel">
            <div className="panel-head">
              <div>
                <h3 className="panel-title">当前环境</h3>
                <p className="panel-sub">只读信息，来自服务端配置</p>
              </div>
            </div>
            <div className="panel-body">
              <dl className="kv-list">
                <div className="kv-row">
                  <dt>APP_ENV</dt>
                  <dd>
                    <span className="code">dev</span>
                  </dd>
                </div>
                <div className="kv-row">
                  <dt>数据库</dt>
                  <dd>SQLite</dd>
                </div>
                <div className="kv-row">
                  <dt>缓存</dt>
                  <dd>fakeredis</dd>
                </div>
                <div className="kv-row">
                  <dt>对象存储</dt>
                  <dd>MinIO（可选）</dd>
                </div>
                <div className="kv-row">
                  <dt>权限模型</dt>
                  <dd>RBAC 44 项权限</dd>
                </div>
                <div className="kv-row">
                  <dt>当前登录</dt>
                  <dd>{currentUserName}</dd>
                </div>
                <div className="kv-row">
                  <dt>当前角色</dt>
                  <dd>{currentRole}</dd>
                </div>
                <div className="kv-row">
                  <dt>平台版本</dt>
                  <dd>V2.0</dd>
                </div>
              </dl>
            </div>
          </section>

          <section className="panel">
            <div className="panel-head">
              <div>
                <h3 className="panel-title">配置提示</h3>
              </div>
            </div>
            <div className="panel-body">
              <ul className="password-requirements">
                <li>
                  <Check className="icon" aria-hidden="true" />
                  生产环境必须配置强 JWT 密钥，默认密钥会拒绝启动
                </li>
                <li>
                  <Check className="icon" aria-hidden="true" />
                  生产环境自动关闭 /docs、/redoc 与 /openapi.json
                </li>
                <li>
                  <Check className="icon" aria-hidden="true" />
                  角色权限变更在下一次请求即时生效
                </li>
              </ul>
              <div className="mt-12">
                <InfoBanner>
                  以上配置项为原型展示，实际配置以服务端 .env 与 Settings 为准。
                </InfoBanner>
              </div>
            </div>
          </section>
        </aside>
      </div>
    </>
  )
}
