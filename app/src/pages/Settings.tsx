import { Navigate } from 'react-router-dom'

/**
 * 旧版账户设置页已合并到「系统管理 / 系统配置」，避免维护两套重复设置界面。
 * 保留 /settings 路由并重定向，确保历史链接不报错。
 */
export default function Settings() {
  return <Navigate to="/system/settings" replace />
}
