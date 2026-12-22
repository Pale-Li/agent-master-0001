import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { authService, type CurrentUser } from '@/services/auth'
import { tokenStorage } from '@/services/api/client'

interface AuthContextValue {
  user: CurrentUser | null
  loading: boolean
  hasPermission: (code: string) => boolean
  hasAnyPermission: (codes: string[]) => boolean
  refresh: () => Promise<CurrentUser | null>
  logout: () => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<CurrentUser | null>(null)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async (): Promise<CurrentUser | null> => {
    if (!tokenStorage.get()) {
      setUser(null)
      setLoading(false)
      return null
    }
    try {
      const me = await authService.getMe()
      setUser(me)
      return me
    } catch {
      // 仅当 getMe 已判定 401（token 被清理）时登出；网络抖动保留 token 供重试
      if (!tokenStorage.get()) authService.logout()
      setUser(null)
      return null
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const logout = useCallback(() => {
    authService.logout()
    setUser(null)
  }, [])

  const hasPermission = useCallback(
    (code: string) => {
      if (!user) return false
      if (user.is_superuser) return true
      if (!code) return true
      return user.permissions.includes(code)
    },
    [user],
  )

  const hasAnyPermission = useCallback(
    (codes: string[]) => {
      if (codes.length === 0) return true
      return codes.some((code) => hasPermission(code))
    },
    [hasPermission],
  )

  const value = useMemo(
    () => ({ user, loading, hasPermission, hasAnyPermission, refresh, logout }),
    [user, loading, hasPermission, hasAnyPermission, refresh, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth 必须在 AuthProvider 内使用')
  return context
}
