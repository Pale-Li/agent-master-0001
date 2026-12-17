# Agent 管理模块实施计划书（agent-plan）

> 文档版本：V1.0　编写日期：2026-12-17　依据：`docs/prd/PROJECT_SPEC_V2.md`（FR-B1、FR-B3、FR-B4、FR-C2/C3/C4、AC-05/07/10/14）
> 对应代码模块：`src/modules/agent/`；前端页面：`app/src/pages/agent/`（`/agents`、`/agents/create`、`/agents/:id`、`/agents/:id/edit`、`/agents/:id/versions`、`/agents/:id/monitor`、`/agents/:id/test`）
> 模块定位：管理 Agent 配置、绑定模型/知识库/工具、版本发布与回滚、启动/停止运行态操作及监控/测试页面入口。V2 重点是接口权限接入（含 `agent:publish` 与 `agent:operate` 独立权限）与前端菜单/路由/按钮权限控制。

---

## 1. 模块定位与范围

### 1.1 目标

| 编号 | 目标 |
|---|---|
| G-Ag1 | Agent 10 个接口全部接入 `require_permission`：`agent:list/create/update/delete/publish/operate` |
| G-Ag2 | 发布/回滚统一使用 `agent:publish`；启动/停止统一使用 `agent:operate`；版本列表属于查看类使用 `agent:list` |
| G-Ag3 | 保持一期路径、请求/响应结构、版本快照语义与状态流转 |
| G-Ag4 | 前端 7 个路由按 FR-C3 映射权限；按钮按对应接口权限编码隐藏；`operator` 只读且无启动/停止等运行态入口 |
| G-Ag5 | 权限变更实时生效；删除 Agent 级联删除版本；删除模型时 Agent 保持存在（`model_id` 置空，见 model-plan） |

### 1.2 范围

- 接口：`GET /agents`、`GET /agents/{agent_id}`、`GET /agents/{agent_id}/versions`、`POST /agents`、`PUT /agents/{agent_id}`、`DELETE /agents/{agent_id}`、`POST /agents/{agent_id}/publish`、`POST /agents/{agent_id}/rollback`、`POST /agents/{agent_id}/start`、`POST /agents/{agent_id}/stop`。
- 前端 Agent 列表、创建/编辑、详情、版本、监控、测试页面权限控制与原型设计。
- Agent 与 AgentVersion 数据模型、版本快照与运行状态语义说明。

### 1.3 非范围

- 真实对话推理/Agent 运行时引擎实现（V2 权限矩阵无对话接口）。
- 对话日志页面权限接入（登录即可，见 frontend-shell-plan）。
- 模型/知识库/工具选择器的具体跨模块读取接口实现细节（权限组合与降级规则按 platform-plan 2.5 执行，见 2.5/3.3 节）。
- 数据权限。

### 1.4 架构约束（已确定）

- 前后端分离：React PC Web + FastAPI；接口前缀 `/api/v1/agents`。
- 分层：api → service → repository → ORM model；Schema Pydantic v2。
- 响应外层 `{code, message, data}`；分页 `PageResult<T>`。
- 授权依赖显式注入 `require_permission(code)`；超管特判放行；精确匹配、无通配；每次请求加载权限实时生效。

---

## 2. 架构设计

### 2.1 模块分层

| 层级 | 职责 | V2 变更点 |
|---|---|---|
| API | 10 个路由、权限依赖、响应包装 | 逐一添加 `require_permission` |
| Schema | AgentCreate/Update/Read、AgentVersionRead、PublishRequest、RollbackRequest、AgentConfigSchema | 保持字段与结构兼容（`config` 为 JSON 对象，含 model/prompt/rag/tools/advanced 等配置块） |
| Service | Agent CRUD、版本发布/回滚、启动/停止、状态与统计维护 | 保持一期业务规则；权限仅通过 API 依赖控制 |
| Repository | 分页查询、详情、删除、版本查询 | 沿用 `BaseRepository` / 既有实现 |
| Model | `Agent`、`AgentVersion` | 无结构变更 |

### 2.2 接口与权限矩阵（10 个）

除 `/health` 外均省略前缀 `/api/v1`：

| 方法 | 路径 | 访问要求 | 前端对应操作 |
|---|---|---|---|
| GET | `/agents` | `agent:list` | Agent 列表/分页搜索 |
| GET | `/agents/{agent_id}` | `agent:list` | 详情/编辑回显/监控/测试页基础信息 |
| GET | `/agents/{agent_id}/versions` | `agent:list` | 版本历史页 |
| POST | `/agents` | `agent:create` | 创建 Agent |
| PUT | `/agents/{agent_id}` | `agent:update` | 编辑 Agent 配置 |
| DELETE | `/agents/{agent_id}` | `agent:delete` | 删除 Agent |
| POST | `/agents/{agent_id}/publish` | `agent:publish` | 发布版本（changelog） |
| POST | `/agents/{agent_id}/rollback` | `agent:publish` | 回滚到指定版本（version_id） |
| POST | `/agents/{agent_id}/start` | `agent:operate` | 启动 Agent |
| POST | `/agents/{agent_id}/stop` | `agent:operate` | 停止 Agent |

规则：

- 匿名访问返回业务 401；已登录但缺权限返回业务 403。
- 目标 Agent 不存在、版本不存在/不属于该 Agent 返回可读业务错误。
- 删除 Agent 级联删除 `agent_versions`（`ON DELETE CASCADE`）。
- 启动/停止状态流转按一期实现固定：`POST /agents/{id}/start`：当前状态不为 `active` 时置为 `active`；若已为 `active` 返回业务错误 `code=45002`（"Agent 已在运行中"）。`POST /agents/{id}/stop`：当前状态不为 `inactive` 时置为 `inactive`；若已为 `inactive` 返回业务错误 `code=45003`（"Agent 已停止"）。创建初始状态为 `draft`、初始版本 `v0.1`；发布后状态重置为 `inactive`。V2 不改变上述状态机与错误码。
- 发布/回滚返回更新后的 `AgentRead`（保持一期响应结构）。

### 2.3 配置结构（保持一期）

`Agent.config` 为 JSON 对象，可包含以下配置块（Schema `AgentConfigSchema`）：

| 配置块 | 说明 |
|---|---|
| `model` | 模型选择与参数（如 modelId / temperature / maxTokens / topP） |
| `prompt` | 系统提示词 / Prompt 模板引用 |
| `rag` | 知识库检索配置（enabled、knowledgeBaseIds 等） |
| `tools` | 工具配置（enabled、toolIds 等） |
| `advanced` | 欢迎语、推荐问题等扩展配置 |

- Agent 绑定 `model_id`（可空外键）；模型删除时 `model_id` 由数据库 `ON DELETE SET NULL` 置空，Agent 仍存在。
- Agent 版本表保存 config 快照；发布创建新版本快照并切换 `is_current`。

### 2.4 版本管理语义（保持一期）

| 操作 | 行为 |
|---|---|
| 创建 | 新建 Agent：状态固定 `draft`，当前版本号固定 `v0.1`（一期 `AgentService.create_agent` 行为）；`created_by` 字段沿用一期传入值（现状 API 未向 Service 传当前用户，可能为空） |
| 编辑 | 更新名称、描述、类型、模型绑定与配置；V2 不改变一期"编辑是否自动生成版本"的规则 |
| 发布 | 请求 `{changelog}`；基于当前配置创建 `AgentVersion` 快照（版本号沿用语义化版本规则），`is_current=true`，旧版本置非当前；更新 Agent 当前 `version`；**发布后 Agent 状态重置为 `inactive`**（一期既有行为"发布后默认停止，需要手动启动"） |
| 版本列表 | 按版本 id 倒序返回该 Agent 全部版本（id、agent_id、version、config 快照、changelog、is_current、published_by、published_at） |
| 回滚 | 请求 `{version_id}`；将目标版本快照设为当前（配置回到该快照、`is_current` 切换、Agent `version` 同步），返回更新后的 Agent |
| 删除 | 删除 Agent 级联删除全部版本快照 |

> 现状说明：`created_by`、`published_by` 字段保留在模型与响应中；一期 API 路由未向 Service 传递当前用户，通过接口创建/发布时可能为空。V2 不将补齐这两个字段作为需求变更；若实现阶段复用 `require_permission` 返回的当前用户填充，需作为显式变更记录并补测试（见 platform-plan P-04）。

### 2.5 前端页面权限接入

> 跨模块权限组合：创建/编辑表单的模型、知识库、工具选择器分别依赖 `model:list`、`knowledge:list`、`tool:list`。按 platform-plan 2.5，建议 `agent:create`/`agent:update` 配套授予对应只读权限；缺失时对应选择器展示空态并提示缺失的权限编码，不静默 403；模型绑定与 RAG/工具配置均为可选项（保留已有值与不选择也可保存其余字段）。


| 路由/元素 | 权限 |
|---|---|
| `/agents`、`/agents/:id`、`/agents/:id/versions`、`/agents/:id/monitor`、`/agents/:id/test` | `agent:list` |
| `/agents/create` | `agent:create` |
| `/agents/:id/edit` | `agent:update` |
| 菜单"Agent管理" | `agent:list` |
| "新建 Agent"按钮 | `agent:create`，无权限不渲染 |
| "编辑"按钮 | `agent:update`，无权限不渲染 |
| "删除"按钮 | `agent:delete`，无权限不渲染 |
| "发布"按钮 | `agent:publish`，无权限不渲染 |
| "回滚"按钮 | `agent:publish`，无权限不渲染 |
| "启动"按钮 | `agent:operate`，无权限不渲染 |
| "停止"按钮 | `agent:operate`，无权限不渲染 |
| "版本历史"入口 | `agent:list` 可查看 |
| "监控"/"测试"入口 | `agent:list`（页面路由）。口径说明：AC-10 的"测试入口"指 `provider:test`/`tool:test`/`knowledge:test` 等写操作型测试；`/agents/:id/test` 是 FR-C3 定义的只读页面，由 `agent:list` 控制 |

- 业务 403 提示不登出、不跳转登录；前端权限判断 `is_superuser || permissions.includes(code)`。
- `operator` 仅见只读入口（列表/详情/版本/监控/测试），无新建/编辑/删除/发布/回滚/启动/停止。

---

## 3. UI 设计（静态原型）

### 3.1 原型清单

| 原型文件 | 页面 | 变更 |
|---|---|---|
| `docs/ui/v2_agents.html` | Agent 管理列表/创建/详情/版本/监控/测试 | 补充权限态：`operator` 只读视角隐藏新建/编辑/删除/发布/回滚/启动/停止入口；版本时间线、运行状态、配置表单与发布/回滚弹窗设计 |
| 现有 `v1`–`v9` 其他原型 | — | 菜单与系统管理由 frontend-shell-plan 统一规范 |

### 3.2 Agent 列表页（`/agents`）

```text
┌─ Agent 管理 ────────────────────────────────────────────────────────┐
│ 说明文字：创建与管理智能 Agent，配置模型、Prompt、知识库与工具         │
│ [ 搜索 Agent 名称...          ]                    [ + 新建 Agent ]  │
│ ┌───────────────────────────────────────────────────────────────┐   │
│ │ 名称         │ 类型   │ 状态     │ 成功率 │ 调用量 │ 版本 │ 操作                  │
│ │ 智能客服助手 │ 对话型 │ 运行中   │ 96.8%  │ 1240   │ v1.2 │ [详情][版本][启动/停止][发布][编辑][删除]│
│ │ 数据分析助手 │ 分析型 │ 草稿     │ 0%     │ 0      │ v0.1 │ [详情][版本][发布][编辑][删除]          │
│ └───────────────────────────────────────────────────────────────┘   │
│ 共 N 条                                          [上一页] 1 2 [下一页]│
└─────────────────────────────────────────────────────────────────────┘
```

| 元素/交互 | 权限与规则 |
|---|---|
| 页面访问 | 需 `agent:list`；无权限显示无权限访问页 |
| 搜索 | 关键字分页搜索；防抖/回车 |
| 新建 Agent 按钮 | `agent:create`；无权限不渲染；跳转 `/agents/create` |
| 详情/版本入口 | `agent:list` 可点击进入 |
| 启动/停止按钮 | `agent:operate`；按当前状态展示启动（非 active）或停止（active）；无权限不渲染；点击加载态，成功后刷新状态；失败提示 |
| 发布按钮 | `agent:publish`；无权限不渲染；打开变更说明弹窗，确认后发布并刷新版本号 |
| 编辑按钮 | `agent:update`；无权限不渲染 |
| 删除按钮 | `agent:delete`；无权限不渲染；确认弹窗说明"将同时删除全部版本快照，不可恢复" |
| 类型徽标 | conversation/tool/analysis/creative/workflow 中文标签 |
| 状态徽标 | active（运行中/绿）、inactive（已停用/灰）、error（异常/红）、draft（草稿/灰） |
| 只读视角（`operator`） | 可见列表、搜索、详情/版本/监控/测试入口；新建/编辑/删除/发布/启动/停止按钮不渲染 |
| 加载/空态/失败 | 加载占位；空列表"暂无 Agent"；失败提示与重试 |

### 3.3 创建/编辑 Agent 页（`/agents/create`、`/agents/:id/edit`）

```text
┌─ 新建 Agent / 编辑 Agent ───────────────────────────────────────┐
│ ── 基础信息 ───────────────────────────────────────               │
│ 名称        [ 请输入 Agent 名称                               ]   │
│ 类型        [ 对话型 conversation                          ▼ ]   │
│ 描述        [ 可选                                        ]   │
│ ── 模型配置 ───────────────────────────────────────               │
│ 绑定模型    [ 请选择模型                               ▼ ]   │
│ 温度        [ 0.7 ]   最大 Token [ 2048 ]                        │
│ ── Prompt 配置 ────────────────────────────────────               │
│ 系统提示词  ┌────────────────────────────────────────────┐       │
│             │ 你是一个智能助手...                         │       │
│             └────────────────────────────────────────────┘       │
│ ── RAG / 工具配置 ─────────────────────────────────               │
│ 知识库      ☑ 启用   [ 选择知识库：产品帮助中心 ▼ ]                │
│ 工具        ☑ 启用   [ 选择工具：天气查询 / 网络搜索 ▼ ]           │
│ ── 高级配置 ───────────────────────────────────────               │
│ 欢迎语      [ 可选                                        ]    │
│ 推荐问题    [ 每行一个 / 标签输入                           ]    │
│ [错误提示（条件显示）]                                             │
│                                    [取消]  [保存]                │
└──────────────────────────────────────────────────────────────────┘
```

| 交互/校验 | 设计 |
|---|---|
| 必填 | 名称、类型；模型可选（按一期可空）；温度/最大 Token 数值范围校验 |
| 模型下拉 | 加载模型列表依赖 `model:list`；按 platform-plan 2.5 建议配套授予。缺少 `model:list` 时下拉展示空态与明确提示（如"缺少 model:list 权限，无法加载模型列表"），保留可选项语义（`model_id` 可空），不白屏、不静默 403 |
| 知识库/工具多选 | 分别依赖 `knowledge:list`、`tool:list`；建议配套授予。缺少对应权限时该选择器空态并提示缺失编码，不影响其余字段保存（RAG/工具为可选配置） |
| 保存 | 创建调用 `POST /agents`，编辑调用 `PUT /agents/{id}`；保存中禁用；成功返回列表/详情 |
| 错误 | 展示后端可读 `message`；配置结构非法时提示 |

### 3.4 Agent 详情页（`/agents/:id`）

```text
┌─ Agent 详情：智能客服助手 ────────────────────────────────────┐
│ 基本信息卡：名称/类型/状态/描述/创建者/版本/绑定模型            │
│ 统计卡：成功率 96.8% ｜ 近7天调用 1240                         │
│ 配置摘要卡：系统提示词、模型参数、知识库、工具                  │
│ 操作区：[启动/停止](agent:operate) [发布](agent:publish)        │
│         [编辑](agent:update) [删除](agent:delete)               │
│ 快捷入口：[版本历史] [监控] [测试]（agent:list）                │
└───────────────────────────────────────────────────────────────┘
```

- 所有操作区按钮按权限渲染；只读视角仅显示快捷入口与配置摘要。
- 启动/停止、发布/删除的确认与结果提示统一风格；错误展示后端消息。

### 3.5 版本历史页（`/agents/:id/versions`）

```text
┌─ 版本历史：智能客服助手 ──────────────────────────────────┐
│ 当前版本：v1.2 ｜ 状态：运行中                              │
│ ┌──────────────────────────────────────────────────────┐  │
│ │ ● v1.2 [当前] 发布者：admin 时间：2026-…              │  │
│ │   变更说明：优化客服语气                              │  │
│ │   [查看配置快照]                        [回滚到此版本] │  │
│ │ ○ v1.0 发布者：admin 时间：2026-…                     │  │
│ │   变更说明：初始发布版本                 [回滚到此版本] │  │
│ └──────────────────────────────────────────────────────┘  │
│                                          [返回详情]       │
└──────────────────────────────────────────────────────────┘
```

| 元素/交互 | 权限与规则 |
|---|---|
| 页面访问 | 需 `agent:list` |
| 版本列表 | 时间线/列表展示版本号、当前标记、发布者、发布时间、变更说明；配置快照可展开/弹窗只读查看 |
| 回滚按钮 | `agent:publish`；无权限不渲染；当前版本不显示回滚按钮；确认弹窗后调用 rollback，成功后刷新 |
| 只读视角 | `operator` 可查看版本与快照，无回滚按钮 |

### 3.6 监控页（`/agents/:id/monitor`）与测试页（`/agents/:id/test`）

- 监控页：Agent 信息卡 + 运行状态 + 成功率/近 7 天调用量等指标卡（保持一期展示内容）；页面路由需 `agent:list`；本页不新增写操作入口。
- 测试页：Agent 信息 + 输入测试消息区 + 结果展示区（保持一期布局/交互）；页面路由需 `agent:list`；无写操作入口。
- 两者均为只读展示页，适合 `operator` 查看；若页面内包含启动/停止等操作入口，按 `agent:operate` 控制显隐。

### 3.7 视觉与交互规范

- 沿用 `v2_agents.html` 设计令牌；表格固定表头、行悬停、状态徽标、分页统一。
- 仅 PC 布局，最小宽度 1280px；弹窗 Esc/取消关闭（提交中禁止关闭）。
- 可访问性：状态/类型同时有文本徽标；按钮具可读标签；错误提示关联字段；对比度 ≥ 4.5:1。

---

## 4. 数据库设计

### 4.1 概念模型（类图）

```mermaid
classDiagram
    class Agent {
      +int id
      +string name
      +string description
      +string type
      +string status
      +int model_id
      +dict config
      +float success_rate
      +int call_count_7d
      +string version
      +string created_by
      +versions() AgentVersion[]
    }
    class AgentVersion {
      +int id
      +int agent_id
      +string version
      +dict config
      +string changelog
      +bool is_current
      +string published_by
      +datetime published_at
    }
    class LLMModel {
      +int id
      +string name
      +string model_id
    }
    Agent "1" --> "0..*" AgentVersion : 版本快照
    LLMModel "0..1" --> "0..*" Agent : 绑定(model_id SET NULL)
    note "发布/回滚切换 is_current 并同步当前版本号；删除 Agent 级联删除版本"
```

### 4.2 物理模型（ER 图）

```mermaid
erDiagram
    AGENTS ||--o{ AGENT_VERSIONS : "1:N ON DELETE CASCADE"
    MODELS |o--o{ AGENTS : "1:N ON DELETE SET NULL"

    AGENTS {
      bigint id PK "自增"
      varchar name "Agent 名称"
      text description "描述，可空"
      varchar type "conversation/tool/analysis/creative/workflow"
      varchar status "active/inactive/error/draft，默认 draft"
      bigint model_id FK "models.id ON DELETE SET NULL，可空"
      json config "Agent 完整配置（model/prompt/rag/tools/advanced），可空"
      numeric success_rate "成功率 %，默认 0"
      int call_count_7d "近7天调用次数，默认 0"
      varchar version "当前版本号，默认 v0.1"
      varchar created_by "创建者，可空"
      datetime created_at
      datetime updated_at
    }
    AGENT_VERSIONS {
      bigint id PK "自增"
      bigint agent_id FK "agents.id ON DELETE CASCADE"
      varchar version "版本号"
      json config "该版本配置快照，可空"
      varchar changelog "变更说明，可空"
      boolean is_current "是否当前版本，默认 false"
      varchar published_by "发布者，可空"
      datetime published_at "发布时间，可空"
      datetime created_at
      datetime updated_at
    }
    MODELS {
      bigint id PK
      varchar name
      varchar model_id UK
      bigint provider_id FK
    }
```

### 4.3 约束、索引与升级要点

| 项 | 要求 |
|---|---|
| 主键 | 两表主键均 `BigInteger().with_variant(Integer, "sqlite")` 自增 |
| 外键 | `agent_versions.agent_id` → `agents.id` `ON DELETE CASCADE`；`agents.model_id` → `models.id` `ON DELETE SET NULL` |
| 索引 | `agent_versions.agent_id` 一期无索引，V2 不新增（按 platform-plan 4.3 统一口径）；版本列表按 `AgentVersion.id.desc()` 排序 |
| 当前版本约束 | 同一 Agent 仅一个 `is_current=true` 版本（Service 事务保证；发布/回滚切换） |
| 配置 JSON | `config` 使用 JSON；结构含 model/prompt/rag/tools/advanced；保留未知字段尽量透传（保持一期兼容） |
| 表结构变更 | 本模块表结构无变更；平台级 `users.token_version`、`system_meta` 由 platform-plan 的 V2 Alembic 迁移创建 |
| 种子数据 | 保留一期 4 个演示 Agent 与初始版本快照；升级不清空业务数据 |

---

## 5. 实施任务拆解

| 编号 | 任务 | 产出 | 依赖 |
|---|---|---|---|
| Ag-01 | 路由权限接入清单 | 10 个路由与 6 个权限编码（list/create/update/delete/publish/operate）逐条映射表 | platform-plan P-03/P-05 |
| Ag-02 | 版本与状态语义审查 | 确认发布/回滚/版本列表/启动/停止/状态流转与一期一致；当前版本唯一性说明 | 无 |
| Ag-03 | 前端路由/菜单权限接入 | 7 个路由权限映射；菜单 `agent:list`；`/agents/create`、`/agents/:id/edit` 守卫 | frontend-shell-plan |
| Ag-04 | 页面按钮权限接入清单 | 新建/编辑/删除/发布/回滚/启动/停止按钮映射、隐藏规则、403 提示 | frontend-shell-plan |
| Ag-05 | Agent 原型修订 | `docs/ui/v2_agents.html` 列表/表单/详情/版本/监控/测试权限态与弹窗设计 | 无 |
| Ag-06 | 跨模块选择器权限组合实现 | 按 platform-plan 2.5 实现模型/知识库/工具选择器的 `model:list`/`knowledge:list`/`tool:list` 配套授予建议、缺权限空态与缺失编码提示（不静默 403） | model-plan, knowledge-plan, tool-plan |
| Ag-07 | 模块测试方案 | AC-05/06/07/10/14 及 Agent 专项用例（第 6 章） | Ag-01~Ag-05 |

---

## 6. 测试与验收

| 验收编号 | 验证要点 |
|---|---|
| AC-05 | `operator` 调用 `POST /agents`、`PUT /agents/{id}`、`DELETE /agents/{id}`、`POST /agents/{id}/publish`、`POST /agents/{id}/rollback`、`POST /agents/{id}/start`、`POST /agents/{id}/stop` 均返回 403；`GET /agents`、`GET /agents/{id}`、`GET /agents/{id}/versions` 正常 |
| AC-06 | 超管即使无 `agent:*` 权限仍可访问全部 Agent 接口 |
| AC-07 | 管理员给 `operator` 角色新增 `agent:operate` 后，下一次请求无需重新登录即可启动/停止；移除后立即 403 |
| AC-10 | 前端 `operator` 可查看 Agent 列表、详情、版本、监控、测试，但看不到新建/编辑/删除/发布/回滚/启动/停止入口；缺少 `agent:list` 看不到菜单且直接访问 `/agents` 显示无权限页 |
| AC-14 | 一期 Agent CRUD、版本发布/回滚、启动/停止回归通过 |

Agent 模块专项用例：

1. 匿名访问全部接口 → 401；`operator` 读成功、写/发布/运行态操作 403；`admin` 全部成功。
2. 创建 Agent：缺少名称/类型返回参数错误；合法配置保存成功并可查询详情；初始状态 `draft`、初始版本 `v0.1`。
3. 更新 Agent：修改配置/模型绑定生效；更新不存在 Agent 返回业务错误。
4. 发布：生成版本快照、`is_current=true` 唯一、Agent 当前版本号更新、发布后状态重置为 `inactive`；变更说明保存。
5. 版本列表：按倒序返回全部版本及 config 快照。
6. 回滚：回滚到历史版本后配置与 `is_current` 正确切换、当前版本号同步；无效 `version_id` 返回业务错误。
7. 启动/停止：`start` 置 `active`，已 `active` 再 start 返回 45002；`stop` 置 `inactive`，已 `inactive` 再 stop 返回 45003；`draft`/`error` 状态可 start 进入 `active`；需 `agent:operate`。
8. 删除：删除 Agent 后其版本全部删除；关联模型被删除时 Agent 仍存在且 `model_id` 为空。
9. 前端：只读视角隐藏写/发布/运行态按钮；直接访问 `/agents/create`、`/agents/:id/edit` 显示无权限页；403 提示不登出。
10. 前端权限组合：仅有 `agent:create` 无 `model:list`/`knowledge:list`/`tool:list` 时，对应选择器空态并提示缺失编码，其余字段可正常保存，不静默 403。

---

## 7. 风险与注意事项

| 风险 | 缓解 |
|---|---|
| 创建/编辑 Agent 页需要模型/知识库/工具列表，但仅有 `agent:create/update` 权限的用户可能无 `model:list`/`knowledge:list`/`tool:list` | 按 platform-plan 2.5 建议配套授予，并在对应选择器给出缺权限空态/缺失编码提示，不静默 403；测试覆盖缺权限场景 |
| 发布/回滚误用 `agent:update`，启动/停止误用 `agent:update` | 明确接口、前端按钮与路由矩阵测试校验 `agent:publish`/`agent:operate` |
| 当前版本标记出现多个 true | Service 事务内集中切换；测试覆盖 |
| 删除 Agent 误删数据 | 确认弹窗强提示 + 级联删除测试 |
| 模型被删除导致 Agent 详情报错 | 外键 `SET NULL`；详情页/表单对空 `model_id` 做容错展示 |
| 路由守卫遗漏导致无权限直达创建/编辑页 | 按 FR-C3 路由表实现并测试 |
| Mock 模式与真实模式差异 | 验收仅针对 `VITE_USE_MOCK=false`；Mock 保持一期行为 |

---

## 8. 交付物清单

- 本次交付为计划文档，不包含实现代码或原型 HTML 文件
- 本文档：`docs/design/plans/agent-plan.md`
- 关联文档：`model-plan.md`、`knowledge-plan.md`、`tool-plan.md`、`platform-plan.md`、`frontend-shell-plan.md`、`role-plan.md`
- 实现阶段（非本次）：Agent 接口权限接入、前端路由/按钮权限接入、Agent 原型修订、跨模块选择器权限兼容方案、Agent 模块自动化测试
