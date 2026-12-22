import { useCallback, useEffect, useRef, useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Eye, EyeOff, Lock, RefreshCw, ShieldCheck, User } from 'lucide-react'
import { BrandMark } from '@/components/dawn/BrandMark'
import { useAuth } from '@/context/AuthContext'
import { authService } from '@/services/auth'
import { USE_MOCK } from '@/services/config'

const CAPTCHA_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function randomCaptchaCode() {
  let code = ''
  for (let index = 0; index < 4; index += 1) {
    code += CAPTCHA_CHARS.charAt(Math.floor(Math.random() * CAPTCHA_CHARS.length))
  }
  return code
}

export default function Login() {
  const navigate = useNavigate()
  const location = useLocation()
  const { user, loading: authLoading, refresh } = useAuth()

  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [captcha, setCaptcha] = useState('')
  const [captchaKey, setCaptchaKey] = useState('')
  const [captchaImage, setCaptchaImage] = useState('')
  const [mockCode, setMockCode] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [keepSignedIn, setKeepSignedIn] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [captchaLoading, setCaptchaLoading] = useState(false)
  const [error, setError] = useState('')
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    document.body.className = ''
  }, [])

  const drawMockCaptcha = useCallback((code: string) => {
    window.requestAnimationFrame(() => {
      const canvas = canvasRef.current
      if (!canvas) return
      const context = canvas.getContext('2d')
      if (!context) return
      const { width, height } = canvas
      const gradient = context.createLinearGradient(0, 0, width, height)
      gradient.addColorStop(0, '#f3f9ff')
      gradient.addColorStop(1, '#e3f1fd')
      context.fillStyle = gradient
      context.fillRect(0, 0, width, height)

      for (let index = 0; index < 6; index += 1) {
        context.strokeStyle = index % 2 === 0 ? 'rgba(21, 101, 216, 0.22)' : 'rgba(39, 169, 221, 0.22)'
        context.beginPath()
        context.moveTo(Math.random() * width, Math.random() * height)
        context.lineTo(Math.random() * width, Math.random() * height)
        context.stroke()
      }

      const colors = ['#0e4faf', '#1565d8', '#12897f', '#27a9dd']
      code.split('').forEach((char, index) => {
        context.save()
        const x = 18 + index * 26
        const y = 28 + (Math.random() * 5 - 2.5)
        context.translate(x, y)
        context.rotate((Math.random() * 0.32 - 0.16))
        context.font = '700 22px "Bahnschrift", "Segoe UI", sans-serif'
        context.fillStyle = colors[index % colors.length]
        context.fillText(char, 0, 0)
        context.restore()
      })
    })
  }, [])

  const loadCaptcha = useCallback(async () => {
    setCaptchaLoading(true)
    setCaptcha('')
    setError('')
    try {
      const data = await authService.getCaptcha()
      setCaptchaKey(data.key)
      if (USE_MOCK) {
        setCaptchaImage('')
        const code = randomCaptchaCode()
        setMockCode(code)
        drawMockCaptcha(code)
      } else {
        setCaptchaImage(data.image)
      }
    } catch {
      setError('验证码加载失败，请点击刷新重试')
    } finally {
      setCaptchaLoading(false)
    }
  }, [drawMockCaptcha])

  useEffect(() => {
    void loadCaptcha()
  }, [loadCaptcha])

  if (!authLoading && user) {
    return <Navigate to="/" replace />
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!username.trim() || !password || !captcha.trim()) {
      setError('请输入完整登录信息')
      return
    }
    if (USE_MOCK && captcha.trim().toUpperCase() !== mockCode) {
      setError('验证码不正确，请重新输入')
      void loadCaptcha()
      return
    }
    setSubmitting(true)
    setError('')
    try {
      await authService.login(
        {
          username: username.trim(),
          password,
          captcha_key: captchaKey,
          captcha_code: captcha.trim(),
        },
        keepSignedIn,
      )
      const current = await refresh()
      if (!current) throw new Error('登录状态校验失败，请重试')
      const from = (location.state as { from?: { pathname?: string } } | null)?.from?.pathname
      navigate(from && from !== '/login' ? from : '/', { replace: true })
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : '登录失败，请重试')
      void loadCaptcha()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="auth-shell">
      <section className="auth-visual" aria-label="品牌展示">
        <div className="auth-brand">
          <BrandMark />
          <span>
            <span className="brand-name">辰光 Agent</span>
            <span className="brand-sub d-block">企业智能调度台</span>
          </span>
        </div>
        <div className="auth-copy">
          <h1>
            让每一次智能调度，
            <br />
            都有迹可循。
          </h1>
          <p>
            辰光 Agent 将模型、提示词、知识库与工具编排在同一条清晰链路上，让企业团队看见每一次决策的来路，也看清每一次运行的边界。
          </p>
          <div className="auth-facts">
            <div className="auth-fact">
              <strong>44</strong>
              <span>项细粒度权限编码</span>
            </div>
            <div className="auth-fact">
              <strong>9</strong>
              <span>个权限资源域</span>
            </div>
            <div className="auth-fact">
              <strong>6</strong>
              <span>大核心业务模块</span>
            </div>
          </div>
        </div>
        <div className="auth-foot">辰光 Agent 平台 V2，企业级智能 Agent 管理平台</div>
        <svg className="auth-orbit" viewBox="0 0 560 560" aria-hidden="true">
          <circle cx="280" cy="280" r="230" fill="none" stroke="#b9ddf7" strokeWidth="1.4" />
          <circle cx="280" cy="280" r="180" fill="none" stroke="#a8d4f3" strokeWidth="1.4" strokeDasharray="6 8" />
          <circle cx="280" cy="280" r="128" fill="none" stroke="#7fc2ee" strokeWidth="1.6" />
          <circle cx="280" cy="280" r="78" fill="none" stroke="#4daee8" strokeWidth="1.8" />
          <path d="M280 50 A230 230 0 0 1 462 145" fill="none" stroke="#1565d8" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M98 392 A230 230 0 0 1 62 322" fill="none" stroke="#27a9dd" strokeWidth="3.5" strokeLinecap="round" />
          <path d="M398 423 A230 230 0 0 1 342 468" fill="none" stroke="#12897f" strokeWidth="3.5" strokeLinecap="round" />
          <circle cx="462" cy="145" r="8" fill="#1565d8" />
          <circle cx="462" cy="145" r="18" fill="#1565d8" fillOpacity="0.14" />
          <circle cx="62" cy="322" r="7" fill="#27a9dd" />
          <circle cx="342" cy="468" r="6" fill="#12897f" />
          <circle cx="280" cy="280" r="18" fill="#e3f0ff" />
          <circle cx="280" cy="280" r="8" fill="#1565d8" />
        </svg>
      </section>

      <section className="auth-panel" aria-label="登录表单">
        <div className="auth-card">
          <h2>登录控制台</h2>
          <p className="auth-sub">使用平台账号进入辰光 Agent 管理控制台</p>
          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            <div className="field">
              <label className="label" htmlFor="username">
                用户名
              </label>
              <div className="input-group">
                <User className="icon" aria-hidden="true" />
                <input
                  className="input"
                  id="username"
                  name="username"
                  type="text"
                  placeholder="请输入用户名"
                  autoComplete="username"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label className="label" htmlFor="password">
                密码
              </label>
              <div className="input-group">
                <Lock className="icon" aria-hidden="true" />
                <input
                  className="input has-suffix"
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="请输入密码"
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <span className="input-suffix">
                  <button
                    className="icon-btn"
                    type="button"
                    aria-label={showPassword ? '隐藏密码' : '显示密码'}
                    aria-pressed={showPassword}
                    onClick={() => setShowPassword((current) => !current)}
                  >
                    {showPassword ? (
                      <EyeOff className="icon icon-sm" aria-hidden="true" />
                    ) : (
                      <Eye className="icon icon-sm" aria-hidden="true" />
                    )}
                  </button>
                </span>
              </div>
            </div>

            <div className="field">
              <label className="label" htmlFor="captcha">
                验证码
              </label>
              <div className="captcha-row">
                <div className="input-group">
                  <ShieldCheck className="icon" aria-hidden="true" />
                  <input
                    className="input"
                    id="captcha"
                    name="captcha"
                    type="text"
                    maxLength={4}
                    placeholder="请输入 4 位验证码"
                    autoComplete="off"
                    value={captcha}
                    onChange={(event) => setCaptcha(event.target.value)}
                  />
                </div>
                <button
                  className="captcha-frame"
                  type="button"
                  title="点击刷新验证码"
                  aria-label="刷新验证码"
                  onClick={() => void loadCaptcha()}
                >
                  {USE_MOCK ? (
                    <canvas ref={canvasRef} width={126} height={42} />
                  ) : captchaImage ? (
                    <img src={captchaImage} alt="图形验证码" width={126} height={42} />
                  ) : (
                    <span className="muted">{captchaLoading ? '加载中…' : '点击刷新'}</span>
                  )}
                </button>
                <button
                  className="captcha-refresh"
                  type="button"
                  title="刷新验证码"
                  aria-label="刷新验证码"
                  onClick={() => void loadCaptcha()}
                >
                  <RefreshCw className="icon icon-sm" aria-hidden="true" />
                </button>
              </div>
            </div>

            {error ? (
              <div className="info-banner amber">
                <ShieldCheck className="icon" aria-hidden="true" />
                <span>{error}</span>
              </div>
            ) : null}

            <div className="auth-meta">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={keepSignedIn}
                  onChange={(event) => setKeepSignedIn(event.target.checked)}
                />
                保持登录状态
              </label>
              <span className="hint">忘记密码请联系管理员</span>
            </div>

            <button className="btn btn-primary auth-submit" type="submit" disabled={submitting}>
              <span>{submitting ? '正在登录…' : '进入控制台'}</span>
            </button>
          </form>

          <div className="auth-hint">
            <span>
              演示账号 <span className="code">admin / 123456</span>
            </span>
            <button
              className="btn btn-ghost btn-sm"
              type="button"
              onClick={() => {
                setUsername('admin')
                setPassword('123456')
                setError('')
              }}
            >
              一键填入
            </button>
          </div>
          <div className="auth-links">
            <span>运营账号 operator / 123456</span>
            <span className="hint">登录后菜单与按钮按真实权限显示</span>
          </div>
        </div>
      </section>
    </div>
  )
}
