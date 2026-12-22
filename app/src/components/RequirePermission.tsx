import type { ReactNode } from 'react'
import { useAuth } from '@/context/AuthContext'
import NoPermission from '@/pages/NoPermission'

interface RequirePermissionProps {
  code: string
  children: ReactNode
}

export default function RequirePermission({ code, children }: RequirePermissionProps) {
  const { loading, hasPermission } = useAuth()

  if (loading) {
    return (
      <div className="panel">
        <div className="panel-body muted">正在校验访问权限…</div>
      </div>
    )
  }

  if (!hasPermission(code)) {
    return <NoPermission code={code} />
  }

  return <>{children}</>
}
