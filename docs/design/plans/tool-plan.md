# 工具管理模块实施计划书（tool-plan）

> 文档版本：V1.0　编写日期：2026-12-17　依据：`docs/prd/PROJECT_SPEC_V2.md`（FR-B1、FR-B3、FR-B4、FR-C2/C3/C4、AC-05/07/10/14）
> 对应代码模块：`src/modules/tool/`；前端页面：`app/src/pages/tool/`（`/tools`、`/tools/create`、`/tools/:id`）
> 模块定位：管理可被 Agent 调用的工具（内置工具、HTTP API、自定义函数）、启停状态、调用统计与工具测试。V2 重点是将工具接口纳入功能权限体系并与前端权限控制对齐。

---

## 1. 模块定位与范围

### 1.1 目标

| 编号 | 目标 |
|---|---|
| G-T1 | 工具 8 个接口全部接入 `require_permission`：`tool:list/create/update/delete/test` |
| G-T2 | 启停操作（enable/disable）统一使用 `tool:update`；测试工具使用 `tool:test` |
| G-T3 | 保持一期路径、请求/响应结构、分页与 JSON 配置字段语义 |
| G-T4 | 前端 `/tools`、`/tools/:id` 需 `tool:list`；`/tools/create` 需 `tool:create`；页面按钮按权限隐藏 |
| G-T5 | `operator` 只读：可见列表/详情与搜索，无注册/编辑/启停/删除/测试入口 |

### 1.2 范围

- 接口：`GET /tools`、`GET /tools/{tool_id}`、`POST /tools`、`PUT /tools/{tool_id}`、`DELETE /tools/{tool_id}`、`POST /tools/{tool_id}/enable`、`POST /tools/{tool_id}/disable`、`POST /tools/{tool_id}/test`。
- 工具前端列表、创建、详情页面权限控制与原型设计。
- 工具数据模型及与 Agent 的逻辑引用说明。

### 1.3 非范围

- 工具真实 HTTP 执行沙箱/安全隔离升级（保持一期测试执行逻辑）。
- Agent 配置中工具绑定编辑逻辑（见 agent-plan）。
- 数据权限。
- 工具调用日志/计费模块。

### 1.4 架构约束（已确定）

- 前后端分离：React PC Web + FastAPI；接口前缀 `/api/v1/tools`。
- 分层：api → service → repository → ORM model；Schema Pydantic v2。
- 响应外层 `{code, message, data}`；分页 `PageResult<T>`。
- 授权依赖显式注入 `require_permission(code)`；超管特判放行；精确匹配、无通配；每次请求加载权限实时生效。

---

## 2. 架构设计

### 2.1 模块分层

| 层级 | 职责 | V2 变更点 |
|---|---|---|
| API | 8 个路由、权限依赖、响应包装 | 逐一添加 `require_permission` |
| Schema | ToolCreate/Update/Read、FunctionDefinitionSchema、ToolTestRequest/Response | 保持结构兼容（`config`、`function_definition` 为 JSON 对象） |
| Service | 工具注册、更新、删除、启用/禁用、测试执行、统计字段维护 | 保持一期行为；错误信息可读 |
| Repository | 分页查询、详情、删除 | 沿用 `BaseRepository` / 既有实现 |
| Model | `Tool` ORM | 无结构变更 |

### 2.2 接口与权限矩阵

除 `/health` 外均省略前缀 `/api/v1`：

| 方法 | 路径 | 访问要求 | 前端对应操作 |
|---|---|---|---|
| GET | `/tools` | `tool:list` | 工具列表/分页搜索 |
| GET | `/tools/{tool_id}` | `tool:list` | 详情/编辑回显 |
| POST | `/tools` | `tool:create` | 注册工具 |
| PUT | `/tools/{tool_id}` | `tool:update` | 编辑工具 |
| POST | `/tools/{tool_id}/enable` | `tool:update` | 启用工具 |
| POST | `/tools/{tool_id}/disable` | `tool:update` | 禁用工具 |
| DELETE | `/tools/{tool_id}` | `tool:delete` | 删除工具 |
| POST | `/tools/{tool_id}/test` | `tool:test` | 测试工具 |

规则：

- 匿名访问返回业务 401；已登录但缺权限返回业务 403。
- 目标工具不存在返回可读业务错误。
- 工具名称 `name` 唯一（数据库 UNIQUE + 服务层冲突可读提示）。
- 创建/更新时由 Pydantic Schema 校验必填与字段类型；校验失败由全局 `RequestValidationError` 处理器统一返回 HTTP 200 + `code=400` 可读中文提示（2026-12-21 用户确认的显式 V2 变更，不再返回一期默认 422）；一期 `ToolService` 未校验 `type` 枚举与 `config`/`function_definition` 内部结构，V2 不新增服务端强校验（避免扩大范围）；若实现阶段新增校验，需列为显式 V2 变更并统一错误码与测试。前端可做 JSON 格式预校验作为体验优化，不改变后端行为。
- 测试工具：请求 `{input: dict}`，响应 `{success, output, error, latency_ms}`；执行失败以 `success=false` 及错误信息返回，不因工具内部错误导致未处理 500；测试耗时需在响应 `latency_ms` 体现。
- 启用/禁用：状态在 `enabled` / `disabled` / `error` 间变化；启用/禁用后更新 `updated_at`；工具不存在返回可读业务错误；enable/disable 对已有状态为幂等切换（重复启用/禁用不报错，保持一期行为）。

### 2.3 工具类型与配置语义（保持一期）

| 字段 | 说明 |
|---|---|
| `name` | 工具名称，唯一 |
| `description` | 工具描述，可空 |
| `type` | `builtin` / `http_api` / `custom_function` |
| `status` | `enabled` / `disabled` / `error`，默认 `disabled` |
| `config` | 因类型而异的 JSON 配置（如 http_api 的 method/url/headers；builtin 的 precision/timeout 等） |
| `function_definition` | OpenAI Function Calling 格式：`{name, description, parameters}`，参数为 JSON Schema |
| `call_count_7d` / `success_rate` / `avg_latency` | 近 7 天调用次数、成功率（%）、平均延迟（ms）；保持既有统计字段 |
| `created_by` | 创建者，可空；现状接口未向 Service 传入当前用户，通过接口创建时可能为空（V2 不将补齐该字段作为需求变更；若复用 `require_permission` 返回的当前用户填充需列为显式变更并补测试） |

### 2.4 与 Agent 的逻辑关系

- Agent 配置 JSON（`config.tools`）中可通过 `toolIds` 引用工具；该关联为逻辑引用，无数据库外键。
- 删除工具不会级联改动 Agent 的 config 快照（V2 不新增清理逻辑）；Agent 中引用不存在工具时由调用方容错。前端删除确认弹窗可提示"已绑定该工具的 Agent 可能受影响"。
- 工具启用/禁用不影响其记录存在性；Agent 运行时对禁用工具的处理保持一期/后续模块约定。

### 2.5 前端页面权限接入

| 路由/元素 | 权限 |
|---|---|
| `/tools`、`/tools/:id` | `tool:list` |
| `/tools/create` | `tool:create` |
| 菜单"工具管理" | `tool:list` |
| "注册工具"按钮 | `tool:create`，无权限不渲染 |
| "编辑"按钮 | `tool:update`，无权限不渲染 |
| "启用"/"禁用"按钮 | `tool:update`，无权限不渲染 |
| "删除"按钮 | `tool:delete`，无权限不渲染 |
| "测试工具"按钮 | `tool:test`，无权限不渲染 |

- 业务 403 提示不登出、不跳转登录；前端权限判断 `is_superuser || permissions.includes(code)`。
- `operator` 仅可见列表、搜索、详情，无写/测试入口。

---

## 3. UI 设计（静态原型）

### 3.1 原型清单

| 原型文件 | 页面 | 变更 |
|---|---|---|
| `docs/ui/v6_tools.html` | 工具管理列表/注册/详情/测试 | 补充权限态：`operator` 只读视角隐藏注册/编辑/启停/删除/测试入口；状态徽标、统计列、配置与 Function 定义展示、测试弹窗设计 |
| 现有 `v1`–`v9` 其他原型 | — | 菜单由 frontend-shell-plan 统一规范 |

### 3.2 工具列表页（`/tools`）

```text
┌─ 工具管理 ──────────────────────────────────────────────────────────┐
│ 说明文字：管理内置工具、HTTP API 与自定义函数工具                     │
│ [ 搜索工具名称/描述...        ]                    [ + 注册工具 ]    │
│ ┌───────────────────────────────────────────────────────────────┐   │
│ │ 工具名称     │ 类型       │ 调用次数 │ 成功率 │ 平均延迟 │ 状态    │ 操作                  │
│ │ 天气查询     │ HTTP API   │ 128      │ 98.5%  │ 230ms    │ 已启用  │ [测试][禁用][编辑][删除]│
│ │ 代码执行器   │ 内置工具   │ 0        │ 0%     │ 0ms      │ 已禁用  │ [测试][启用][编辑][删除]│
│ └───────────────────────────────────────────────────────────────┘   │
│ 共 N 条                                          [上一页] 1 2 [下一页]│
└─────────────────────────────────────────────────────────────────────┘
```

| 元素/交互 | 权限与规则 |
|---|---|
| 页面访问 | 需 `tool:list`；无权限显示无权限访问页 |
| 搜索 | 关键字分页搜索；防抖/回车 |
| 注册工具按钮 | `tool:create`；无权限不渲染；跳转 `/tools/create` |
| 测试按钮 | `tool:test`；无权限不渲染；打开测试弹窗（见 3.4） |
| 启用/禁用按钮 | `tool:update`；按当前状态展示对应操作；点击调用 enable/disable 并刷新；确认或即时切换按一期交互保持一致 |
| 编辑按钮 | `tool:update`；无权限不渲染；跳转/打开编辑 |
| 删除按钮 | `tool:delete`；无权限不渲染；确认弹窗提示影响，确认后删除并刷新 |
| 类型徽标 | 内置工具/HTTP API/自定义函数（文本 + 配色） |
| 状态徽标 | enabled（已启用/绿）、disabled（已禁用/灰）、error（异常/红） |
| 成功率/延迟 | 百分比与 ms 展示；无调用时显示 0%/0ms 或占位 |
| 只读视角（`operator`） | 仅可见列表、搜索、点击查看详情；全部写/测试入口不渲染 |
| 加载/空态/失败 | 加载占位；空列表"暂无工具"；失败提示与重试 |

### 3.3 注册/编辑工具页面（`/tools/create`、详情页编辑区）

```text
┌─ 注册工具 / 编辑工具 ──────────────────────────────────┐
│ 工具名称    [ 如 天气查询                          ]    │
│ 工具类型    [ HTTP API                          ▼ ]    │
│ 描述        [ 查询指定城市的实时天气信息            ]    │
│ ── 工具配置（JSON） ────────────────────────────────    │
│ [ { "method": "GET", "url": "https://...", ... } ]     │
│ ── Function Calling 定义（JSON） ───────────────────    │
│ [ { "name": "get_weather", "description": "...",   ]   │
│ [   "parameters": { ... } }                         ]   │
│ [错误提示（条件显示）]                                    │
│                              [取消]  [保存]             │
└─────────────────────────────────────────────────────────┘
```

| 交互/校验 | 设计 |
|---|---|
| 必填 | 名称、类型；`config` 与 `function_definition` 提供 JSON 编辑器/文本域（原型可为带语法提示的文本域），前端做 JSON 解析校验并提示行内错误；服务端保持 Pydantic 必填/类型校验，缺失/类型错误统一返回 HTTP 200 + `code=400` 可读中文提示（显式 V2 变更），不新增结构强校验 |
| 类型切换 | 仅创建时可选择工具类型；**编辑时工具类型只读**（一期 `ToolUpdate` 不接受 `type`，V2 不扩展）。创建时按类型提示不同配置示例（如 http_api 需 method/url；builtin 参数视具体工具而定，保持一期语义） |
| 预览 | 可展示 Function Calling 定义的函数名、参数列表摘要（原型标注可选） |
| 保存 | 创建调用 `POST /tools`，编辑调用 `PUT /tools/{id}`；保存中禁用；成功后返回列表/详情 |
| 错误 | 工具名重复、JSON 格式错误、缺少必要字段展示后端/前端可读提示 |

### 3.4 工具详情页与测试弹窗

```text
┌─ 工具详情：天气查询 ──────────────────────────────────────┐
│ 基本信息卡：名称/类型/状态/创建者/描述                      │
│ 统计卡：近7天调用 128 ｜ 成功率 98.5% ｜ 平均延迟 230ms     │
│ 配置卡：工具配置 JSON（格式化只读展示）                     │
│ Function 定义卡：函数名/描述/参数 JSON 只读展示             │
│ 操作区：[测试工具]（tool:test） [启用/禁用] [编辑] [删除]   │
│                                        按对应权限渲染/隐藏  │
└───────────────────────────────────────────────────────────┘

┌─ 测试工具：天气查询 ────────────────────┐
│ 输入参数（JSON）                          │
│ [ { "city": "北京" }                   ]  │
│ [ 运行测试 ]（加载态）                    │
│ 结果区：成功/失败徽标 ｜ 耗时 230ms        │
│ 输出：{ "temperature": 20, ... }          │
│ 错误：错误信息（失败时展示）               │
└───────────────────────────────────────────┘
```

- 测试弹窗需 `tool:test`；输入 JSON 解析失败前端提示，不发请求。
- 结果展示 `success`、`latency_ms`、`output` 或 `error`；空输出显示占位。
- 只读视角不显示操作区写按钮与测试按钮。

### 3.5 视觉与交互规范

- 沿用 `v6_tools.html` 设计令牌；表格固定表头、行悬停、徽标带文本、分页统一。
- 仅 PC 布局，最小宽度 1280px；弹窗 Esc/取消关闭（提交中禁止关闭）。
- 可访问性：徽标颜色 + 文本；JSON 编辑区具可读标签；错误关联字段；对比度 ≥ 4.5:1。

---

## 4. 数据库设计

### 4.1 概念模型（类图）

```mermaid
classDiagram
    class Tool {
      +int id
      +string name
      +string description
      +string type
      +string status
      +dict config
      +dict function_definition
      +int call_count_7d
      +float success_rate
      +int avg_latency
      +string created_by
    }
    class Agent {
      +int id
      +string name
      +dict config
    }
    Tool "0..*" ..> "0..*" Agent : Agent.config.tools.toolIds 逻辑引用(无外键)
    note "工具删除不影响 Agent 记录；config/function_definition 为 JSON 字段"
```

### 4.2 物理模型（ER 图）

```mermaid
erDiagram
    TOOLS {
      bigint id PK "自增"
      varchar name UK "工具名称，唯一"
      text description "工具描述，可空"
      varchar type "builtin/http_api/custom_function"
      varchar status "enabled/disabled/error，默认 disabled"
      json config "工具配置（因类型而异），可空"
      json function_definition "Function Calling 定义（OpenAI 格式），可空"
      int call_count_7d "近7天调用次数，默认 0"
      numeric success_rate "成功率 %，默认 0"
      int avg_latency "平均延迟 ms，默认 0"
      varchar created_by "创建者，可空"
      datetime created_at
      datetime updated_at
    }
    AGENTS {
      bigint id PK
      varchar name
      json config "可能包含 tools.toolIds 逻辑引用"
    }
```

### 4.3 约束、索引与升级要点

| 项 | 要求 |
|---|---|
| 主键 | `tools.id`：`BigInteger().with_variant(Integer, "sqlite")` 自增 |
| 唯一约束 | `tools.name` UNIQUE；服务层冲突可读提示 |
| JSON 字段 | `config`、`function_definition` 使用 JSON 类型；`function_definition` 含 name/description/parameters（JSON Schema） |
| 外键 | 无数据库外键；与 Agent 的关联为 JSON 逻辑引用 |
| 表结构变更 | 本模块表结构无变更；平台级 `users.token_version`、`system_meta` 由 platform-plan 的 V2 Alembic 迁移创建 |
| 种子数据 | 保留一期 4 个演示工具（含 enabled/disabled 状态与调用统计）；升级不清空业务数据 |

---

## 5. 实施任务拆解

| 编号 | 任务 | 产出 | 依赖 |
|---|---|---|---|
| T-01 | 路由权限接入清单 | 8 个路由与 `require_permission` 映射表（enable/disable 用 `tool:update`，测试用 `tool:test`） | platform-plan P-03/P-05 |
| T-02 | 业务兼容性审查 | 唯一名称冲突提示、配置/Function 定义校验、测试失败不 500、状态切换语义与一期一致 | 无 |
| T-03 | 前端路由/菜单权限接入 | `/tools`、`/tools/create`、`/tools/:id` 权限映射；菜单 `tool:list` | frontend-shell-plan |
| T-04 | 页面按钮权限接入清单 | 注册/编辑/启停/删除/测试按钮权限与隐藏规则；403 提示 | frontend-shell-plan |
| T-05 | 工具管理原型修订 | `docs/ui/v6_tools.html` 权限态、表单、详情、测试弹窗设计 | 无 |
| T-06 | 模块测试方案 | AC-05/06/07/10/14 及工具专项用例（第 6 章） | T-01~T-04 |

---

## 6. 测试与验收

| 验收编号 | 验证要点 |
|---|---|
| AC-05 | `operator` 调用 `POST /tools`、`PUT /tools/{id}`、`POST /tools/{id}/enable`、`POST /tools/{id}/disable`、`DELETE /tools/{id}`、`POST /tools/{id}/test` 均返回 403；`GET /tools`、`GET /tools/{id}` 正常 |
| AC-06 | 超管即使无 `tool:*` 权限仍可访问全部工具接口 |
| AC-07 | 管理员给 `operator` 角色新增 `tool:test` 后，下一次请求无需重新登录即可测试；移除后立即 403 |
| AC-10 | 前端 `operator` 可查看工具列表与详情，但看不到注册/编辑/启停/删除/测试入口；缺少 `tool:list` 看不到菜单且直接访问 `/tools` 显示无权限页 |
| AC-14 | 一期工具 CRUD、启停、测试回归通过 |

工具模块专项用例：

1. 匿名访问全部接口 → 401；`operator` 读成功写/测试 403；`admin` 全成功。
2. 注册工具：缺少名称/类型按统一口径返回 HTTP 200 + `code=400` 可读中文提示；重复名称返回可读冲突错误；合法 JSON 配置与 Function 定义保存成功并可回显。
3. 更新工具：部分字段更新生效；编辑时 `type` 不参与更新（不可改）；保持一期对结构不做强校验的现状；更新不存在工具返回业务错误。
4. 启用/禁用：状态正确切换；需 `tool:update`；禁用工具仍可被查看与编辑。
5. 删除工具：删除成功；详情不存在；不删除 Agent 记录（逻辑引用无外键）。
6. 测试工具：成功返回 `success=true`、`output`、`latency_ms`；失败返回 `success=false` 与 `error`；需 `tool:test`。
7. 前端：只读视角隐藏全部写/测试按钮；路由守卫拦截 `/tools/create`；403 提示不登出。

---

## 7. 风险与注意事项

| 风险 | 缓解 |
|---|---|
| 启停接口误用 `tool:create` 或 `tool:delete` | 按 PRD 映射统一为 `tool:update`，路由矩阵测试校验 |
| JSON 配置任意输入导致异常 | 保持一期 Pydantic 字段类型校验与全局异常处理兜底，V2 不新增结构强校验；前端 JSON 解析预校验 |
| 测试工具执行外部请求带来的安全/超时风险 | 保持一期测试逻辑与超时控制；结果以 `ToolTestResponse` 返回错误而非 500 |
| 删除工具后 Agent 引用悬空 | 逻辑引用容错；删除弹窗提示影响 |
| 漏加权限依赖 | 路由矩阵测试覆盖 8 个接口 |

---

## 8. 交付物清单

- 本次交付为计划文档，不包含实现代码或原型 HTML 文件
- 本文档：`docs/design/plans/tool-plan.md`
- 关联文档：`agent-plan.md`、`platform-plan.md`、`frontend-shell-plan.md`、`role-plan.md`
- 实现阶段（非本次）：工具接口权限接入、前端路由/按钮权限接入、工具管理原型修订、工具模块自动化测试
