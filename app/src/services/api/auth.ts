import { API_BASE } from '../config'
import { tokenStorage } from './client'

export interface LoginRequest {
  username: string
  password: string
  captcha_key: string
  captcha_code: string
}

export interface TokenResponse {
  access_token: string
  token_type: string
}

export interface CaptchaResponse {
  key: string
  image: string // base64
}

export interface CurrentUserRole {
  id: number
  code: string
  name: string
}

export interface CurrentUser {
  id: number
  username: string
  email: string
  is_active: boolean
  is_superuser: boolean
  roles: CurrentUserRole[]
  permissions: string[]
}

const RAW_BASE = API_BASE

async function rawPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${RAW_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const json = await res.json()
  if (!res.ok || (json.code !== undefined && json.code !== 200 && json.code !== 0)) {
    throw new Error(json.message || '请求失败')
  }
  return json.data !== undefined ? json.data : json
}

async function rawGet<T>(path: string): Promise<T> {
  const res = await fetch(`${RAW_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json' },
  })
  const json = await res.json()
  if (!res.ok) throw new Error(json.message || '请求失败')
  return json.data !== undefined ? json.data : json
}

export const apiAuthService = {
  async getCaptcha(): Promise<CaptchaResponse> {
    return rawGet<CaptchaResponse>('/captcha')
  },

  async login(data: LoginRequest, persistent = true): Promise<TokenResponse> {
    const result = await rawPost<TokenResponse>('/auth/login', data)
    tokenStorage.set(result.access_token, persistent)
    return result
  },

  async getMe(): Promise<CurrentUser> {
    const token = tokenStorage.get()
    if (!token) throw new Error('未登录')
    const res = await fetch(`${RAW_BASE}/users/me`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    const json = await res.json()
    if (res.status === 401 || json.code === 401) {
      tokenStorage.remove()
      throw new Error('登录已失效，请重新登录')
    }
    if (!res.ok || (json.code !== undefined && json.code !== 200 && json.code !== 0)) {
      throw new Error(json.message || '获取当前用户信息失败')
    }
    return (json.data !== undefined ? json.data : json) as CurrentUser
  },

  logout() {
    tokenStorage.remove()
    localStorage.removeItem('user')
  },

  isLoggedIn(): boolean {
    return !!tokenStorage.get()
  },
}
