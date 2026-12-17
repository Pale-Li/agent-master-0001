# 平台公共底座实施计划书（platform-plan）

> 文档版本：V1.0　编写日期：2026-12-17　依据：`docs/prd/PROJECT_SPEC_V2.md`（FR-A、FR-B、第 5/6/7 章）
> 适用仓库：chenguang-agent-platform（`src/` 后端、`app/` 前端、根目录引导脚本）
> 定位：本计划书是 V2 各模块计划书的公共底座与索引，定义全局架构、权限常量单一事实来源、统一错误响应、数据库总体概念/物理模型、种子与存量升级策略、日志安全与验收测试约定。各业务模块在此基础上独立实施。

---

## 1. 模块定位与范围

### 1.1 模块职责

平台公共底座负责 V2 "认证补强 + 授权落地" 所需的跨模块能力：

1. 配置化 JWT（密钥/算法/有效期，生产环境禁用默认密钥）。
2. 权限编码常量集中定义（44 项，单一事实来源，避免散落魔法字符串）。
3. 通用授权依赖 `require_permission(code)` 与统一 401/403 业务错误。
4. 登录态校验增强（`sub` + `is_active` + 凭据版本 `token_version` 校验）。
5. 日志脱敏规范（不输出明文 token、密码、验证码）。
6. 种子数据与存量数据库的幂等增量升级机制（`init_data.py` + `bootstrap_db.py` / `start.bat` 触发）。
7. 数据库总体模型（概念模型类图 + 物理模型 ER 图）与迁移要求。
8. 全局自动化测试约定（权限矩阵覆盖测试、回归测试、前端构建校验）。

### 1.2 不在本模块范围

- 各业务模块具体接口实现与页面实现（见对应 `<module>-plan.md`）。
- 数据权限/行级权限、刷新令牌、SSO、第三方登录、多因素认证。
- 对话日志、数据统计、API 密钥、审计日志、告警规则、系统配置等无后端模块页面的权限接入。
- 智能助手（三期预留，本期不定义）。
- 前端 Mock 模式下的权限控制（保持现状）。
- 静态 HTML/CSS/JS 原型页面本身不在本次文档交付范围：本次只交付计划书；原型页面（`docs/ui/v10_*.html` 等及 v1–v9 权限态修订）随实现阶段按各计划书原型清单产出，验收项见第 6 章 UI 原型检查。

### 1.3 架构约束（已确定）

| 层次 | 技术选型 | 约束 |
|---|---|---|
| 前端 | React 19 + TypeScript + Vite（PC Web） | 仅 PC 浏览器；不做鸿蒙/Android/iOS 原生、不做微信小程序；前后端分离 |
| 后端 | Python + FastAPI + SQLAlchemy 2.0（异步）+ Pydantic v2 | 独立后端服务（与前端分离部署，非单体应用），路由统一 `/api/v1` 前缀；本地免 Docker（SQLite + fakeredis，MinIO 可选） |
| 数据库 | 本地 `sqlite+aiosqlite:///./chenguang.db`；可选 MySQL 8.4 | Alembic 迁移；`env.py` 复用 `settings.DATABASE_URL` |
| 缓存 | Redis / fakeredis | 验证码存储与过期控制 |
| 对象存储 | MinIO（可选） | 知识库文档存储；本地未启用时快速失败不阻塞启动 |
| 原型设计 | HTML + CSS + JavaScript 静态原型（原型设计工具产出） | 原型页面统一存放 `docs/ui/`（延续 v1–v9 风格体系）；原型仅作设计交付，不参与生产构建 |

---

## 2. 架构设计

### 2.1 总体架构（前后端分离）

```text
PC 浏览器（React + TS + Vite，端口 5173）
        │  HTTP/JSON  Authorization: Bearer <JWT>
        │  统一响应外层 {code, message, data}
        ▼
FastAPI 应用（端口 8080，/api/v1 前缀）
  ├─ Middleware：CORS（localhost:5173）、LoggingMiddleware（脱敏）
  ├─ 路由模块：auth / captcha / user / role / permission /
  │           provider / model / prompt / knowledge / tool / agent
  ├─ 公共依赖：get_db、get_current_user、require_permission(code)、PageParams
  ├─ 业务分层：api → service → repository → ORM(model)
  └─ 基础设施：SQLite/MySQL（SQLAlchemy async）、fakeredis/Redis、MinIO(可选)
```

### 2.2 公共底座关键设计

| 编号 | 设计项 | 方案要点 | 关联需求 |
|---|---|---|---|
| P-01 | JWT 配置化 | `Settings` 新增 `JWT_SECRET_KEY`、`JWT_ALGORITHM`（默认 HS256）、`JWT_EXPIRE_MINUTES`（默认 30）；`jwt_utils.py` 移除密钥/算法/有效期字面量，改为读取 `get_settings()`；`.env.example` 提供占位值，`.env` 同步更新且不提交生产密钥 | FR-A2, AC-12 |
| P-02 | 生产默认密钥校验 | 应用启动（lifespan/factory）时若 `APP_ENV` 为生产环境且 `JWT_SECRET_KEY` 为空或等于开发默认值，则明确报错并拒绝启动 | FR-A2, AC-12 |
| P-03 | 权限常量单一事实来源 | 新增集中权限定义模块（常量/枚举 + 44 项清单与展示名称），各接口 `require_permission` 与 `init_data.py` 均引用该定义；禁止接口声明权限清单外的编码 | FR-B1, FR-B4, AC-08 |
| P-04 | 授权依赖 `require_permission` | 依赖基于 `get_current_user` 解析当前登录用户并返回该 `User` 对象；未登录/失效返回 `code=401`；`is_superuser=true` 放行；否则取用户所有角色权限编码并集精确匹配，不匹配返回 `code=403, message="无操作权限"`；每次请求从数据库加载，权限变更实时生效。路由需要当前用户时直接声明 `current_user: User = Depends(require_permission("..."))`，或组合 `Depends(get_current_user)`（FastAPI 依赖缓存保证同一请求只查询一次），用于记录 `uploaded_by`/`created_by` 等 | FR-B2, AC-05/06/07 |
| P-05 | 默认拒绝与路由归类 | 除 `/health`、`GET/POST /captcha`、`POST /auth/login` 及非生产文档路由外，所有路由必须显式声明 `require_permission` 或属于"登录即可"（`/users/me`、`PUT /users/me/password`）；通过自动化测试强制校验。**生产环境文档路由关闭**：当 `APP_ENV` 判定为生产（`prod`/`production`）时，创建 FastAPI 应用需将 `docs_url`、`redoc_url`、`openapi_url` 置为 `None`（或等价鉴权保护）；非生产环境保持默认开启 | FR-A6, FR-B2, AC-01/AC-08/AC-12 |
| P-06 | 登录态校验增强 | `get_current_user` 校验：token 可解码且未过期、`sub` 用户存在、`is_active=true`、JWT 载荷 `tv` 与用户 `token_version` 相等；任一失败统一 `code=401` | FR-A5, AC-04 |
| P-07 | 改密令牌失效（凭据版本） | `users` 表新增 `token_version`（整数，非空，默认 0）；登录签发 JWT 时写入载荷 `tv = user.token_version`；修改密码时在同一事务内 `token_version += 1`；登录态校验 `payload.tv == user.token_version`，不等即旧 token 失效返回 `code=401`。该机制与时间精度无关，同一秒内改密场景确定生效 | FR-A4, FR-A5, 5.1 |
| P-08 | 统一错误响应 | 保持 `BizException` → HTTP 200 + `{code, message, data:null}`；未登录 `401`、无权限 `403`、参数错误 `400`；新增错误码常量集中管理。`OAuth2PasswordBearer` 需设置 `auto_error=False`，缺少 `Authorization` 头或 token 为空时由 `get_current_user` 抛出 `BizException(code=401)`，不得让 FastAPI 默认返回 HTTP 401 `{"detail":"Not authenticated"}`；可辅以 HTTPException 处理器兜底将 401/403 转为统一业务外层，确保匿名访问全部受保护接口符合 AC-01 | FR-B6, FR-A6, AC-01/AC-11, D7 |
| P-09 | 日志脱敏 | 清理 `auth/service.py`、`deps.py`、`jwt_utils.py`、`captcha/service.py` 中打印 token、密码、验证码明文的 `print`/`logger` 调试输出；错误日志不得回显完整 token | FR-A6, AC-12 |
| P-10 | 种子与升级幂等 | 改造 `init_data.py`：不再因 `users` 表非空直接整体跳过，拆分为"基础 RBAC 增量升级"与"业务演示数据仅在空库初始化"两部分；升级清理 6 项废弃内置权限并解除关联，保留自定义权限与存量用户。**一次性 V2 RBAC 升级以平台元数据表 `system_meta` 的 `rbac_seed_version = "2"` 为闸门**：标记缺失或 < "2" 时执行升级（补齐 44 项权限、清理废弃编码、补齐 `admin`/`operator` 角色与默认权限、创建 `operator/123456`），成功后写入 "2"；标记 >= "2" 时跳过全部授予/清理/账号补齐动作，不重新授予管理员已移除的权限、不重建已删除的 `operator` 角色/演示账号。重复执行不产生重复数据、不报错 | 5.2, PRD 第 9 章第 4 条, AC-09 |
| P-11 | 引导流程整合 | `bootstrap_db.py` 四路径统一纳入 V2（详见 4.4）：空库初始化 V2 数据；缺迁移版本表的存量库不得直接 `stamp head`，需先完成结构迁移对齐 V2 再执行增量种子升级；正常升级分支即使已到 head 也必须执行幂等 RBAC 增量升级；迁移失败备份重建保持现有逻辑；`start.bat` 保持 GBK + CRLF；不要求用户手工清库 | 5.2 |
| P-12 | 数据库迁移 | 同一次 V2 Alembic 迁移中：`users` 新增 `token_version` 列（Integer，NOT NULL，server_default `0`），并新建平台元数据表 `system_meta`（`key` 主键、`value`、`created_at`、`updated_at`，本计划定为升级标记载体）；`alembic/env.py` 确保导入全部 ORM 模型（含 user/role/permission/system_meta 等），迁移可重复、对存量数据安全 | 5.1, 5.2 |
| P-13 | SQLite 外键约束启用 | SQLite 默认不启用外键，现有引擎未执行 `PRAGMA foreign_keys=ON`，`ON DELETE CASCADE/SET NULL` 在本地 SQLite 及 SQLite 测试中不生效。需为 SQLite 引擎注册连接事件执行 `PRAGMA foreign_keys=ON`（或在服务层显式清理关联行），并在测试中验证级联删除/置空/关联解除结果 | 兼容性, AC-14 |

### 2.3 权限编码总表（44 项，单一事实来源）

| 资源 | 权限编码清单 |
|---|---|
| user | `user:list`、`user:create`、`user:assign`、`user:delete` |
| role | `role:list`、`role:create`、`role:update`、`role:delete`、`role:assign` |
| permission | `permission:list`、`permission:create`、`permission:update`、`permission:delete` |
| provider | `provider:list`、`provider:create`、`provider:update`、`provider:delete`、`provider:test` |
| model | `model:list`、`model:create`、`model:update`、`model:delete` |
| prompt | `prompt:list`、`prompt:create`、`prompt:update`、`prompt:delete`、`prompt:publish` |
| knowledge | `knowledge:list`、`knowledge:create`、`knowledge:update`、`knowledge:delete`、`knowledge:upload`、`knowledge:test` |
| tool | `tool:list`、`tool:create`、`tool:update`、`tool:delete`、`tool:test` |
| agent | `agent:list`、`agent:create`、`agent:update`、`agent:delete`、`agent:publish`、`agent:operate` |

废弃并清理的 6 项内置编码：`user:update`、`agent:*`、`model:*`、`prompt:*`、`knowledge:*`、`tool:*`（仅清理这 6 项内置编码；权限管理页创建的自定义权限不得删除）。

### 2.4 前端公共底座（由 frontend-shell-plan 承接）

- 统一权限上下文：登录成功/受保护页面首次加载/刷新时调用 `GET /users/me`，提供 `hasPermission(code)`（`is_superuser || permissions.includes(code)`）。
- `apiClient` 按业务 `code` 分流：`401` 清 token 跳 `/login`；`403` 仅提示错误，不清 token、不跳登录。
- 菜单/路由/按钮三级权限控制；无权限页面与 403 提示。

### 2.5 跨模块权限组合与降级约定

权限矩阵按接口最小权限定义，但部分页面/弹窗需要多个模块的读取接口。为避免"有写权限却打不开表单"，统一约定：

| 场景 | 依赖的附加读取权限 | 约定 |
|---|---|---|
| 用户分配角色弹窗（`PUT /users/{id}/roles`） | `role:list` | 建议 `user:assign` 配套授予 `role:list`；缺少时弹窗展示明确无权加载角色列表的提示（含缺失编码），不白屏 |
| 角色分配权限弹窗（`PUT /roles/{id}/permissions`） | `permission:list` | 建议 `role:assign` 配套授予 `permission:list`；降级同上 |
| 模型创建/编辑表单（供应商下拉） | `provider:list` | 建议 `model:create`/`model:update` 配套授予 `provider:list`；缺少时下拉空态并提示缺失权限，不崩溃 |
| Agent 创建/编辑表单（模型/知识库/工具选择） | `model:list`、`knowledge:list`、`tool:list` | 建议 `agent:create`/`agent:update` 配套授予对应只读权限；缺少某项时该选择器空态提示缺失编码，不影响保存其余字段 |
| 知识库检索测试页（`/knowledge/:id/test`） | `knowledge:list` | 建议 `knowledge:test` 配套授予 `knowledge:list`；缺少详情数据时页面提示缺失权限，不白屏 |
| 仅 `provider:list` 用户点击"模型管理"菜单 | — | 菜单点击落点确定：有 `model:list` 时跳 `/models`；否则有 `provider:list` 时跳 `/models/providers`；两者皆无则菜单不显示 |
| 系统管理分组 | — | 分组始终显示；仅用户管理/角色管理/权限管理 3 项按权限隐藏，API密钥/审计日志/告警规则/系统配置登录即可显示 |

说明："配套授予"是管理员授权时的建议组合，不改变各接口的最小权限校验（后端仍严格按权限矩阵校验）；前端在缺少读取权限时必须给出可读提示而非静默失败。各模块计划书与测试用例按本约定执行。

---

## 3. UI 设计（公共原型规范）

### 3.1 原型设计工具与交付形式

- 使用原型设计工具（Figma/Axure 或等效工具导出，或直接产出静态页均可）设计静态页面：**HTML + CSS + JavaScript**（无构建依赖，浏览器可直接打开）。
- **视觉唯一事实来源**：现有 `docs/ui/v1_dashboard.html`–`v9_system.html` 中的 CSS 变量与组件样式（侧栏 `#0F172A`、主色 `#2563EB`、背景 `#F1F5F9` 等）；`docs/design/ui/ChenguangAgentDesign.md` 为早期设计说明（配色 `#2C3E50/#EFA47F` 等仅作历史参考），不作为本期视觉验收依据。
- V2 新增/修订原型统一放在 `docs/ui/`，与现有命名风格一致（如 `v10_*.html`、`v11_*.html`）。
- 本期不改动移动端/小程序原型（无此端规划）。
- 交付边界：本次任务只编写计划文档，不在本次创建原型 HTML 文件；实现阶段按本计划与各模块原型清单产出。

### 3.2 全局原型页面清单（公共部分）

| 原型文件（规划） | 页面 | 主要内容 |
|---|---|---|
| `docs/ui/v10_login.html`（新增/修订） | 登录页 | 用户名/密码/验证码输入、验证码图片点击刷新、错误提示；保持一期布局 |
| `docs/ui/v11_no_permission.html`（新增） | 无权限访问页 | 应用布局内展示缺权限说明、返回工作台按钮 |
| `docs/ui/v12_profile_password.html`（新增） | 个人中心/设置-修改密码 | 原密码、新密码（6–32 位）、确认新密码、校验提示、成功跳登录 |
| 现有 `v1_dashboard.html`–`v9_system.html` | 各业务模块页面 | 补充权限态：只读角色隐藏写操作入口、菜单隐藏、403 提示态 |

### 3.3 视觉与交互规范

| 项 | 规范 |
|---|---|
| 色彩 | 沿用原型体系：侧栏深色 `#0F172A`、主色 `#2563EB`、背景 `#F1F5F9`、成功 `#10B981`、警告 `#F59E0B`、危险 `#EF4444` |
| 布局 | 左侧固定 240px 侧栏 + 顶部 56px 面包屑栏 + 主内容区；仅桌面端（最小宽度建议 1280px） |
| 组件 | 搜索栏、数据表格（固定表头、分页）、状态徽标、卡片、弹窗表单、确认弹窗、Toast |
| 权限态 | 无权限菜单项直接隐藏；无权限操作按钮不渲染；直接访问受限路由显示"无权限访问"页；收到业务 403 使用顶部/Toast 错误提示 |
| 无障碍 | 对比度 ≥ 4.5:1；表单错误与输入框关联；支持 `prefers-reduced-motion` |

### 3.4 原型验收检查清单（实现阶段）

| 编号 | 检查项 |
|---|---|
| UI-01 | 页面清单完整：公共原型（登录、无权限页、修改密码）与各模块计划书第 3 章列出的页面/Dialog/状态均有对应原型或沿用 v1–v9 并补齐权限态 |
| UI-02 | 状态覆盖：每个列表页具备加载态、空态、错误态、分页；每个表单具备校验错误态与提交中禁用态；弹窗具备关闭/取消/确认态 |
| UI-03 | 权限态覆盖：超管/`operator` 只读/无权限用户三种视角；无权限菜单项隐藏、无权限操作按钮不渲染、无权限路由显示无权限页、403 提示不登出；跨模块缺权限降级提示符合 platform-plan 2.5 |
| UI-04 | 视觉一致性：设计令牌取自 v1–v9 原型（`#0F172A`/`#2563EB`/`#F1F5F9` 等）；仅 PC 布局（最小宽度 1280px），无移动端/小程序设计 |
| UI-05 | 交互可演示：纯静态 HTML/CSS/JS 可直接在浏览器打开并演示关键交互（菜单筛选、弹窗开关、权限显隐、错误提示） |
| UI-06 | 与接口契约一致：页面字段、按钮操作与 PRD 4.2.3 权限矩阵及模块计划书的路由/按钮权限映射无矛盾 |

---

## 4. 数据库设计

### 4.1 概念模型（全局类图）

```mermaid
classDiagram
    class User {
      +int id
      +string username
      +string email
      +string hashed_password
      +bool is_active
      +bool is_superuser
      +datetime last_login
      +int token_version
    }
    class Role {
      +int id
      +string code
      +string name
      +string description
    }
    class Permission {
      +int id
      +string code
      +string name
      +string description
    }
    class SystemMeta {
      +string key
      +string value
    }
    class ModelProvider {
      +int id
      +string name
      +string type
      +string status
      +string endpoint
      +string api_key
    }
    class LLMModel {
      +int id
      +string name
      +string model_id
    }
    class Prompt {
      +int id
      +string name
      +string content
      +string version
      +string status
    }
    class PromptVersion {
      +int id
      +string version
      +bool is_current
    }
    class KnowledgeBase {
      +int id
      +string name
      +string status
    }
    class Document {
      +int id
      +string file_name
      +string status
    }
    class Segment {
      +int id
      +int position
      +string content
    }
    class Tool {
      +int id
      +string name
      +string type
      +string status
    }
    class Agent {
      +int id
      +string name
      +string status
      +string version
    }
    class AgentVersion {
      +int id
      +string version
      +bool is_current
    }

    User "1" -- "*" Role : 拥有(user_roles)
    Role "1" -- "*" Permission : 授予(role_permissions)
    ModelProvider "1" -- "*" LLMModel : 提供
    Prompt "1" -- "*" PromptVersion : 版本
    KnowledgeBase "1" -- "*" Document : 包含
    Document "1" -- "*" Segment : 分段
    LLMModel "0..1" -- "*" Agent : 绑定(model_id SET NULL)
    Agent "1" -- "*" AgentVersion : 版本
    Agent ..> Tool : 配置引用(toolIds JSON，逻辑关联)
    Agent ..> KnowledgeBase : 配置引用(knowledgeBaseIds JSON，逻辑关联)
```

### 4.2 物理模型（全局 ER 图）

```mermaid
erDiagram
    USERS ||--o{ USER_ROLES : "分配"
    ROLES ||--o{ USER_ROLES : "被分配"
    ROLES ||--o{ ROLE_PERMISSIONS : "拥有"
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : "被授予"
    MODEL_PROVIDERS ||--o{ MODELS : "1:N CASCADE"
    PROMPTS ||--o{ PROMPT_VERSIONS : "1:N CASCADE"
    KNOWLEDGE_BASES ||--o{ DOCUMENTS : "1:N CASCADE"
    DOCUMENTS ||--o{ SEGMENTS : "1:N CASCADE"
    KNOWLEDGE_BASES ||--o{ SEGMENTS : "1:N CASCADE"
    MODELS ||--o{ AGENTS : "1:N SET NULL"
    AGENTS ||--o{ AGENT_VERSIONS : "1:N CASCADE"

    USERS {
      bigint id PK
      varchar username UK
      varchar email UK
      varchar hashed_password
      boolean is_active
      boolean is_superuser
      datetime last_login
      int token_version "V2新增：凭据版本，非空，默认 0"
      datetime created_at
      datetime updated_at
    }
    ROLES {
      bigint id PK
      varchar code UK
      varchar name
      varchar description
      datetime created_at
      datetime updated_at
    }
    PERMISSIONS {
      bigint id PK
      varchar code UK
      varchar name
      varchar description
      datetime created_at
      datetime updated_at
    }
    USER_ROLES {
      bigint user_id PK,FK "CASCADE"
      bigint role_id PK,FK "CASCADE"
    }
    ROLE_PERMISSIONS {
      bigint role_id PK,FK "CASCADE"
      bigint permission_id PK,FK "CASCADE"
    }
    SYSTEM_META {
      varchar key PK "元数据键，如 rbac_seed_version"
      varchar value "元数据值，如 2"
      datetime created_at
      datetime updated_at
    }
    MODEL_PROVIDERS {
      bigint id PK
      varchar name
      varchar type
      varchar status
      varchar endpoint
      text api_key "可空"
      varchar description
      datetime created_at
      datetime updated_at
    }
    MODELS {
      bigint id PK
      varchar name
      varchar model_id UK
      bigint provider_id FK "CASCADE"
      varchar capabilities
      int context_length
      varchar status
      numeric input_price
      numeric output_price
      varchar currency
      boolean is_default
      text description
      datetime created_at
      datetime updated_at
    }
    PROMPTS {
      bigint id PK
      varchar name
      varchar description
      varchar category
      json tags
      text content
      json variables
      varchar version
      varchar status
      varchar created_by
      datetime created_at
      datetime updated_at
    }
    PROMPT_VERSIONS {
      bigint id PK
      bigint prompt_id FK "CASCADE"
      varchar version
      text content
      varchar changelog
      boolean is_current
      varchar published_by
      datetime published_at
      datetime created_at
      datetime updated_at
    }
    KNOWLEDGE_BASES {
      bigint id PK
      varchar name
      varchar description
      varchar status
      int document_count
      int segment_count
      varchar embedding_model
      varchar chunk_method
      int chunk_size
      int chunk_overlap
      varchar retrieval_strategy
      int top_k
      float similarity_threshold
      varchar created_by
      datetime created_at
      datetime updated_at
    }
    DOCUMENTS {
      bigint id PK
      bigint knowledge_base_id FK "CASCADE"
      varchar file_name
      varchar file_type
      varchar file_size
      varchar minio_path
      varchar status
      int segment_count
      int word_count
      text error_message
      varchar uploaded_by
      datetime processed_at
      datetime created_at
      datetime updated_at
    }
    SEGMENTS {
      bigint id PK
      bigint knowledge_base_id FK "CASCADE"
      bigint document_id FK "CASCADE"
      int position
      text content
      int word_count
      int token_count
      int hit_count
      datetime created_at
      datetime updated_at
    }
    TOOLS {
      bigint id PK
      varchar name UK
      text description
      varchar type
      varchar status
      json config
      json function_definition
      int call_count_7d
      numeric success_rate
      int avg_latency
      varchar created_by
      datetime created_at
      datetime updated_at
    }
    AGENTS {
      bigint id PK
      varchar name
      text description
      varchar type
      varchar status
      bigint model_id FK "SET NULL"
      json config
      numeric success_rate
      int call_count_7d
      varchar version
      varchar created_by
      datetime created_at
      datetime updated_at
    }
    AGENT_VERSIONS {
      bigint id PK
      bigint agent_id FK "CASCADE"
      varchar version
      json config
      varchar changelog
      boolean is_current
      varchar published_by
      datetime published_at
      datetime created_at
      datetime updated_at
    }
```

### 4.3 约束、索引与迁移要点

| 表 | 唯一约束/索引 | 外键行为 | 说明 |
|---|---|---|---|
| users | `username` UK、`email` UK；`token_version` INT NOT NULL DEFAULT 0 | — | V2 Alembic 新增列；存量行默认 0；改密时 +1；JWT 载荷 `tv` 校验 |
| system_meta | `key` 主键 | — | V2 Alembic 新增表；平台级键值元数据，存放 `rbac_seed_version` 一次性升级标记 |
| roles | `code` UK（不可修改） | — | `admin` 为内置角色 |
| permissions | `code` UK（创建后不可修改） | — | 编码格式 `资源:操作`，无通配 |
| user_roles | 复合主键 `(user_id, role_id)` | 两外键 `ON DELETE CASCADE` | 防重复关联 |
| role_permissions | 复合主键 `(role_id, permission_id)` | 两外键 `ON DELETE CASCADE` | 删除权限/角色自动解除 |
| model_providers → models | `models.model_id` UK；`provider_id` 一期无索引，**V2 不新增** | `ON DELETE CASCADE` | 删除供应商级联删除模型 |
| prompts → prompt_versions | `prompt_id` 一期无索引，**V2 不新增** | `ON DELETE CASCADE` | 版本按 id 倒序 |
| knowledge_bases → documents → segments | `knowledge_base_id`、`document_id` 一期无索引，**V2 不新增** | `ON DELETE CASCADE` | 级联删除文档/分段 |
| models → agents | — | `ON DELETE SET NULL` | 删除模型不删除 Agent |
| agents → agent_versions | `agent_id` 一期无索引，**V2 不新增** | `ON DELETE CASCADE` | 版本快照 |

> 索引口径（统一决策）：一期 ORM 中上述外键列均未声明 `index=True`，不得假设索引已存在；**V2 不新增这些外键索引**（保持 V2 迁移范围最小，仅新增 `users.token_version` 与 `system_meta`），后续按实际性能需求通过独立 Alembic 迁移补充。各模块计划书按本口径执行。

> 外键级联说明：上述 `ON DELETE CASCADE/SET NULL` 依赖数据库实际执行外键约束。SQLite 默认不启用外键，必须通过连接事件执行 `PRAGMA foreign_keys=ON`（见 P-13），并在自动化测试中覆盖删除角色/权限/Prompt/供应商/知识库/Agent 等后的级联或置空结果，避免 SQLite 本地环境与测试中出现孤儿关联行。

### 4.4 种子与存量库升级设计

1. **升级元数据表（升级标记载体）**：平台新增键值元数据表 `system_meta`（`key` 主键、`value`、`created_at`、`updated_at`），与 `users.token_version` 在同一次 Alembic V2 迁移中创建（见 P-12、4.3），用于记录 `rbac_seed_version = "2"` 表示 V2 RBAC 一次性升级已完成。各业务模块不新增表，统一使用该平台级载体。
2. **触发入口与执行顺序**：升级逻辑作为 `bootstrap_db.py` 引导流程的一部分自动执行（由 `start.bat` 调用）。结构迁移必须先于依赖新 ORM 的种子脚本执行；`init_data.py` 拆分为幂等 RBAC 升级模式与空库全量初始化模式，并由 `bootstrap_db.py` 调用。**RBAC 升级以 `system_meta.rbac_seed_version` 为闸门：标记缺失或 < "2" 时执行一次 V2 升级并在成功后写入 "2"；标记 >= "2" 时跳过全部授予/清理/账号补齐动作（无操作幂等）。**
3. **`bootstrap_db.py` 四路径处理**：
   - 情况 1 全新环境（无数据库文件）：`init_data.py` 创建 V2 完整结构（含 `users.token_version`、`system_meta`）与 V2 种子/演示数据（44 项权限、`admin`/`operator` 角色与账号、既有业务演示数据），写入 `system_meta.rbac_seed_version = "2"`，然后执行 `alembic stamp head`。
   - 情况 2 有库但缺 `alembic_version` 表：
     - 无业务数据：先备份并删除旧数据库文件，再按情况 1 重建（不直接复用未删除旧库文件的 `build_fresh()`，避免旧空表/残留数据冲突或种子重复）；
     - 有存量数据（旧 `init_data.py` 通过 `Base.metadata.create_all` 建库、表结构处于 V1）：**不得直接 `stamp head`，也不得从空版本直接 `upgrade head`**（首个建表迁移会因表已存在失败）。确定步骤如下：① `alembic stamp d858feccac09`（V1 迁移链末端、V2 新迁移的前一 revision）；② `alembic upgrade head` 应用 V2 迁移（新增 `users.token_version` 列与 `system_meta` 表）；③ 运行 RBAC 升级（此时标记缺失，执行一次性 V2 升级并写入 `rbac_seed_version = "2"`）。若旧库结构与 V1 末端存在偏差，升级脚本需先校验必要表/列并给出可读错误，不静默重建。
   - 情况 3 正常升级：执行 `alembic upgrade head`（应用尚未应用的迁移）；随后检查 `system_meta.rbac_seed_version`：缺失或 < "2" 时执行一次性 V2 RBAC 升级并写入标记；已为 "2" 时不重复授予默认权限、不重建已删除的 `operator` 角色/演示账号、不覆盖管理员调整。
   - 情况 4 迁移失败（脏状态）：保持现有逻辑，备份旧库后重建（重建按情况 1 生成 V2 数据）。
4. **初始/空库种子**：写入 V2 的 44 项权限、角色（`admin`/`operator`）、`admin/123456`（`is_superuser=true`，绑定 `admin` 角色）、`operator/123456`（非超管，绑定 `operator` 角色），以及既有业务演示数据；`admin` 拥有 44 项权限、`operator` 拥有 9 项只读权限。
5. **存量库一次性 V2 升级内容（仅标记缺失或 < "2" 时执行）**：
   - 权限增量补齐：按 44 项清单以 `code` 幂等插入缺失权限（不重复）；已有记录保留原名称/描述，不覆盖（含自定义与既有内置记录）。
   - 废弃权限清理：仅删除编码属于 `user:update`、`agent:*`、`model:*`、`prompt:*`、`knowledge:*`、`tool:*` 的内置权限及 `role_permissions` 关联；自定义权限保留。
   - 角色补齐：确保 `admin`/`operator` 角色存在；为 `admin` 补齐全部 44 项、为 `operator` 补齐 9 项只读权限。
   - 账号补齐：确保 `operator/123456` 存在（若已存在同名用户则保留原账号，不重置密码），`admin` 保持不变；保留存量用户（如 `zhangsan`）与存量业务数据。
   - 自定义角色原有有效权限保留，其引用的废弃编码随清理失效；升级提示/文档中说明需管理员按新清单重新分配。
   - 成功后写入 `system_meta.rbac_seed_version = "2"`。
6. **幂等性与管理员调整保留**：重复执行升级脚本时标记已为 "2"，升级动作跳过，不产生重复记录、不报错、不改变已有用户与业务数据；管理员对 `admin`/`operator`/自定义角色权限的调整，以及对 `operator` 角色或演示账号的删除，在后续启动和重复执行升级脚本中保持不变（不重新授予、不复活角色/账号）。PRD 第 9 章第 4 条允许管理员调整 `operator` 默认权限。

---

## 5. 实施任务拆解

| 编号 | 任务 | 产出（文档/设计层面） | 依赖 |
|---|---|---|---|
| T-01 | 配置与安全基线设计 | `.env.example` 项说明、配置项清单、生产默认密钥拒绝启动规则 | 无 |
| T-02 | 权限常量与授权依赖设计 | 44 项权限定义表、`require_permission` 判定流程、错误码约定 | T-01 |
| T-03 | 登录态与改密失效设计 | `token_version` 迁移方案、JWT `tv` 载荷与校验规则、改密自增事务说明、同秒场景确定性用例 | T-01 |
| T-04 | 日志脱敏清单 | 需清理的打印点清单（auth/deps/jwt/captcha）与检查方法 | T-01 |
| T-05 | 种子与升级方案设计 | 一次性 V2 升级流程、`system_meta.rbac_seed_version` 闸门、6 项清理范围、幂等/不复活/不覆盖验证用例 | T-02 |
| T-06 | 数据库总体设计 | 全局类图、ER 图（含 `system_meta`）、约束/索引/迁移检查表 | T-03 |
| T-07 | 全局原型规范设计 | 设计令牌、布局、组件、权限态原型清单与原型验收检查项 | 无 |
| T-08 | 自动化测试方案设计 | 路由权限矩阵测试、认证/授权测试、SQLite 外键级联测试、存量库升级回归、回归测试清单 | T-02 |
| T-09 | 各模块计划书评审 | 13 份模块计划书交叉检查与 PRD 一致性核对 | T-01~T-08, T-10, T-11 |
| T-10 | SQLite 外键约束启用方案 | 连接事件 `PRAGMA foreign_keys=ON` 设计（或显式清理关联行方案）与级联测试清单 | T-06 |
| T-11 | 跨模块权限组合约定 | 2.5 节权限组合建议/降级提示清单与前后端测试用例 | T-02 |

---

## 6. 测试与验收

| 验收编号 | 验证要点 | 验证方式 |
|---|---|---|
| AC-01 | 仅公开接口允许匿名；其他接口匿名返回业务 401；生产环境下 `/docs`、`/redoc`、`/openapi.json` 不可匿名访问（关闭或受保护） | 路由遍历自动化测试（含生产配置） |
| AC-02 | 登录错误码与一期一致（验证码/10002/10003/10004），正确凭据返回 token | 接口测试 |
| AC-04 | 改密旧 token 立即失效（含同一秒内登录→改密→旧 token 请求→新密码登录场景），旧密码不可登录 | 接口测试 |
| AC-08 | 全部业务路由（排除内置文档路由）归类为公开/登录即可/权限编码，且与 4.2.3 矩阵一致；无未归类、无引用清单外权限编码 | 自动化遍历测试 |
| AC-09 | 种子/升级恰为 44 项无通配；仅清理 6 项；自定义权限保留；`admin` 44 项、`operator` 9 项；`operator/123456` 可登录；重复执行结果不变；V2 升级后管理员撤销 `operator` 某权限并重启/重复执行升级，该权限不被恢复；删除 `operator` 角色或演示账号后重启不复活；缺 `alembic_version` + 存量用户（如 `zhangsan`）的旧库按情况 2 路径升级成功 | 种子升级测试 + 幂等/覆盖保护/存量库回归测试 |
| AC-12 | 源码无 JWT 密钥字面量；配置生效；生产默认密钥拒启；生产环境文档路由已关闭；日志无明文 token/密码 | 静态检查 + 日志检查 + 启动配置检查 |
| AC-14 | `pytest` 通过；`npm run build` 通过；一期主要功能回归不退化；SQLite 下外键级联语义验证通过 | 回归测试 |
| AC-15 | FR-D 智能助手仅在 PRD 4.4 节占位，本期不实现；文档占位章节存在 | 文档核对 |
| UI 原型检查 | 实现阶段原型覆盖：每个有页面的模块均提供原型文件（或明确沿用 v1–v9 并补充权限态）；登录/无权限/修改密码公共原型齐全；每个原型覆盖加载、空态、错误态与只读角色权限态；视觉令牌以 v1–v9 CSS 变量为准 | 设计走查清单（实现阶段） |

测试原则：所有权限矩阵与错误码断言以 PRD 4.2.3/4.2.4 为基准；测试数据覆盖超管 `admin`、只读 `operator` 与自定义角色用户。

---

## 7. 风险与注意事项

| 风险 | 影响 | 缓解措施 |
|---|---|---|
| 存量库 `init_data.py` 非空即跳过导致升级不生效 | 权限清单不完整、`operator` 缺失 | 改造为增量升级，单独回归存量库场景（含 `zhangsan` 等存量用户） |
| 每次启动补齐默认权限覆盖管理员调整 | 管理员撤销的 operator 权限被恢复 | 升级版本标记控制默认授权仅首次执行一次；测试覆盖重启/重复升级后保留管理员调整 |
| 改密后旧 token 失效依赖时间精度 | 同秒内旧 token 未失效或新 token 被拒 | 采用 `token_version` 凭据版本机制（与时间无关）；测试覆盖同秒边界 |
| 一次性升级标记无载体或每次启动复活默认角色/账号 | 升级口径冲突、安全风险 | 由 V2 Alembic 迁移创建 `system_meta` 表；`rbac_seed_version` 闸门保证一次性；测试覆盖重复执行/删除后不复活 |
| SQLite 未启用外键导致级联失效 | 删除后产生孤儿关联/子记录 | P-13 启用 `PRAGMA foreign_keys=ON` 或显式清理；测试断言级联结果 |
| 跨模块表单缺少读取权限导致 403 | 有写权限但表单/弹窗不可用 | 按 2.5 节配套授予建议 + 前端可读降级提示 |
| 误删自定义权限 | 权限管理数据丢失 | 清理逻辑按固定 6 项废弃编码白名单删除，绝不按"不在清单内"删除 |
| 接口漏加权限依赖 | 越权风险 | 自动化路由矩阵测试强制拦截未归类接口；代码评审清单 |
| 前后端错误码约定不一致 | 401/403 处理错误 | 后端保持 HTTP 200 + 业务 code；前端统一按业务 code 分流 |
| 改动一期接口路径/外层格式 | 功能回退 | 只做向后兼容扩展；回归测试保障 |
| `start.bat` 编码被破坏 | CMD 解析乱码 | 保持 GBK + CRLF；修改后校验编码 |

---

## 8. 交付物清单

- 本次交付：`docs/design/plans/` 下 13 份计划书文档（不包含原型 HTML/CSS/JS 与实现代码；原型页面随实现阶段交付）
- 本文档：`docs/design/plans/platform-plan.md`
- 各模块计划书：`auth-plan.md`、`captcha-plan.md`、`user-plan.md`、`role-plan.md`、`permission-plan.md`、`provider-plan.md`、`model-plan.md`、`prompt-plan.md`、`knowledge-plan.md`、`tool-plan.md`、`agent-plan.md`、`frontend-shell-plan.md`
- 后续实现阶段（非本次文档交付）：按各计划书任务实施，并产出 V2 静态原型页面（`docs/ui/`）与自动化测试。
