import { Link, useLocation } from 'react-router-dom'

const TABS = [
  { path: '/analytics', label: '使用分析' },
  { path: '/analytics/costs', label: '成本分析' },
  { path: '/analytics/evaluation', label: '效果评估' },
]

export function AnalyticsTabs() {
  const { pathname } = useLocation()

  return (
    <>
    <div className="tabs" role="tablist">
      {TABS.map((tab) => {
        const active = pathname === tab.path
        return (
          <Link
            key={tab.path}
            to={tab.path}
            role="tab"
            aria-selected={active}
            className={`tab-btn${active ? ' is-active' : ''}`}
          >
            {tab.label}
          </Link>
        )
      })}
    </div>
    <p className="hint" style={{ marginTop: 6 }}>演示提示：统计接口尚未接入时，图表展示内置演示数据。</p>
    </>
  )
}
