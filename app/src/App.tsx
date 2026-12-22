import type { ReactNode } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import AuthGuard from './components/AuthGuard'
import RequirePermission from './components/RequirePermission'
import AppLayout from './layouts/AppLayout'
import Dashboard from './pages/Dashboard'
import Login from './pages/Login'
import NoPermission from './pages/NoPermission'
import Profile from './pages/Profile'
import Settings from './pages/Settings'
import { AgentList, AgentCreate, AgentDetail, AgentTest, AgentVersions, AgentMonitor } from './pages/agent'
import { ModelList, ModelProviders, ModelCreate, ModelTest } from './pages/model'
import { PromptList, PromptCreate, PromptVersions } from './pages/prompt'
import {
  KnowledgeList,
  KnowledgeCreate,
  KnowledgeDetail,
  KnowledgeDocuments,
  KnowledgeSegments,
  KnowledgeTest,
} from './pages/knowledge'
import { ToolList, ToolCreate, ToolDetail } from './pages/tool'
import { ConversationList, ConversationDetail } from './pages/conversation'
import { AnalyticsUsage, AnalyticsCosts, AnalyticsEvaluation } from './pages/analytics'
import {
  SystemUsers,
  SystemRoles,
  SystemPermissions,
  SystemApiKeys,
  SystemAudit,
  SystemAlerts,
  SystemSettings,
} from './pages/system'

function withPermission(code: string, element: ReactNode) {
  return <RequirePermission code={code}>{element}</RequirePermission>
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<Login />} />

        <Route
          path="/"
          element={
            <AuthGuard>
              <AppLayout />
            </AuthGuard>
          }
        >
          <Route index element={<Dashboard />} />
          <Route path="no-permission" element={<NoPermission />} />

          <Route path="profile" element={<Profile />} />
          <Route path="settings" element={<Settings />} />

          <Route path="agents" element={withPermission('agent:list', <AgentList />)} />
          <Route path="agents/create" element={withPermission('agent:create', <AgentCreate />)} />
          <Route path="agents/:id" element={withPermission('agent:list', <AgentDetail />)} />
          <Route path="agents/:id/edit" element={withPermission('agent:update', <AgentCreate />)} />
          <Route path="agents/:id/test" element={withPermission('agent:operate', <AgentTest />)} />
          <Route path="agents/:id/versions" element={withPermission('agent:list', <AgentVersions />)} />
          <Route path="agents/:id/monitor" element={withPermission('agent:list', <AgentMonitor />)} />

          <Route path="models" element={withPermission('model:list', <ModelList />)} />
          <Route path="models/create" element={withPermission('model:create', <ModelCreate />)} />
          <Route path="models/:id/edit" element={withPermission('model:update', <ModelCreate />)} />
          <Route path="models/:id/test" element={withPermission('model:list', <ModelTest />)} />
          <Route path="models/providers" element={withPermission('provider:list', <ModelProviders />)} />

          <Route path="prompts" element={withPermission('prompt:list', <PromptList />)} />
          <Route path="prompts/create" element={withPermission('prompt:create', <PromptCreate />)} />
          <Route path="prompts/:id/edit" element={withPermission('prompt:update', <PromptCreate />)} />
          <Route path="prompts/:id/versions" element={withPermission('prompt:list', <PromptVersions />)} />

          <Route path="knowledge" element={withPermission('knowledge:list', <KnowledgeList />)} />
          <Route path="knowledge/create" element={withPermission('knowledge:create', <KnowledgeCreate />)} />
          <Route path="knowledge/:id" element={withPermission('knowledge:list', <KnowledgeDetail />)} />
          <Route
            path="knowledge/:id/documents"
            element={withPermission('knowledge:list', <KnowledgeDocuments />)}
          />
          <Route
            path="knowledge/:id/segments"
            element={withPermission('knowledge:list', <KnowledgeSegments />)}
          />
          <Route path="knowledge/:id/test" element={withPermission('knowledge:test', <KnowledgeTest />)} />

          <Route path="tools" element={withPermission('tool:list', <ToolList />)} />
          <Route path="tools/create" element={withPermission('tool:create', <ToolCreate />)} />
          <Route path="tools/:id" element={withPermission('tool:list', <ToolDetail />)} />
          <Route path="tools/:id/edit" element={withPermission('tool:update', <ToolCreate />)} />

          <Route path="conversations" element={<ConversationList />} />
          <Route path="conversations/:id" element={<ConversationDetail />} />

          <Route path="analytics" element={<AnalyticsUsage />} />
          <Route path="analytics/costs" element={<AnalyticsCosts />} />
          <Route path="analytics/evaluation" element={<AnalyticsEvaluation />} />

          <Route path="system/users" element={withPermission('user:list', <SystemUsers />)} />
          <Route path="system/roles" element={withPermission('role:list', <SystemRoles />)} />
          <Route
            path="system/permissions"
            element={withPermission('permission:list', <SystemPermissions />)}
          />
          <Route path="system/api-keys" element={<SystemApiKeys />} />
          <Route path="system/audit" element={<SystemAudit />} />
          <Route path="system/alerts" element={<SystemAlerts />} />
          <Route path="system/settings" element={<SystemSettings />} />

          <Route
            path="*"
            element={
              <div className="panel">
                <div className="panel-body muted">页面不存在或尚未开放。</div>
              </div>
            }
          />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}

export default App
