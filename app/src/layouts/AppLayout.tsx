import { useEffect, useMemo, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  ChevronDown,
  Cpu,
  FileText,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  ScrollText,
  Settings,
  Shield,
  ShieldCheck,
  User,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { BrandMark } from '@/components/dawn/BrandMark'
import { useAuth } from '@/context/AuthContext'
import { API_BASE } from '@/services/config'

interface NavLeaf {
  label: string
  path: string
  perms?: string[]
}

interface NavItem extends NavLeaf {
  icon: LucideIcon
  children?: NavLeaf[]
}

interface NavGroup {
  key: string
  label: string
  items: NavItem[]
}

const NAV_GROUPS: NavGroup[] = [
  {
    key: 'platform',
    label: '平台功能',
    items: [
      { label: '工作台', path: '/', icon: LayoutDashboard },
      { label: 'Agent管理', path: '/agents', icon: Bot, perms: ['agent:list'] },
      {
        label: '模型管理',
        path: '/models',
        icon: Cpu,
        perms: ['model:list', 'provider:list'],
        children: [
          { label: '模型列表', path: '/models', perms: ['model:list'] },
          { label: '供应商管理', path: '/models/providers', perms: ['provider:list'] },
        ],
      },
      { label: 'Prompt管理', path: '/prompts', icon: FileText, perms: ['prompt:list'] },
      { label: '知识库', path: '/knowledge', icon: BookOpen, perms: ['knowledge:list'] },
      { label: '工具管理', path: '/tools', icon: Wrench, perms: ['tool:list'] },
      { label: '对话日志', path: '/conversations', icon: MessageSquare },
      { label: '数据统计', path: '/analytics', icon: BarChart3 },
    ],
  },
  {
    key: 'system',
    label: '系统管理',
    items: [
      { label: '用户管理', path: '/system/users', icon: Users, perms: ['user:list'] },
      { label: '角色管理', path: '/system/roles', icon: Shield, perms: ['role:list'] },
      { label: '权限管理', path: '/system/permissions', icon: KeyRound, perms: ['permission:list'] },
      { label: 'API密钥', path: '/system/api-keys', icon: KeyRound },
      { label: '审计日志', path: '/system/audit', icon: ScrollText },
      { label: '告警规则', path: '/system/alerts', icon: Bell },
      { label: '系统配置', path: '/system/settings', icon: Settings },
    ],
  },
]

const PAGE_TITLES: Record<string, string> = {
  '/': '工作台',
  '/agents': 'Agent管理',
  '/agents/create': '新建 Agent',
  '/models': '模型管理',
  '/models/providers': '供应商管理',
  '/models/create': '添加模型',
  '/prompts': 'Prompt管理',
  '/prompts/create': '新建 Prompt',
  '/knowledge': '知识库',
  '/knowledge/create': '新建知识库',
  '/tools': '工具管理',
  '/tools/create': '注册工具',
  '/conversations': '对话日志',
  '/analytics': '数据统计',
  '/system/users': '用户管理',
  '/system/roles': '角色管理',
  '/system/permissions': '权限管理',
  '/system/api-keys': 'API密钥',
  '/system/audit': '审计日志',
  '/system/alerts': '告警规则',
  '/system/settings': '系统配置',
  '/profile': '个人中心',
}

function isActivePath(pathname: string, path: string) {
  if (path === '/') return pathname === '/'
  if (path === '/models' && pathname === '/models/providers') return false
  return pathname === path || pathname.startsWith(`${path}/`)
}

function crumbsFor(pathname: string) {
  if (pathname === '/') return [{ label: '工作台', path: '/' }]
  const topLevel = Object.keys(PAGE_TITLES)
    .filter((path) => path !== '/' && (pathname === path || pathname.startsWith(`${path}/`)))
    .sort((a, b) => b.length - a.length)[0]
  const current = PAGE_TITLES[pathname] ?? '详情'
  if (!topLevel || topLevel === pathname) {
    return [
      { label: '首页', path: '/' },
      { label: current, path: pathname },
    ]
  }
  return [
    { label: '首页', path: '/' },
    { label: PAGE_TITLES[topLevel] ?? '模块', path: topLevel },
    { label: current, path: pathname },
  ]
}

export default function AppLayout() {
  const location = useLocation()
  const navigate = useNavigate()
  const { user, hasAnyPermission, logout } = useAuth()
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [query, setQuery] = useState('')
  const [healthy, setHealthy] = useState<boolean | null>(null)

  useEffect(() => {
    let active = true
    const origin = API_BASE.replace(/\/api(\/v1)?\/?$/, '')
    fetch(`${origin}/health`)
      .then((response) => active && setHealthy(response.ok))
      .catch(() => active && setHealthy(false))
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    document.body.className = 'app-page'
    return () => {
      document.body.className = ''
    }
  }, [])

  const visibleGroups = useMemo(
    () =>
      NAV_GROUPS.map((group) => ({
        ...group,
        items: group.items.filter((item) => !item.perms || hasAnyPermission(item.perms)),
      })).filter((group) => group.items.length > 0),
    [hasAnyPermission],
  )

  const searchable = useMemo(
    () =>
      visibleGroups.flatMap((group) =>
        group.items.flatMap((item) => [
          { label: item.label, path: item.path },
          ...(item.children ?? []).filter((child) => !child.perms || hasAnyPermission(child.perms)),
        ]),
      ),
    [visibleGroups, hasAnyPermission],
  )

  const searchResults = query.trim()
    ? searchable.filter((item) => item.label.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 6)
    : []

  const crumbs = crumbsFor(location.pathname)
  const avatarText = user?.username?.charAt(0)?.toUpperCase() || '管'
  const roleName = user?.roles?.[0]?.name ?? (user?.is_superuser ? '超级管理员' : '成员')

  const handleLogout = () => {
    logout()
    navigate('/login', { replace: true })
  }

  return (
    <>
      <a className="skip-link" href="#main-content">
        跳到主要内容
      </a>
      <div className="app-shell">
        <aside className="sidebar">
          <Link className="brand" to="/" aria-label="辰光 Agent 工作台">
            <BrandMark />
            <span className="brand-copy">
              <span className="brand-name">辰光 Agent</span>
              <span className="brand-sub">企业智能调度台</span>
            </span>
          </Link>
          <nav className="nav-scroll" aria-label="主导航">
            {visibleGroups.map((group) => {
              const isCollapsed = collapsed[group.key] ?? false
              return (
                <div key={group.key} className={`nav-group${isCollapsed ? ' is-collapsed' : ''}`}>
                  <button
                    className="nav-group-head"
                    type="button"
                    aria-expanded={!isCollapsed}
                    onClick={() =>
                      setCollapsed((current) => ({ ...current, [group.key]: !isCollapsed }))
                    }
                  >
                    <span>{group.label}</span>
                    <ChevronDown className="icon" aria-hidden="true" />
                  </button>
                  <div className="nav-group-body">
                    {group.items.map((item) => {
                      const Icon = item.icon
                      const children = item.children?.filter(
                        (child) => !child.perms || hasAnyPermission(child.perms),
                      )
                      const link = (
                        <Link
                          key={item.path}
                          className={`nav-link${isActivePath(location.pathname, item.path) ? ' active' : ''}`}
                          to={item.path}
                        >
                          <Icon className="icon" aria-hidden="true" />
                          <span>{item.label}</span>
                        </Link>
                      )
                      if (!children || children.length === 0) return link
                      return (
                        <div className="nav-parent" key={item.path}>
                          {link}
                          <div className="nav-sub">
                            {children.map((child) => (
                              <Link
                                key={child.path}
                                className={`nav-sub-link${location.pathname === child.path ? ' active' : ''}`}
                                to={child.path}
                              >
                                {child.label}
                              </Link>
                            ))}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </nav>
          <div className="sidebar-foot">
            <Link className="user-card" to="/profile">
              <span className="avatar">{avatarText}</span>
              <span className="user-meta">
                <strong>{user?.username ?? '未登录'}</strong>
                <small>{user?.email ?? ''}</small>
              </span>
            </Link>
            <div className="foot-actions">
              <Link className="foot-link" to="/profile">
                <User className="icon icon-sm" aria-hidden="true" />
                <span>个人中心</span>
              </Link>
              <button className="foot-link" type="button" onClick={handleLogout}>
                <LogOut className="icon icon-sm" aria-hidden="true" />
                <span>退出登录</span>
              </button>
            </div>
          </div>
        </aside>

        <div className="main">
          <header className="topbar">
            <div className="crumb" aria-label="面包屑">
              {crumbs.map((crumb, index) => (
                <span key={`${crumb.path}-${index}`} className="inline">
                  {index > 0 ? <span className="crumb-sep">/</span> : null}
                  {index === crumbs.length - 1 ? (
                    <span className="crumb-current">{crumb.label}</span>
                  ) : (
                    <Link to={crumb.path}>{crumb.label}</Link>
                  )}
                </span>
              ))}
            </div>
            <div className="topbar-actions">
              <div className="top-search" style={{ position: 'relative' }}>
                <svg
                  className="icon icon-sm"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="M20 20l-4-4" />
                </svg>
                <input
                  type="search"
                  placeholder="搜索页面"
                  aria-label="全局搜索"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && searchResults[0]) {
                      navigate(searchResults[0].path)
                      setQuery('')
                    }
                    if (event.key === 'Escape') setQuery('')
                  }}
                />
                <kbd>/</kbd>
                {searchResults.length > 0 ? (
                  <div
                    className="panel"
                    style={{ position: 'absolute', top: 42, right: 0, width: 260, zIndex: 60, padding: 6 }}
                  >
                    {searchResults.map((item) => (
                      <button
                        key={`${item.path}-${item.label}`}
                        type="button"
                        className="nav-link"
                        style={{ width: '100%' }}
                        onClick={() => {
                          navigate(item.path)
                          setQuery('')
                        }}
                      >
                        <span>{item.label}</span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
              <span className={`status-pill${healthy === false ? ' is-warn' : ''}`}>
                <i />
                {healthy === null ? '状态检查中' : healthy ? '系统运行正常' : '后端未连接'}
              </span>
              <span className="role-chip" title="当前登录角色">
                <ShieldCheck className="icon" aria-hidden="true" />
                <span className="role-chip-label">{roleName}视角</span>
              </span>
              <Link className="icon-btn" to="/system/alerts" aria-label="查看告警">
                <Bell className="icon" aria-hidden="true" />
                <span className="dot" />
              </Link>
              <Link className="avatar-link" to="/profile" aria-label="个人中心">
                <span className="avatar">{avatarText}</span>
              </Link>
            </div>
          </header>
          <main className="content" id="main-content">
            <Outlet />
          </main>
        </div>
      </div>
    </>
  )
}
