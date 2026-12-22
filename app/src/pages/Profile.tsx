import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Save,
  ShieldCheck,
  User,
} from 'lucide-react'
import { PageHeader } from '@/components/dawn/PageHeader'
import { Panel } from '@/components/dawn/Panel'
import { InfoBanner } from '@/components/dawn/InfoBanner'
import { useToast } from '@/components/dawn/Toast'
import { useAuth } from '@/context/AuthContext'
import { PERMISSION_GROUPS, getPermissionName } from '@/config/permissions'
import { API_BASE, USE_MOCK } from '@/services/config'
import { tokenStorage } from '@/services/api/client'

interface PasswordResponse {
  code?: number
  message?: string
  data?: unknown
}

async function requestPasswordChange(oldPassword: string, newPassword: string) {
  const token = tokenStorage.get()
  const res = await fetch(`${API_BASE}/users/me/password`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ old_password: oldPassword, new_password: newPassword }),
  })
  const payload = (await res.json().catch(() => ({}))) as PasswordResponse
  const ok = res.ok && (payload.code === undefined || payload.code === 200 || payload.code === 0)
  if (!ok) {
    throw new Error(payload.message?.trim() || `密码修改失败（HTTP ${res.status}）`)
  }
  return payload
}

export default function Profile() {
  const navigate = useNavigate()
  const showToast = useToast()
  const { user, logout, hasPermission } = useAuth()

  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showOld, setShowOld] = useState(false)
  const [showNew, setShowNew] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  const username = user?.username ?? '—'
  const email = user?.email ?? '—'
  const roles = user?.roles ?? []
  const permissions = user?.permissions ?? []
  const avatarText = username.charAt(0).toUpperCase() || '管'
  const isSuperuser = user?.is_superuser ?? false
  const roleNames = roles.map((role) => `${role.name}（${role.code}）`).join('、')
  const roleText = roleNames || (isSuperuser ? '超级管理员（系统内置）' : '未分配角色')
  const primaryRole = roles[0]?.name ?? (isSuperuser ? '超级管理员' : '普通成员')
  const permissionGroups = PERMISSION_GROUPS.map((group) => ({
    ...group,
    owned: group.permissions.filter((permission) => permissions.includes(permission.code)),
  })).filter((group) => group.owned.length > 0)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setSuccess('')

    if (!oldPassword || !newPassword || !confirmPassword) {
      setError('请完整填写原密码、新密码与确认密码。')
      return
    }
    if (newPassword.length < 6 || newPassword.length > 32) {
      setError('新密码长度需为 6–32 位字符。')
      return
    }
    if (newPassword === oldPassword) {
      setError('新密码不能与原密码相同。')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('两次输入的新密码不一致。')
      return
    }

    setSubmitting(true)
    try {
      if (USE_MOCK) {
        await new Promise((resolve) => setTimeout(resolve, 500))
      } else {
        await requestPasswordChange(oldPassword, newPassword)
      }
      setSuccess('密码已更新，旧登录凭据已失效，即将返回登录页。')
      showToast('密码修改成功，请使用新密码重新登录')
      setOldPassword('')
      setNewPassword('')
      setConfirmPassword('')
      window.setTimeout(() => {
        logout()
        navigate('/login', { replace: true })
      }, 1000)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '密码修改失败，请稍后重试。'
      setError(message)
      showToast(message, 'warn')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <PageHeader
        title="个人中心"
        sub="管理账户信息与登录凭据，查看当前账号的角色与权限概况。"
      />

      <div className="profile-grid">
        <div className="stack">
          <section className="panel profile-hero">
            <div className="profile-identity">
              <span className="profile-avatar">{avatarText}</span>
              <div>
                <h2>{username}</h2>
                <p>{email}</p>
              </div>
            </div>
            <div className="profile-badges">
              <span className="badge badge--azure">{primaryRole}</span>
              <span className={`badge ${user?.is_active === false ? 'badge--slate' : 'badge--teal'}`}>
                {user?.is_active === false ? '已停用' : '已启用'}
              </span>
              {roles[0] ? <span className="chip chip--azure">{roles[0].code} 角色</span> : null}
              {isSuperuser ? <span className="chip chip--teal">超级管理员</span> : null}
            </div>
            <div className="perm-summary">
              <div>
                <strong>{permissions.length}</strong>
                <span>权限编码</span>
              </div>
              <div>
                <strong>{roles.length}</strong>
                <span>绑定角色</span>
              </div>
              <div>
                <strong>{permissionGroups.length}</strong>
                <span>权限分组</span>
              </div>
            </div>
            <hr className="divider" />
            <dl className="kv-list">
              <div className="kv-row">
                <dt>用户名</dt>
                <dd>
                  <span className="code">{username}</span>
                </dd>
              </div>
              <div className="kv-row">
                <dt>用户 ID</dt>
                <dd>{user?.id ?? '—'}</dd>
              </div>
              <div className="kv-row">
                <dt>角色</dt>
                <dd>{roleText}</dd>
              </div>
              <div className="kv-row">
                <dt>权限来源</dt>
                <dd>{isSuperuser ? '超级管理员自动拥有全部权限' : '由绑定角色汇总'}</dd>
              </div>
              <div className="kv-row">
                <dt>账户状态</dt>
                <dd>
                  <span className={`badge ${user?.is_active === false ? 'badge--slate' : 'badge--teal'}`}>
                    {user?.is_active === false ? '停用' : '启用'}
                  </span>
                </dd>
              </div>
            </dl>
          </section>

          <Panel
            title="我的权限摘要"
            sub={isSuperuser ? '超级管理员自动拥有权限表中的全部权限' : '当前账号通过角色继承的有效权限'}
            tools={
              hasPermission('permission:list') ? (
                <Link className="btn btn-ghost btn-sm" to="/system/permissions">
                  <KeyRound className="icon" aria-hidden="true" />
                  <span>查看权限清单</span>
                </Link>
              ) : undefined
            }
          >
            <div className="module-strip">
              {permissionGroups.map((group) => (
                <span className="chip chip--azure" key={group.resource}>
                  {group.resource} {group.owned.length} 项
                </span>
              ))}
              {permissionGroups.length === 0 ? <span className="muted">当前账号暂未分配权限。</span> : null}
            </div>
          </Panel>

          <Panel title="我的权限列表" sub="按资源模块分组展示当前账号拥有的权限编码">
            {permissionGroups.length ? (
              <div className="stack-sm">
                {permissionGroups.map((group) => (
                  <div key={group.resource}>
                    <div className="kv-row">
                      <dt>{group.label}</dt>
                      <dd>{group.owned.length} 项</dd>
                    </div>
                    <div className="inline flex-wrap gap-4 mt-8">
                      {group.owned.map((permission) => (
                        <span
                          className="chip chip--mono"
                          key={permission.code}
                          title={permission.description || getPermissionName(permission.code)}
                        >
                          {permission.code}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="muted">当前账号暂未分配权限，请联系管理员在角色管理中配置。</div>
            )}
          </Panel>
        </div>

        <div className="stack">
          <Panel title="账户信息" sub="当前版本不支持在个人中心修改邮箱与用户名">
            <dl className="kv-list">
              <div className="kv-row">
                <dt>用户名</dt>
                <dd>{username}</dd>
              </div>
              <div className="kv-row">
                <dt>邮箱</dt>
                <dd>
                  <span className="inline">
                    <Mail className="icon icon-sm" aria-hidden="true" />
                    {email}
                  </span>
                </dd>
              </div>
              <div className="kv-row">
                <dt>账户状态</dt>
                <dd>
                  <span className={`badge ${user?.is_active === false ? 'badge--slate' : 'badge--teal'}`}>
                    {user?.is_active === false ? '停用' : '启用'}
                  </span>
                </dd>
              </div>
              <div className="kv-row">
                <dt>角色</dt>
                <dd>
                  <span className="inline">
                    <ShieldCheck className="icon icon-sm" aria-hidden="true" />
                    {roleText}
                  </span>
                </dd>
              </div>
              <div className="kv-row">
                <dt>有效权限</dt>
                <dd>
                  <span className="inline">
                    <User className="icon icon-sm" aria-hidden="true" />
                    {permissions.length} 项权限编码
                  </span>
                </dd>
              </div>
            </dl>
          </Panel>

          <Panel title="修改密码" sub="修改成功后，此前签发的所有 token 会立即失效">
            <form className="form-grid" onSubmit={handleSubmit} noValidate>
              <div className="field">
                <label className="label" htmlFor="old_password">
                  原密码<span className="req">*</span>
                </label>
                <div className="input-group">
                  <Lock className="icon" aria-hidden="true" />
                  <input
                    className="input has-suffix"
                    id="old_password"
                    name="old_password"
                    type={showOld ? 'text' : 'password'}
                    value={oldPassword}
                    onChange={(event) => setOldPassword(event.target.value)}
                    placeholder="请输入原密码"
                    autoComplete="current-password"
                  />
                  <span className="input-suffix">
                    <button
                      className="icon-btn"
                      type="button"
                      aria-label={showOld ? '隐藏原密码' : '显示原密码'}
                      onClick={() => setShowOld((current) => !current)}
                    >
                      {showOld ? (
                        <EyeOff className="icon icon-sm" aria-hidden="true" />
                      ) : (
                        <Eye className="icon icon-sm" aria-hidden="true" />
                      )}
                    </button>
                  </span>
                </div>
              </div>

              <div className="field-row">
                <div className="field">
                  <label className="label" htmlFor="new_password">
                    新密码<span className="req">*</span>
                  </label>
                  <div className="input-group">
                    <Lock className="icon" aria-hidden="true" />
                    <input
                      className="input has-suffix"
                      id="new_password"
                      name="new_password"
                      type={showNew ? 'text' : 'password'}
                      value={newPassword}
                      onChange={(event) => setNewPassword(event.target.value)}
                      placeholder="6–32 位新密码"
                      autoComplete="new-password"
                    />
                    <span className="input-suffix">
                      <button
                        className="icon-btn"
                        type="button"
                        aria-label={showNew ? '隐藏新密码' : '显示新密码'}
                        onClick={() => setShowNew((current) => !current)}
                      >
                        {showNew ? (
                          <EyeOff className="icon icon-sm" aria-hidden="true" />
                        ) : (
                          <Eye className="icon icon-sm" aria-hidden="true" />
                        )}
                      </button>
                    </span>
                  </div>
                </div>
                <div className="field">
                  <label className="label" htmlFor="confirm_password">
                    确认新密码<span className="req">*</span>
                  </label>
                  <div className="input-group">
                    <Lock className="icon" aria-hidden="true" />
                    <input
                      className="input has-suffix"
                      id="confirm_password"
                      name="confirm_password"
                      type={showConfirm ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      placeholder="再次输入新密码"
                      autoComplete="new-password"
                    />
                    <span className="input-suffix">
                      <button
                        className="icon-btn"
                        type="button"
                        aria-label={showConfirm ? '隐藏确认密码' : '显示确认密码'}
                        onClick={() => setShowConfirm((current) => !current)}
                      >
                        {showConfirm ? (
                          <EyeOff className="icon icon-sm" aria-hidden="true" />
                        ) : (
                          <Eye className="icon icon-sm" aria-hidden="true" />
                        )}
                      </button>
                    </span>
                  </div>
                </div>
              </div>

              <ul className="password-requirements">
                <li>
                  <Check className="icon" aria-hidden="true" />
                  长度为 6–32 位字符
                </li>
                <li>
                  <Check className="icon" aria-hidden="true" />
                  不能与原密码相同
                </li>
                <li>
                  <Check className="icon" aria-hidden="true" />
                  修改后旧 token 立即失效，需要重新登录
                </li>
              </ul>

              {error ? <InfoBanner tone="warn">{error}</InfoBanner> : null}
              {success ? <InfoBanner tone="success">{success}</InfoBanner> : null}

              <div className="form-actions">
                <Link className="btn btn-ghost" to="/">
                  返回工作台
                </Link>
                <button className="btn btn-primary" type="submit" disabled={submitting}>
                  <Save className="icon" aria-hidden="true" />
                  <span>{submitting ? '保存中…' : '保存修改'}</span>
                </button>
              </div>
            </form>
          </Panel>
        </div>
      </div>
    </>
  )
}
