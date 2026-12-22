import { API_BASE } from '../config'

// Token 管理（勾选“保持登录”写 localStorage，否则写 sessionStorage）
export const tokenStorage = {
  get: () => localStorage.getItem('access_token') ?? sessionStorage.getItem('access_token'),
  set: (token: string, persistent = true) => {
    tokenStorage.remove()
    ;(persistent ? localStorage : sessionStorage).setItem('access_token', token)
  },
  remove: () => {
    localStorage.removeItem('access_token')
    sessionStorage.removeItem('access_token')
  },
}

class ApiClient {
  private baseUrl: string

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl
  }

  private getHeaders(): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    const token = tokenStorage.get()
    if (token) headers['Authorization'] = `Bearer ${token}`
    return headers
  }

  private async handleResponse<T>(res: Response, responseType: 'json' | 'blob' | 'text' = 'json'): Promise<T> {
    if (res.status === 401) {
      tokenStorage.remove()
      window.location.href = '/login'
      throw new Error('Unauthorized')
    }
    if (!res.ok) throw new Error(`API Error: ${res.status}`)
    if (responseType === 'blob') return (await res.blob()) as T
    if (responseType === 'text') return (await res.text()) as T
    const json = await res.json()
    // 业务错误码
    if (json.code === 401) {
      tokenStorage.remove()
      if (window.location.pathname !== '/login') window.location.href = '/login'
      throw new Error(json.message || '登录已失效')
    }
    if (json.code !== undefined && json.code !== 200 && json.code !== 0) {
      throw new Error(json.message || '请求失败')
    }
    return json.data !== undefined ? json.data : json
  }

  async get<T>(
    path: string,
    options?: { params?: Record<string, unknown>; responseType?: 'json' | 'blob' | 'text' },
  ): Promise<T> {
    const url = new URL(`${this.baseUrl}${path}`, window.location.origin)
    if (options?.params) {
      Object.entries(options.params).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          url.searchParams.set(key, String(value))
        }
      })
    }
    const res = await fetch(url.toString(), { headers: this.getHeaders() })
    return this.handleResponse<T>(res, options?.responseType)
  }

  async post<T>(path: string, body?: unknown): Promise<T> {
    const isFormData = body instanceof FormData
    const headers = this.getHeaders()
    if (isFormData) delete headers['Content-Type'] // let browser set multipart boundary
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers,
      body: isFormData ? body : body ? JSON.stringify(body) : undefined,
    })
    return this.handleResponse<T>(res)
  }

  async put<T>(path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'PUT',
      headers: this.getHeaders(),
      body: body ? JSON.stringify(body) : undefined,
    })
    return this.handleResponse<T>(res)
  }

  async delete<T>(path: string): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'DELETE',
      headers: this.getHeaders(),
    })
    return this.handleResponse<T>(res)
  }
}

export const apiClient = new ApiClient(API_BASE)
