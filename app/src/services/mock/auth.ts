import type { LoginRequest, TokenResponse, CaptchaResponse, CurrentUser } from '../api/auth'
import { ALL_PERMISSION_CODES } from '@/config/permissions'
import { tokenStorage } from '../api/client'

// Mock 验证码（固定返回，前端自行生成图片）
export const mockAuthService = {
  async getCaptcha(): Promise<CaptchaResponse> {
    await new Promise((r) => setTimeout(r, 200))
    // 返回一个固定 key，mock 模式下登录时不校验验证码
    return { key: 'mock-captcha-key', image: '' }
  },

  async login(data: LoginRequest, persistent = true): Promise<TokenResponse> {
    await new Promise((r) => setTimeout(r, 800))
    if (!data.username || !data.password) throw new Error('请输入用户名和密码')
    const token = 'mock-token-' + Date.now()
    tokenStorage.set(token, persistent)
    localStorage.setItem(
      'user',
      JSON.stringify({ id: 1, username: data.username, email: `${data.username}@example.com`, is_active: true })
    )
    return { access_token: token, token_type: 'bearer' }
  },

  async getMe(): Promise<CurrentUser> {
    const raw = localStorage.getItem('user')
    const stored = raw ? JSON.parse(raw) : null
    return {
      id: stored?.id ?? 1,
      username: stored?.username ?? 'admin',
      email: stored?.email ?? 'admin@example.com',
      is_active: true,
      is_superuser: true,
      roles: [{ id: 1, code: 'admin', name: '管理员' }],
      permissions: ALL_PERMISSION_CODES,
    }
  },

  logout() {
    tokenStorage.remove()
    localStorage.removeItem('user')
  },

  isLoggedIn(): boolean {
    return !!tokenStorage.get()
  },
}
