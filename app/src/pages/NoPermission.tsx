import { Link, useLocation } from 'react-router-dom'
import { ArrowLeft, LayoutDashboard, ShieldAlert, User } from 'lucide-react'

interface NoPermissionProps {
  code?: string
}

export default function NoPermission({ code }: NoPermissionProps) {
  const location = useLocation()

  return (
    <div className="panel perm-denied-panel">
      <svg className="perm-denied-art" viewBox="0 0 190 150" role="img" aria-label="无权限访问">
        <circle cx="95" cy="78" r="58" fill="none" stroke="#c9e4f8" strokeWidth="1.4" />
        <circle cx="95" cy="78" r="42" fill="none" stroke="#9fd2f2" strokeWidth="1.4" strokeDasharray="5 6" />
        <circle cx="95" cy="78" r="26" fill="#e3f0ff" />
        <rect x="79" y="70" width="32" height="26" rx="7" fill="#1565d8" />
        <path d="M86 70v-6a9 9 0 0 1 18 0v6" fill="none" stroke="#1565d8" strokeWidth="3" strokeLinecap="round" />
        <circle cx="95" cy="82" r="3" fill="#ffffff" />
        <path d="M95 85v5" stroke="#ffffff" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="151" cy="34" r="5" fill="#27a9dd" />
        <circle cx="38" cy="112" r="4" fill="#12897f" />
      </svg>
      <h2>无权限访问</h2>
      <p>
        当前账号缺少访问该页面所需的权限。
        <br />
        如需访问该页面，请联系管理员在角色管理中为你的角色分配对应权限。
      </p>
      <div className="inline justify-center mt-14">
        {code ? (
          <span className="chip chip--amber">
            <ShieldAlert className="icon" aria-hidden="true" />
            缺失权限 {code}
          </span>
        ) : null}
        <span className="chip chip--slate">当前路由 {location.pathname}</span>
      </div>
      <div className="perm-denied-actions">
        <Link className="btn btn-primary" to="/">
          <LayoutDashboard className="icon" aria-hidden="true" />
          <span>返回工作台</span>
        </Link>
        <Link className="btn btn-ghost" to="/profile">
          <User className="icon" aria-hidden="true" />
          <span>查看个人权限</span>
        </Link>
      </div>
      <button className="back-link" type="button" onClick={() => window.history.back()}>
        <ArrowLeft className="icon icon-sm" aria-hidden="true" />
        <span>返回上一页</span>
      </button>
    </div>
  )
}
