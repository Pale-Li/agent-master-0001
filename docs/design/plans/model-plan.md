# 模型管理模块实施计划书（model-plan）

> 文档版本：V1.0　编写日期：2026-12-17　依据：`docs/prd/PROJECT_SPEC_V2.md`（FR-B1、FR-B3、FR-B4、FR-C2/C3/C4、AC-05/07/10/14）
> 对应代码模块：`src/modules/model/`；前端页面：`app/src/pages/model/`（`/models`、`/models/create`、`/models/:id/edit`、`/models/:id/test`、`/models/providers`）
> 模块定位：管理大语言模型（LLM）配置、能力标签、上下文长度、价格与默认模型。V2 重点是接口权限接入与前端菜单/路由/按钮权限控制。

---

## 1. 模块定位与范围

### 1.1 目标

| 编号 | 目标 |
|---|---|
| G-M1 | 模型 5 个接口全部接入 `require_permission`：`model:list/create/update/delete` |
| G-M2 | 保持一期接口路径、请求/响应结构与分页约定 |
| G-M3 | 前端 `/models`、`/models/:id/test` 路由需 `model:list`；`/models/create` 需 `model:create`；`/models/:id/edit` 需 `model:update` |
| G-M4 | 页面写操作按钮按权限隐藏；`operator` 只读、无写入口 |
| G-M5 | 删除模型时与 Agent 的引用关系按数据库外键策略处理（`ON DELETE SET NULL`），不破坏已有 Agent 数据 |

### 1.2 范围

- 接口：`GET /models`、`GET /models/{model_id}`、`POST /models`、`PUT /models/{model_id}`、`DELETE /models/{model_id}`。
- 模型管理前端页面（列表、创建/编辑、测试页）权限控制与原型设计。
- 模型数据模型及与供应商、Agent 的关系说明。

### 1.3 非范围

- 供应商管理接口与页面（见 provider-plan；`/models/providers` 路由权限 `provider:list`）。
- 真实模型推理/调用测试后端接口（V2 权限矩阵无 `/models/{id}/test` 后端接口；路由权限表中 `/models/:id/test` 页面仅需 `model:list`）。
- 模型定价策略计算与计费模块。
- 数据权限。

### 1.4 架构约束（已确定）

- 前后端分离：React PC Web + FastAPI；接口前缀 `/api/v1/models`。
- 分层：api → service → repository → ORM model；Schema Pydantic v2。
- 响应外层 `{code, message, data}`；分页 `PageResult<T>`。
- 授权依赖 `require_permission("<code>")`；超管特判放行；编码精确匹配；权限调整实时生效。

---

## 2. 架构设计

### 2.1 模块分层

| 层级 | 职责 | V2 变更点 |
|---|---|---|
| API | 路由、权限依赖、响应包装 | 5 个路由接入 `require_permission` |
| Schema | ModelCreate/Update/Read | 保持字段兼容（`capabilities` 对外为字符串数组，ORM 存逗号分隔字符串由 Service 转换） |
| Service | 模型 CRUD、供应商名称/能力转换、默认模型处理 | 保持一期业务规则；错误信息可读 |
| Repository | 分页查询、详情、删除 | 沿用 `BaseRepository`；分页 keyword 搜索支持模型名/model_id 等既有字段 |
| Model | `LLMModel` ORM（依赖 `ModelProvider`） | 无结构变更 |

### 2.2 接口与权限矩阵

除 `/health` 外均省略前缀 `/api/v1`：

| 方法 | 路径 | 访问要求 | 前端对应操作 |
|---|---|---|---|
| GET | `/models` | `model:list` | 模型列表/分页搜索 |
| GET | `/models/{model_id}` | `model:list` | 详情/编辑回显/测试页信息 |
| POST | `/models` | `model:create` | 添加模型 |
| PUT | `/models/{model_id}` | `model:update` | 编辑模型 |
| DELETE | `/models/{model_id}` | `model:delete` | 删除模型 |

规则：

- 匿名访问返回业务 `code=401`；已登录但缺权限返回 `code=403`。
- 目标模型不存在返回可读业务错误。
- 创建时 `provider_id` 必须存在（外键约束；不存在供应商需返回可读业务错误，避免数据库 500）。**更新时 `ModelUpdate` 不包含 `provider_id`（一期不支持修改所属供应商，请求中携带会被忽略）**；`ModelUpdate` 亦不包含 `model_id`。
- `model_id` 全局唯一（数据库 UNIQUE + 服务层冲突提示）。
- `is_default=true` 的默认模型语义保持一期实现；V2 不改动业务规则，仅加权限校验。

### 2.3 数据转换说明（保持兼容）

- `capabilities`：响应为 `list[str]`；存储为逗号分隔字符串，Service 负责转换。
- `provider_name`：响应中由关联供应商对象计算填充。
- 分页：`GET /models` 使用 `PageParams`（page、page_size、keyword），返回 `PageResult<ModelRead>`。
- 价格字段保留 `input_price`、`output_price`、`currency` 精度（Numeric(10,6)）。

### 2.4 删除模型影响

- `agents.model_id` 外键为 `ON DELETE SET NULL`：删除模型不会删除 Agent，相关 Agent 的 `model_id` 置空。
- 前端删除确认弹窗需提示"使用该模型的 Agent 将失去模型绑定"。
- 删除后已存在的 Agent 版本快照中 config 里的模型引用由业务自行处理（V2 不新增迁移/清理逻辑）。

### 2.5 前端页面权限接入

| 路由/元素 | 权限 |
|---|---|
| `/models`、`/models/:id/test` | `model:list` |
| `/models/create` | `model:create` |
| `/models/:id/edit` | `model:update` |
| `/models/providers` | `provider:list`（见 provider-plan） |
| 菜单"模型管理" | `model:list` 或 `provider:list` |
| "添加模型"按钮 | `model:create`，无权限不渲染 |
| 行内"编辑"按钮 | `model:update`，无权限不渲染 |
| 行内"删除"按钮 | `model:delete`，无权限不渲染 |
| 行内"测试"入口 | `model:list`（路由权限），只读角色可见但不含写操作。口径说明：AC-10 的"测试入口"指 `provider:test`/`tool:test`/`knowledge:test` 等写操作型测试；`/models/:id/test` 是 FR-C3 定义的只读页面，由 `model:list` 控制 |

业务 403 提示不登出、不跳转登录；前端权限判断口径 `is_superuser || permissions.includes(code)`。

---

## 3. UI 设计（静态原型）

### 3.1 原型清单

| 原型文件 | 页面 | 变更 |
|---|---|---|
| `docs/ui/v3_models.html` | 模型管理列表 | 补充权限态：`operator` 只读视角隐藏"添加/编辑/删除"；表格列、能力徽标、价格展示、状态徽标与一期一致 |
| `docs/ui/v3_models.html`（扩展区块） | 添加/编辑模型表单 | 表单字段设计：名称、模型标识、供应商下拉、能力标签多选、上下文长度、价格、货币、默认模型开关、描述；校验提示 |
| `docs/ui/v13_model_test.html`（规划） | 模型测试页 | 选择/展示模型信息、测试输入区与结果展示区（只读页，无写操作权限要求之外的元素） |
| `docs/ui/v3_models.html` 供应商子页 | 供应商管理 | 由 provider-plan 负责 |

### 3.2 模型管理列表页（`/models`）

```text
┌─ 模型管理 ──────────────────────────────────────────────────────────┐
│ 说明文字：管理可用的语言模型及其供应商、能力与价格配置                 │
│ [ 搜索模型名称/标识...        ]                    [ + 添加模型 ]    │
│ ┌──────────────────────────────────────────────────────────────┐    │
│ │ 模型名称        │ Model ID │ 供应商  │ 能力       │ 上下文 │ 价格 │ 状态 │ 操作│
│ │ GPT-4o          │ gpt-4o   │ OpenAI  │ [视觉][工具]│ 128K   │ $5/$15│ 可用 │ [测试][编辑][删除]│
│ │ Claude 3.5 Sonnet│ claude… │ Anthropic│ [流式]     │ 200K   │ $3/$15│ 可用 │ [测试][编辑][删除]│
│ └──────────────────────────────────────────────────────────────┘    │
│ 共 N 条                                         [上一页] 1 2 [下一页]│
└─────────────────────────────────────────────────────────────────────┘
```

| 元素/交互 | 权限与规则 |
|---|---|
| 页面访问 | 需 `model:list`；无权限显示无权限访问页 |
| 搜索框 | 关键字分页搜索；防抖/回车触发 |
| 添加模型按钮 | `model:create`；无权限不渲染；跳转 `/models/create` |
| 编辑按钮 | `model:update`；无权限不渲染；跳转 `/models/:id/edit` |
| 删除按钮 | `model:delete`；无权限不渲染；确认弹窗提示影响 Agent 绑定；成功后刷新 |
| 测试入口 | 跳转 `/models/:id/test`（页面权限 `model:list`） |
| 能力徽标 | function_call/vision/streaming 等以标签展示；无能力显示"常规" |
| 状态徽标 | available（可用/绿）、unavailable（不可用/灰）、rate_limited（限流/黄） |
| 只读视角（`operator`） | 仅可见列表、搜索、测试入口；添加/编辑/删除按钮不渲染 |
| 加载/空态/失败 | 加载占位；空列表提示；失败提示与重试 |

### 3.3 添加/编辑模型表单（`/models/create`、`/models/:id/edit`）

```text
┌─ 添加模型 ─────────────────────────────────────┐
│ 模型名称    [ 如 GPT-4o                    ]   │
│ 模型标识    [ 如 gpt-4o（唯一）             ]   │
│ 所属供应商  [ 请选择供应商              ▼  ]   │
│ 能力标签    ☑ function_call ☑ vision ☐ streaming│
│ 上下文长度  [ 128000                       ]   │
│ 输入价格    [ 5.0        ]  输出价格 [ 15.0 ]   │
│ 货币        [ USD                      ▼  ]   │
│ 默认模型    ☐ 设为默认模型                     │
│ 描述        [ 可选                          ]   │
│ [错误提示（条件显示）]                           │
│                            [取消]  [保存]      │
└────────────────────────────────────────────────┘
```

| 交互/校验 | 设计 |
|---|---|
| 必填校验 | 名称、模型标识、供应商；上下文长度正整数；价格非负数字 |
| 供应商选项 | 加载供应商列表依赖 `GET /providers`（`provider:list`）。按 platform-plan 2.5：建议 `model:create`/`model:update` 配套授予 `provider:list`；缺少 `provider:list` 时下拉展示空态与明确提示（如"缺少 provider:list 权限，无法加载供应商列表"），表单禁用提交并说明原因，不白屏、不静默 403 |
| 编辑回显 | 通过 `GET /models/{id}` 回显；后端 `ModelUpdate` 不含 `model_id` 与 `provider_id`（均不可修改）。一期前端编辑复用创建页且两个输入框均未禁用，**V2 前端将编辑态的 Model ID 与所属供应商字段设为只读/禁用**（明确的前端交互修正，不改变后端接口）；若需修改所属供应商，后续作为新增需求扩展后端 Schema |
| 保存中 | 禁用表单与按钮，显示"保存中..." |
| 成功 | 返回列表并提示成功；失败展示后端可读 `message` |

### 3.4 模型测试页（`/models/:id/test`）

```text
┌─ 模型测试：GPT-4o ────────────────────────┐
│ 模型信息卡：模型标识 / 供应商 / 能力 / 上下文 │
│ 测试输入：[ 输入测试提示词...           ]   │
│ [ 开始测试 ]（加载态）                      │
│ 结果区域：输出内容 / 耗时 / 错误提示         │
└────────────────────────────────────────────┘
```

- 仅 `model:list` 即可访问，不含任何写操作入口。
- 原型为静态展示（`docs/ui/v13_model_test.html`，实现阶段产出）。

### 3.5 视觉与交互规范

- 沿用 `v3_models.html` 设计令牌；表格固定表头、行悬停、徽标带文本。
- 仅 PC 布局，最小宽度 1280px；弹窗 Esc 关闭（提交中禁止关闭）。
- 可访问性：能力/状态不仅依赖颜色；表单错误与字段关联。

---

## 4. 数据库设计

### 4.1 概念模型（类图）

```mermaid
classDiagram
    class LLMModel {
      +int id
      +string name
      +string model_id
      +int provider_id
      +string capabilities
      +int context_length
      +string status
      +float input_price
      +float output_price
      +string currency
      +bool is_default
      +string description
      +providerName() string
    }
    class ModelProvider {
      +int id
      +string name
      +string type
    }
    class Agent {
      +int id
      +string name
      +int model_id
    }
    ModelProvider "1" --> "0..*" LLMModel : 提供
    LLMModel "0..1" --> "0..*" Agent : 被绑定(SET NULL)
    note "capabilities 对外为数组、存储为逗号分隔字符串；model_id 全局唯一"
```

### 4.2 物理模型（ER 图）

```mermaid
erDiagram
    MODEL_PROVIDERS ||--o{ MODELS : "1:N CASCADE"
    MODELS |o--o{ AGENTS : "1:N SET NULL"

    MODELS {
      bigint id PK "自增"
      varchar name "模型显示名称"
      varchar model_id UK "模型标识（全局唯一）"
      bigint provider_id FK "model_providers.id ON DELETE CASCADE"
      varchar capabilities "能力标签，逗号分隔，可空"
      int context_length "上下文窗口大小，默认 4096"
      varchar status "available/unavailable/rate_limited，默认 available"
      numeric input_price "输入价格/1K tokens，默认 0"
      numeric output_price "输出价格/1K tokens，默认 0"
      varchar currency "货币单位，默认 USD"
      boolean is_default "是否默认模型，默认 false"
      text description "描述，可空"
      datetime created_at
      datetime updated_at
    }
    MODEL_PROVIDERS {
      bigint id PK
      varchar name
      varchar type
      varchar status
      varchar endpoint
    }
    AGENTS {
      bigint id PK
      varchar name
      bigint model_id FK "models.id ON DELETE SET NULL，可空"
    }
```

### 4.3 约束、索引与升级要点

| 项 | 要求 |
|---|---|
| 唯一约束 | `models.model_id` UNIQUE（全局唯一模型标识） |
| 外键 | `provider_id` → `model_providers.id` `ON DELETE CASCADE`；`agents.model_id` → `models.id` `ON DELETE SET NULL` |
| 默认模型 | `is_default` 默认 false；默认模型的唯一性/切换规则保持一期实现 |
| 索引 | `provider_id` 一期无索引，V2 不新增（按 platform-plan 4.3 统一口径） |
| 表结构变更 | 本模块表结构无变更；平台级 `users.token_version`、`system_meta` 由 platform-plan 的 V2 Alembic 迁移创建；V2 不新增索引（统一口径见 platform-plan 4.3） |
| 种子数据 | 保留一期 10 个演示模型；升级不清空模型与供应商数据；`operator` 仅只读权限 |

---

## 5. 实施任务拆解

| 编号 | 任务 | 产出 | 依赖 |
|---|---|---|---|
| M-01 | 路由权限接入清单 | 5 个路由与 `require_permission` 映射表 | platform-plan P-03/P-05 |
| M-02 | 兼容性审查 | 分页搜索、详情、字段转换、唯一性冲突、默认模型规则保持一期语义 | 无 |
| M-03 | 删除影响与错误处理设计 | 模型删除对 Agent 的 `SET NULL` 影响提示；供应商不存在/模型标识冲突可读错误 | provider-plan |
| M-04 | 前端路由/菜单权限接入 | `/models`、`/models/create`、`/models/:id/edit`、`/models/:id/test` 权限映射；菜单显示条件与落点（platform-plan 2.5） | frontend-shell-plan |
| M-05 | 页面按钮权限接入清单 | 添加/编辑/删除/测试入口权限与隐藏规则；403 提示；缺 `provider:list` 时表单降级提示 | frontend-shell-plan |
| M-06 | 模型管理/测试页原型修订 | `docs/ui/v3_models.html` 列表与表单权限态；`docs/ui/v13_model_test.html`（实现阶段交付） | 无 |
| M-07 | 模块测试方案 | AC-05/06/07/10/14 及模型专项用例（第 6 章） | M-01~M-05 |

---

## 6. 测试与验收

| 验收编号 | 验证要点 |
|---|---|
| AC-05 | `operator` 调用 `POST /models`、`PUT /models/{id}`、`DELETE /models/{id}` 返回 403；`GET /models`、`GET /models/{id}` 正常 |
| AC-06 | 超管即使无 `model:*` 仍可访问全部模型接口 |
| AC-07 | 管理员调整 `operator` 角色权限后，下一次请求无需重新登录即生效（例如新增 `model:create` 后立即能创建模型） |
| AC-10 | 前端 `operator` 可见模型列表但看不到添加/编辑/删除按钮；缺少 `model:list` 且无 `provider:list` 时看不到"模型管理"菜单；直接访问 `/models/create` 显示无权限页 |
| AC-14 | 一期模型 CRUD、分页搜索、默认模型行为回归通过 |

模型模块专项用例：

1. 匿名访问全部接口 → 401；`operator` 读成功写 403；`admin` 全成功。
2. 创建模型：必填与类型校验；重复 `model_id` 返回可读错误；`provider_id` 不存在返回可读错误；成功响应含 `provider_name` 与数组形式 `capabilities`。
3. 更新模型：可更新名称、能力、上下文、状态、价格、默认标记等；更新不存在模型返回业务错误。
4. 删除模型：删除成功；关联 Agent 的 `model_id` 变为 NULL 而 Agent 仍存在；详情请求返回不存在。
5. 权限实时生效：同一 token 在角色权限变化前后行为切换。
6. 前端：只读视角隐藏写按钮；路由守卫拦截 `/models/create`、`/models/:id/edit`；403 提示不登出。
7. 前端权限组合：仅有 `model:create` 无 `provider:list` 时进入创建页，供应商下拉展示空态与缺失 `provider:list` 提示，表单禁用提交，不出现静默 403。

---

## 7. 风险与注意事项

| 风险 | 缓解 |
|---|---|
| 仅 `model:create` 的用户打开表单需要供应商列表而缺少 `provider:list` | 按 platform-plan 2.5：建议配套授予 `provider:list`；缺权限时下拉空态 + 缺失编码提示 + 禁用提交，避免"能进创建页但下拉接口 403"与静默失败 |
| 删除模型影响 Agent | 采用 `ON DELETE SET NULL`，前端提示，测试覆盖 Agent 仍存在 |
| 重复 `model_id` 触发数据库异常 | Service 层友好校验与提示 |
| 字段转换不一致（能力数组/字符串） | 保持 Service 转换约定，测试响应结构 |
| 漏加权限依赖 | 路由矩阵测试覆盖 5 个接口 |

---

## 8. 交付物清单

- 本次交付为计划文档，不包含实现代码或原型 HTML 文件
- 本文档：`docs/design/plans/model-plan.md`
- 关联文档：`provider-plan.md`、`agent-plan.md`、`platform-plan.md`、`frontend-shell-plan.md`
- 实现阶段（非本次）：模型接口权限接入、前端路由/按钮权限接入、模型列表/表单/测试页原型修订或新增、模型模块自动化测试
