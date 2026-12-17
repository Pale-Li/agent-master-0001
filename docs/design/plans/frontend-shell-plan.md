# 前端公共壳实施计划书（frontend-shell-plan）

> 文档版本：V1.0　编写日期：2026-12-17　依据：`docs/prd/PROJECT_SPEC_V2.md`（FR-A3、FR-A4、FR-A5、FR-C、FR-B6）
> 适用范围：`app/` 前端（React 19 + TypeScript + Vite，PC Web），仅真实后端模式（`VITE_USE_MOCK=false`）纳入 V2 权限验收；Mock 模式保持现状。
> 模块定位：负责应用外壳、登录态与权限上下文、菜单/路由/按钮三级权限控制、统一 API 客户端错误处理、无权限页面与权限加载态。各业务模块页面在对应模块计划书中扩展。

---

## 1. 模块定位与范围

### 1.1 职责

1. 登录成功后及受保护页面首次加载/刷新时调用 `GET /users/me`，建立全局权限上下文（Context + Hook），提供 `hasPermission(code)`。
2. 菜单可见性控制（隐藏无权限菜单项）。
3. 路由守卫升级：未登录跳转 `/login`；已登录但缺权限时在应用布局内展示"无权限访问"页，不跳登录页。
4. 操作按钮级权限控制：各页面按权限编码控制写操作入口显隐（业务页面按模块计划书实现，本模块提供统一 Hook/组件约定）。
5. `apiClient` 业务错误码统一处理：业务 `code=401` 清除 token 并跳 `/login`；业务 `code=403` 提示 `message`，不清 token、不跳登录页；保留对 HTTP 401 的兼容处理。
6. 首屏权限加载占位：权限加载完成前不得先渲染无权限菜单再闪烁切换。
7. 登录页与验证码流程保持不变；前端提供修改密码入口（个人中心/设置），修改成功后清除本地 token 并跳转登录页。
8. 侧边栏用户信息展示以 `/users/me` 为准（用户名、邮箱、角色等）。

### 1.2 非范围

- 不实现数据权限；不实现刷新令牌、服务端登出、单点登录、第三方登录。
- 不实现对话日志、数据统计、API 密钥、审计日志、告警规则、系统配置等无后端模块页面的权限控制（仅要求登录）。
- 不实现 Mock 模式下的权限控制。
- 不开发移动端/小程序端。
- 不在本模块实现各业务页面内部的按钮业务逻辑（仅约定权限工具与显隐规则）。

### 1.3 架构约束（已确定）

| 项 | 约束 |
|---|---|
| 技术栈 | React 19 + TypeScript（严格模式）+ Vite；路径别名 `@/*` → `app/src/*` |
| 形态 | 前后端分离，PC Web；后端地址由 `VITE_API_BASE` 注入（当前 `http://localhost:8080/api/v1`） |
| 路由 | React Router；`/login` 独立，其他业务路由位于 `DashboardLayout` 内并受 `AuthGuard` 保护 |
| 服务层 | `src/services/` 统一 API 层，API 类型镜像后端 Pydantic Schema |
| 管理端 | 使用 shadcn/Radix 组件（`src/components/ui/`）、Lucide 图标 |
| 构建校验 | `npm run build`（含 `tsc` 严格检查，`noUnusedLocals`、`noUnusedParameters`）与 `npm run lint` 必须通过 |

---

## 2. 架构设计

### 2.1 前端分层

```text
app/src/
  ├─ App.tsx                    路由表 + AuthGuard + 权限路由守卫
  ├─ layouts/DashboardLayout    侧边栏/面包屑/用户区/系统管理分组
  ├─ components/
  │    ├─ AuthGuard             登录态守卫（未登录跳 /login）
  │    ├─ PermissionProvider    权限上下文 Provider（/users/me 拉取状态）
  │    ├─ PermissionRoute       路由级权限守卫（缺权限渲染 NoPermission）
  │    ├─ PermissionGate        按钮/区块级权限包装（可选）
  │    └─ NoPermission          无权限访问提示页
  ├─ hooks/usePermission.ts     hasPermission(code) 统一判断
  ├─ services/
  │    ├─ config.ts             USE_MOCK / API_BASE
  │    ├─ auth.ts               登录态判断、登出
  │    └─ api/client.ts         fetch 封装 + 业务 code 401/403 分支
  └─ pages/                     登录、工作台、各业务模块页面、系统管理页面
```

### 2.2 权限上下文设计

| 项 | 设计 |
|---|---|
| 数据来源 | `GET /api/v1/users/me`（登录即可，无需权限编码） |
| 拉取时机 | 登录成功跳转前/后；受保护页面首次加载；页面刷新；`AuthGuard` 确认已登录后由 `PermissionProvider` 拉取 |
| 存储状态 | `user`（id、username、email、is_active、is_superuser）、`roles`（`[{id, code, name}]`）、`permissions`（去重权限编码数组）、`loading`、`error` |
| 判断口径 | `hasPermission(code) = is_superuser || permissions.includes(code)`；不做通配符匹配 |
| 加载中 | 渲染全局加载占位（不强渲染菜单/页面），避免菜单闪烁与无权限页误闪 |
| 失败处理 | 权限数据获取失败（含网络/服务端/业务错误）或业务 `code=401` 时，按 PRD FR-C1/FR-A5 统一清除本地 token 并跳转 `/login`（登录页可提示"登录状态已失效，请重新登录"）；不进入无权限状态、不渲染无权限菜单/主界面 |
| 超管口径 | 后端对 `is_superuser=true` 在 `/users/me` 的 `permissions` 中返回 permissions 表中的全部权限编码（种子基线环境恰为 44 项，含管理员自定义权限）；前端仍以 `is_superuser || permissions.includes(code)` 为准 |
| 实时性 | 管理员调整角色/权限后，用户刷新页面或重新登录后前端生效；下一次请求后端已实时生效 |
| Mock 模式 | 保持现状（不做 V2 权限控制）；提供兼容默认值避免 Mock 页面崩溃（例如 Mock 下默认放行，仅真实模式启用权限控制） |

### 2.3 API 客户端错误处理设计

| 场景 | 处理规则 |
|---|---|
| HTTP 状态 401 | 清除本地 token → 跳转 `/login`（保留一期行为） |
| HTTP 非 2xx | 抛出带状态信息的错误，由页面提示 |
| 响应体业务 `code=401` | 清除 token（含 `access_token` 及用户缓存）→ 跳转 `/login` |
| 响应体业务 `code=403` | 抛出附带 `message` 的错误，由调用页面/全局 Toast 提示；**不清除 token、不跳转登录页** |
| 响应体其他非 200 业务码 | 抛出 `message`，由页面展示 |
| 成功 | 返回 `data` 字段（与一期一致） |
| 注意 | 登录页请求 `/captcha`、`/auth/login` 使用独立请求逻辑，需避免被 401 自动跳转逻辑干扰；验证码加载失败保持现有可再生流程 |

### 2.4 菜单可见性规则

| 菜单项 | 路径 | 显示条件 |
|---|---|---|
| 工作台 | `/` | 登录即可，始终显示 |
| Agent管理 | `/agents` | `agent:list` |
| 模型管理（含供应商子页） | `/models`、`/models/providers` | 拥有 `model:list` 或 `provider:list` 时显示菜单；访问 `/models` 需 `model:list`，访问 `/models/providers` 需 `provider:list` |
| Prompt管理 | `/prompts` | `prompt:list` |
| 知识库 | `/knowledge` | `knowledge:list` |
| 工具管理 | `/tools` | `tool:list` |
| 对话日志 | `/conversations` | 登录即可，始终显示 |
| 数据统计 | `/analytics` | 登录即可，始终显示 |
| 系统管理分组 | `/system/*` | 分组始终显示（包含登录即可的 API 密钥/审计日志/告警规则/系统配置） |
| 用户管理 | `/system/users` | `user:list` |
| 角色管理 | `/system/roles` | `role:list` |
| 权限管理 | `/system/permissions` | `permission:list` |
| API密钥、审计日志、告警规则、系统配置 | `/system/api-keys` 等 | 登录即可，始终显示 |
| 个人中心/个人设置 | `/profile`、`/settings` | 登录即可，始终显示（用户区菜单） |

隐藏策略：无权限菜单项不渲染（不是置灰）。系统管理分组及其 4 项登录即可菜单（API密钥、审计日志、告警规则、系统配置）始终显示，仅用户管理、角色管理、权限管理 3 项按权限过滤；节点访问仍由路由守卫兜底。

菜单点击落点（按 platform-plan 2.5 统一约定）："模型管理"菜单在有 `model:list` 时跳转 `/models`；否则在仅有 `provider:list` 时跳转 `/models/providers`；两者皆无则菜单不显示。

### 2.5 路由权限守卫设计

| 路由 | 所需权限 |
|---|---|
| `/login` | 无需登录（公开） |
| `/`、`/profile`、`/settings` | 登录即可 |
| `/agents`、`/agents/:id`、`/agents/:id/versions`、`/agents/:id/monitor`、`/agents/:id/test` | `agent:list` |
| `/agents/create` | `agent:create` |
| `/agents/:id/edit` | `agent:update` |
| `/models`、`/models/:id/test` | `model:list` |
| `/models/providers` | `provider:list` |
| `/models/create` | `model:create` |
| `/models/:id/edit` | `model:update` |
| `/prompts`、`/prompts/:id/versions` | `prompt:list` |
| `/prompts/create` | `prompt:create` |
| `/prompts/:id/edit` | `prompt:update` |
| `/knowledge`、`/knowledge/:id`、`/knowledge/:id/documents`、`/knowledge/:id/segments` | `knowledge:list` |
| `/knowledge/create` | `knowledge:create` |
| `/knowledge/:id/test` | `knowledge:test` |
| `/tools`、`/tools/:id` | `tool:list` |
| `/tools/create` | `tool:create` |
| `/system/users` | `user:list` |
| `/system/roles` | `role:list` |
| `/system/permissions` | `permission:list` |
| `/conversations`、`/conversations/:id`、`/analytics/*`、`/system/api-keys`、`/system/audit`、`/system/alerts`、`/system/settings` | 登录即可 |
| 其他未匹配路由 | 登录即可（保持现有"页面开发中"兜底） |

守卫行为：

1. 未登录访问任何受保护路由 → `AuthGuard` 跳 `/login`（保留 `from` 信息）。
2. 已登录、权限加载中 → 应用布局内加载占位。
3. 已登录但缺少所需权限（包括直接输入 URL）→ 停留在 `DashboardLayout` 内渲染"无权限访问"页：展示缺少的权限编码、说明文字、"返回工作台"按钮；**不跳转登录页**。
4. 已登录但 `/users/me` 失败为业务 401 → 按 FR-A5 清除 token 跳登录页。

### 2.6 按钮级权限约定

- 业务页面使用 `hasPermission(code)` 或统一权限包装组件控制写操作入口：无权限时不渲染（不是禁用）。
- 按钮与权限编码对应关系严格遵循 PRD 4.2.3 接口权限矩阵：新增=`<资源>:create`、编辑/启用/禁用/配置=`<资源>:update`（Provider 连接测试=`provider:test`）、删除=`<资源>:delete`、分配角色=`user:assign`、分配权限=`role:assign`、发布/回滚=`prompt:publish` 或 `agent:publish`、启动/停止=`agent:operate`、上传/重试=`knowledge:upload`、检索测试/工具测试/供应商测试分别对应 `knowledge:test`/`tool:test`/`provider:test`。
- 后端返回业务 403（例如权限刚被收回）时，页面展示错误提示，不登出、不白屏。

### 2.7 登录与修改密码前端流程

| 流程 | 设计 |
|---|---|
| 登录 | 保持一期：加载验证码 → 提交用户名/密码/验证码 → 成功后保存 token → 拉取 `/users/me` → 进入原目标路由或 `/` |
| 登录后拉取权限失败 | 按 PRD FR-C1：任何失败（含业务 401 与网络/其他错误）→ 清 token 回登录页并提示；不渲染主界面；用户重新登录后再拉取 |
| 修改密码入口 | 个人中心（`/profile`）与个人设置（`/settings`）提供"修改密码"入口/表单 |
| 修改密码提交 | 调用 `PUT /api/v1/users/me/password`（仅真实模式；Mock 保持占位或隐藏，不作为验收项） |
| 修改成功 | 清除本地 token 与用户缓存 → 跳转 `/login` 并提示"密码已修改，请重新登录" |
| 修改失败 | 展示后端业务提示（原密码错误、新密码长度不合法、新旧密码相同等） |
| 校验 | 前端做基本校验（必填、6–32 位、两次输入一致、新旧不同）；最终以后端校验为准 |

### 2.8 退出登录

保持现状：前端清除本地 token；不调用服务端登出接口；退出后跳转 `/login`。

---

## 3. UI 设计（静态原型）

### 3.1 原型交付约定

- 使用原型设计工具产出静态 HTML + CSS + JavaScript 页面，存放 `docs/ui/`，延续 `docs/ui/v1_dashboard.html` 的布局与视觉令牌（侧栏深色 `#0F172A`、主色 `#2563EB`、背景 `#F1F5F9`、卡片 `#FFFFFF`、边框 `#E2E8F0`）。
- 本模块负责以下公共原型页面；业务页面原型见各模块计划书。

### 3.2 公共原型页面清单

| 原型文件（规划） | 页面 | 主要内容 |
|---|---|---|
| `docs/ui/v10_login.html` | 登录页 | 品牌区、用户名/密码/验证码输入、验证码图片区（点击刷新、加载旋转态）、错误提示、登录按钮加载态 |
| `docs/ui/v11_no_permission.html` | 无权限访问页 | 布局内居中卡片：锁图标、标题"无权限访问"、缺失权限编码说明、返回工作台按钮 |
| `docs/ui/v12_profile_password.html` | 个人中心/设置-修改密码 | 原密码、新密码、确认新密码输入；长度与一致性提示；提交/取消；成功提示 |
| 现有 `v1`–`v9` 原型补充态 | 各业务页 | 补充 `operator` 只读视角（写按钮隐藏）、系统管理子菜单按权限隐藏、403 Toast 提示态 |

### 3.3 关键页面布局说明

#### 3.3.1 登录页（`/login`）

```text
┌──────────────────────────────────────────────┐
│              [Logo] 辰光 Agent                │
│           企业级智能Agent管理平台               │
│  ┌────────────────────────────────────────┐  │
│  │ 登录                                    │  │
│  │ 用户名  [ 请输入用户名               ]  │  │
│  │ 密码    [ 请输入密码                 ]  │  │
│  │ 验证码  [ 请输入验证码       ][ 图片 ] [⟳]│  │
│  │          点击验证码图片可刷新            │  │
│  │ [错误提示条（条件显示）]                 │  │
│  │ [              登 录               ]    │  │
│  └────────────────────────────────────────┘  │
│        © 辰光 Agent. All rights reserved.     │
└──────────────────────────────────────────────┘
```

- 状态：验证码加载中显示旋转图标；验证码获取失败显示占位与刷新按钮；登录中禁用输入并显示"登录中..."。
- 登录成功后不在登录页展示权限，直接进入受保护区域并显示全局权限加载占位。

#### 3.3.2 无权限访问页（布局内）

```text
侧栏（按权限过滤） │ 面包屑：首页 / 当前路径
                   ├─────────────────────────────────┐
                   │      ┌────────────────────────┐ │
                   │      │        🔒 锁图标        │ │
                   │      │      无权限访问          │ │
                   │      │ 您缺少访问该页面所需权限  │ │
                   │      │ 所需权限：user:list      │ │
                   │      │   [ 返回工作台 ]         │ │
                   │      └────────────────────────┘ │
                   └─────────────────────────────────┘
```

#### 3.3.3 修改密码（个人中心/设置内区块）

```text
┌─ 修改密码 ──────────────────────────────┐
│ 原密码      [ ********              ]   │
│ 新密码      [ ********              ]   │
│ 确认新密码  [ ********              ]   │
│ 提示：6–32 位，不能与原密码相同           │
│ [错误提示条（条件显示）]                  │
│                         [取消] [保存修改]│
└─────────────────────────────────────────┘
```

### 3.4 交互与状态规范

| 场景 | 交互 |
|---|---|
| 侧栏当前项 | 高亮主色背景 + 左侧指示条；无权限项不渲染 |
| 菜单分组 | 系统管理分组点击展开/收起；子项按权限过滤后渲染 |
| 权限加载 | 全局骨架/加载占位，禁止先渲染菜单再闪烁隐藏 |
| 403 提示 | Toast/顶部提示，文字取后端 `message`，停留数秒可手动关闭 |
| 401 失效 | 清除 token 后跳 `/login`，可附带"登录已失效，请重新登录"提示 |
| 表单校验 | 失焦与提交时校验；错误文字紧邻输入框，红色提示 |
| 可访问性 | 对比度 ≥ 4.5:1；按钮/输入框具备可读标签；支持键盘操作与焦点可见 |
| 响应式 | 仅 PC 桌面布局；最小宽度 1280px；不设计移动端断点 |

---

## 4. 数据库设计

### 4.1 说明

前端公共壳**不拥有独立数据表**，不新增数据库表或字段。其权限数据全部来自后端 `GET /api/v1/users/me`，底层数据表为 `users`、`roles`、`permissions`、`user_roles`、`role_permissions`（详见 `platform-plan.md` 与 user/role/permission 模块计划书）。

### 4.2 概念模型（前端权限上下文与后端实体关系）

```mermaid
classDiagram
    class PermissionContext {
      +UserInfo user
      +RoleBrief[] roles
      +string[] permissions
      +bool loading
      +string error
      +hasPermission(code) bool
    }
    class UserInfo {
      +int id
      +string username
      +string email
      +bool is_active
      +bool is_superuser
    }
    class RoleBrief {
      +int id
      +string code
      +string name
    }
    PermissionContext "1" --> "1" UserInfo : 当前用户
    PermissionContext "1" --> "*" RoleBrief : 角色摘要
    PermissionContext "1" --> "*" string : 权限编码集合
    note "数据来自 GET /users/me，逻辑对应后端 User M:N Role M:N Permission"
```

### 4.3 物理模型（相关既有表与 ER 关系）

```mermaid
erDiagram
    USERS ||--o{ USER_ROLES : "拥有"
    ROLES ||--o{ USER_ROLES : "被授予"
    ROLES ||--o{ ROLE_PERMISSIONS : "包含"
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : "被引用"
    USERS {
      bigint id PK
      varchar username UK
      varchar email UK
      boolean is_active
      boolean is_superuser
      int token_version "V2新增：凭据版本，默认 0"
    }
    ROLES {
      bigint id PK
      varchar code UK
      varchar name
    }
    PERMISSIONS {
      bigint id PK
      varchar code UK
      varchar name
    }
    USER_ROLES {
      bigint user_id PK,FK
      bigint role_id PK,FK
    }
    ROLE_PERMISSIONS {
      bigint role_id PK,FK
      bigint permission_id PK,FK
    }
```

- 前端只消费 `/users/me` 的聚合结果，不直接操作数据表。
- `permissions` 数组需去重；`is_superuser=true` 时后端返回 permissions 表的全部权限编码（种子基线环境恰为 44 项，若新增自定义权限会随之增加）。

---

## 5. 实施任务拆解

| 编号 | 任务 | 产出 | 依赖 |
|---|---|---|---|
| FE-01 | 权限上下文设计评审 | PermissionProvider/usePermission 状态与 Props 约定、加载/失败（统一按 FR-C1 清 token 跳登录）流程 | platform-plan P-04 |
| FE-02 | 权限 Hook 与守卫约定 | `hasPermission` 判断函数、路由级守卫 Props 约定、无权限页组件规格 | FE-01 |
| FE-03 | API 客户端错误分流设计 | `handleResponse` 业务 code 401/403 处理规则、登录接口隔离方案、Toast 接入点 | platform-plan P-08 |
| FE-04 | 菜单权限过滤设计 | 菜单项-权限映射表、系统管理子项过滤规则、无权限态原型 | FE-02 |
| FE-05 | 路由权限映射落地清单 | App 路由与权限编码对照表（覆盖 FR-C3 全部路由） | FE-02 |
| FE-06 | 登录后权限拉取流程 | 登录成功→拉取 `/users/me`→进入页面的时序说明；失败/401 处理 | FE-01, FE-03 |
| FE-07 | 修改密码前端流程 | 个人中心/设置入口与表单校验规则、成功清 token 跳登录、错误提示 | user-plan FR-A4 |
| FE-08 | 页面按钮权限接入清单 | 各模块页面按钮-权限编码映射（见各模块计划书） | FE-02 |
| FE-09 | 静态原型设计交付 | `v10_login.html`、`v11_no_permission.html`、`v12_profile_password.html` 等静态原型（实现阶段产出） | 无 |
| FE-10 | 构建与回归验证 | `npm run build`、`npm run lint`、operator/admin 视角走查 | FE-01~FE-08 |
| FE-11 | 跨权限降级与菜单落点实现清单 | 按 platform-plan 2.5 实现各缺权限提示、模型管理菜单落点（`/models` 或 `/models/providers`）与专项用例 6/6-1 | FE-02, FE-04 |

---

## 6. 测试与验收

| 验收编号 | 验证要点 | 验证方式 |
|---|---|---|
| AC-10 | `operator` 登录后可见各模块菜单与系统管理只读菜单，但看不到新建/编辑/删除/分配/发布/启动/停止/测试等操作入口；缺少 `user:list` 的用户看不到"用户管理"菜单；直接访问 `/system/users` 显示无权限提示页。**口径说明**：AC-10 中的"测试等操作入口"指受 `provider:test`、`tool:test`、`knowledge:test` 控制的写操作型测试按钮；`/models/:id/test`、`/agents/:id/test` 为 FR-C3 定义的只读测试页面，由 `model:list`/`agent:list` 控制，`operator` 可见 | 真实后端模式手工/自动化走查 |
| AC-11 | token 过期/失效收到业务 `code=401` 后清除 token 并跳转 `/login`；收到业务 `code=403` 时仅提示错误，不跳转登录页 | 接口模拟 + 页面验证 |
| AC-03（前端消费） | `/users/me` 返回 `roles` 与 `permissions` 被正确解析；超管与普通用户权限展示一致 | 接口联调 |
| AC-04（前端） | 修改密码成功后清除本地 token 并跳转登录页；失败提示可读 | 页面验证 |
| AC-14 | `npm run build` 通过、`npm run lint` 通过；登录/系统管理/业务页面回归不回退 | CI/本地构建 |

前端专项用例：

1. 未登录访问 `/agents` → 跳 `/login`。
1-1. 已登录但 `/users/me` 请求失败（网络错误或业务 401）→ 清除 token 跳 `/login` 并提示，不渲染主界面。
2. 登录后刷新 `/system/roles` → 首屏等待 `/users/me` 完成后才渲染菜单与页面，无闪烁。
3. `operator` 访问 `/system/users` → 显示无权限页（含 `user:list` 说明和返回工作台按钮），仍在应用布局内。
4. 构造业务 403 响应（权限被收回后触发写操作）→ 仅 Toast 错误，不登出、不白屏。
5. 构造业务 401 响应（改密后旧 token）→ 清除 token 跳 `/login`。
6. 仅有 `provider:list` 的用户：看到"模型管理"菜单，点击跳转 `/models/providers` 并可正常访问；直接访问 `/models` 显示无权限访问页（layout 内、不跳登录页）。
6-1. 跨模块权限降级：仅有写权限缺少附加读取权限时（如仅 `user:assign` 无 `role:list`、仅 `role:assign` 无 `permission:list`、仅 `model:create` 无 `provider:list`、仅 `agent:create` 无 `model:list`/`knowledge:list`/`tool:list`、仅 `knowledge:test` 无 `knowledge:list`），按 platform-plan 2.5 显示明确缺失编码提示，不白屏、不跳登录、不出现可点击后静默失败的死入口。
7. Mock 模式（`VITE_USE_MOCK` 未设为 `false`）行为与一期一致。

---

## 7. 风险与注意事项

| 风险 | 缓解 |
|---|---|
| 首屏先渲染菜单后拉取权限导致闪烁 | PermissionProvider 加载完成前渲染占位，不渲染布局内容 |
| 登录接口或验证码接口被 401 逻辑误拦截跳转 | 登录/验证码请求使用独立请求路径，不套用带跳转的 `apiClient` 逻辑 |
| `apiClient` 只处理 HTTP 401 未处理业务 code | 统一在响应体解析处分支处理业务 401/403 |
| 仅前端隐藏按钮但后端未校验 | 后端按权限矩阵强制校验（见各后端模块计划书）；前端仅体验层控制 |
| Mock 模式无权限数据导致崩溃 | Mock 模式显式跳过 V2 权限控制，仅真实模式启用 |
| 路由遗漏权限映射 | 按 FR-C3 路由权限表逐条对照并补充测试；新增路由必须同步更新映射 |

---

## 8. 交付物清单

- 本次交付为计划文档，不包含实现代码或原型 HTML 文件
- 本文档：`docs/design/plans/frontend-shell-plan.md`
- 实现阶段产出：权限上下文、API 客户端错误分流、菜单/路由/按钮权限接入、修改密码入口、公共静态原型页面（`docs/ui/v10_login.html`、`v11_no_permission.html`、`v12_profile_password.html`）
- 测试：对应 AC-10、AC-11、AC-14 及前端专项用例
