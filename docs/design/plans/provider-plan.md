# 模型供应商模块实施计划书（provider-plan）

> 文档版本：V1.0　编写日期：2026-12-17　依据：`docs/prd/PROJECT_SPEC_V2.md`（FR-B1、FR-B3、FR-B4、FR-C2/C3/C4、AC-05/07/10/14）
> 对应代码模块：`src/modules/provider/`；前端页面：`app/src/pages/model/Providers.tsx`（路由 `/models/providers`）
> 模块定位：管理大模型供应商接入信息（OpenAI/Anthropic/阿里云/Azure/本地/自定义等）与连接测试。V2 重点是将供应商接口纳入功能权限体系，并在前端按权限控制菜单/路由/按钮。

---

## 1. 模块定位与范围

### 1.1 目标

| 编号 | 目标 |
|---|---|
| G-Pv1 | 供应商 6 个接口全部接入 `require_permission`：`provider:list/create/update/delete/test` |
| G-Pv2 | 保持一期路径、请求/响应结构与分页约定不变（`ResponseSchema`、`PageResult`） |
| G-Pv3 | 前端"模型管理"菜单在拥有 `model:list` 或 `provider:list` 时显示；`/models/providers` 路由需 `provider:list`；写操作按钮按权限隐藏 |
| G-Pv4 | `provider:test` 作为独立权限编码，测试连接操作受权限控制 |
| G-Pv5 | 权限变更实时生效（角色调整后下一次请求即按新权限判定） |

### 1.2 范围

- 接口：`GET /providers`、`GET /providers/{provider_id}`、`POST /providers`、`PUT /providers/{provider_id}`、`DELETE /providers/{provider_id}`、`POST /providers/{provider_id}/test`。
- 供应商前端页面（模型管理-供应商管理子页）权限控制与原型设计。
- 供应商数据模型及与模型（`models`）的级联关系说明。

### 1.3 非范围

- 模型管理接口与页面（见 model-plan）。
- 真实调用供应商大模型 API 的推理/对话能力。
- API 密钥加密方案升级（非 V2 明确需求；本期仅保证不向前端返回明文密钥并在原型中掩码展示）。
- 数据权限（如"只能管理自己创建的供应商"）。

### 1.4 架构约束（已确定）

- 前后端分离：React PC Web + FastAPI；接口前缀 `/api/v1/providers`。
- 分层：api → service → repository → ORM model；Schema Pydantic v2。
- 响应外层保持 `{code, message, data}`，业务异常 `BizException` 返回 HTTP 200。
- 权限依赖显式注入 `require_permission("<code>")`；超管特判放行；编码精确匹配。

---

## 2. 架构设计

### 2.1 模块分层

| 层级 | 职责 | V2 变更点 |
|---|---|---|
| API | 路由、权限依赖、统一响应 | 6 个路由逐一添加 `require_permission` |
| Schema | ProviderCreate/Update/Read | 保持字段与响应结构；响应不包含 `api_key` 明文（现状 `ProviderRead` 不含密钥，保持不变） |
| Service | 供应商 CRUD、连接测试（不计算 `model_count`，保持一期现状） | 连接测试返回结果结构保持兼容；业务错误可读 |
| Repository | 分页查询、详情、删除 | 沿用 `BaseRepository` / 既有实现 |
| Model | `ModelProvider` ORM | 无结构变更 |

### 2.2 接口与权限矩阵

除 `/health` 外均省略前缀 `/api/v1`：

| 方法 | 路径 | 访问要求 | 前端对应操作 |
|---|---|---|---|
| GET | `/providers` | `provider:list` | 供应商列表/分页搜索 |
| GET | `/providers/{provider_id}` | `provider:list` | 详情（编辑回显） |
| POST | `/providers` | `provider:create` | 新建供应商 |
| PUT | `/providers/{provider_id}` | `provider:update` | 编辑供应商 |
| DELETE | `/providers/{provider_id}` | `provider:delete` | 删除供应商 |
| POST | `/providers/{provider_id}/test` | `provider:test` | 测试连接 |

规则：

- 匿名访问全部返回业务 `code=401`；已登录但缺权限返回 `code=403`。
- 目标供应商不存在返回资源不存在类业务错误（可读）。
- 删除供应商会级联删除其下模型（数据库 `ON DELETE CASCADE`）；前端删除确认弹窗需明确提示影响。
- 测试连接失败以业务响应/测试结果结构返回，不抛出未处理异常（保持一期行为兼容）。
- 连接测试结果变更对 `status` 字段的影响保持一期行为，不在 V2 改变接口语义。

### 2.3 分页与搜索（保持一期）

- `GET /providers` 支持 `PageParams`（`page`、`page_size`、`keyword`）分页查询，响应为 `PageResult<ProviderRead>`（`items`、`total`、`page`、`page_size`）。
- `ProviderRead` 含 `model_count`；**现状说明**：一期 Service 未计算该字段，返回值恒为默认值 0（代码注释与实现不一致）。V2 保持一期接口行为，不新增统计逻辑；前端原型的"模型数量"列展示该字段（当前恒为 0）或标注未统计，避免虚构数据。
- 关键字匹配供应商名称/类型（一期 `ProviderRepository.SEARCH_FIELDS` 仅含 name、type，保持一期约定）。

### 2.4 权限实时生效

- 每次请求由授权依赖从数据库加载当前用户及角色权限，管理员调整角色权限或用户角色后无需重新登录，下一次请求立即生效。
- 前端菜单与按钮权限依赖 `/users/me`；刷新页面或重新登录后前端反映最新权限。

### 2.5 前端页面权限接入

| 元素 | 权限 |
|---|---|
| 菜单"模型管理" | `model:list` 或 `provider:list`（见 frontend-shell-plan 2.4） |
| 路由 `/models/providers` | `provider:list` |
| 供应商列表/搜索/分页 | `provider:list`（接口强制） |
| "新建供应商"按钮 | `provider:create`，无权限不渲染 |
| "编辑"按钮 | `provider:update`，无权限不渲染 |
| "删除"按钮 | `provider:delete`，无权限不渲染 |
| "测试连接"按钮 | `provider:test`，无权限不渲染 |

业务 403 处理：展示后端 `message` 提示，不登出、不跳转登录页。

---

## 3. UI 设计（静态原型）

### 3.1 原型清单

| 原型文件 | 页面 | 变更 |
|---|---|---|
| `docs/ui/v3_models.html` | 模型管理（含"供应商管理"子页） | 在现有原型基础上补充供应商子页视图：供应商卡片/表格、新建/编辑弹窗、测试连接结果反馈、删除确认；按权限隐藏写操作入口；`operator` 只读态 |
| `docs/ui/v1_dashboard.html` 等 | 公共布局 | 菜单显示条件由 frontend-shell-plan 统一规范（模型管理菜单在仅有 `provider:list` 时仍显示） |

### 3.2 供应商管理页面（`/models/providers`）

```text
┌─ 模型管理 / 供应商管理 ─────────────────────────────────────────────┐
│ 说明文字：管理大模型供应商接入信息与连接状态                          │
│ [ 搜索供应商名称...            ]                  [ + 新建供应商 ]  │
│ ┌────────────┬──────────┬──────────┬────────────┬──────┬────────┐ │
│ │ 供应商名称 │ 类型     │ 端点     │ 模型数量   │ 状态 │ 操作   │ │
│ │ OpenAI     │ openai   │ https…   │ 0          │ 已连接│ [测试][编辑][删除]│
│ │ Anthropic  │ anthropic│ https…   │ 0          │ 已连接│ [测试][编辑][删除]│
│ └────────────┴──────────┴──────────┴────────────┴──────┴────────┘ │
│ 共 N 条                                        [上一页] 1 2 [下一页]│
└───────────────────────────────────────────────────────────────────┘
```

| 元素/交互 | 权限与规则 |
|---|---|
| 页面访问 | 路由需 `provider:list`；无权限进入无权限访问页 |
| 搜索栏 | 关键字分页查询；回车/防抖触发；清空恢复默认列表 |
| 新建供应商按钮 | `provider:create`；无权限不渲染；弹窗字段：名称、类型（下拉：openai/anthropic/aliyun/azure/local/custom）、API 端点、API 密钥（密码输入框，可空）、描述 |
| 测试连接按钮 | `provider:test`；无权限不渲染；点击后按钮加载态，展示成功/失败结果（成功绿色提示、失败红色提示与原因），不阻塞页面 |
| 编辑按钮 | `provider:update`；回显详情；API 密钥不回显明文（留空表示不修改，掩码占位展示） |
| 删除按钮 | `provider:delete`；确认弹窗提示"删除供应商将同时删除其关联模型，且不可恢复"；确认后刷新列表 |
| 状态徽标 | 已连接（绿）/未连接（灰）/异常（红），颜色 + 文本双重标识 |
| 只读视角（`operator`） | 有 `provider:list`：可查看列表与搜索，无新建/编辑/删除/测试按钮 |
| 加载/空态/失败态 | 列表加载占位；空列表提示"暂无供应商"；请求失败展示错误提示与重试 |

### 3.3 新建/编辑供应商弹窗

```text
┌─ 新建供应商 / 编辑供应商 ───────────────┐
│ 供应商名称  [ 请输入名称             ]  │
│ 供应商类型  [ openai              ▼ ]  │
│ API 端点    [ https://...            ]  │
│ API 密钥    [ ••••••••••（密码）     ]  │
│ 描述        [ 可选                   ]  │
│ [错误提示（条件显示）]                   │
│                       [取消]  [保存]    │
└─────────────────────────────────────────┘
```

- 必填：名称、类型、端点；密钥可空；简单校验 URL 格式；保存中禁用按钮显示"保存中..."；成功关闭并刷新。
- 仅 PC 布局；弹窗 Esc/取消关闭（提交中禁止关闭）；错误文字红色紧邻表单。

### 3.4 视觉与交互规范

- 延续 `v3_models.html` 设计令牌（主色 `#2563EB`、边框 `#E2E8F0`、圆角 8px/6px）。
- 状态、类型使用徽标；操作按钮图标化并带 title；表格固定表头、悬停高亮。
- 可访问性：徽标同时提供文本；表单控件有可读 label；对比度 ≥ 4.5:1。
- 仅桌面端，最小宽度 1280px；无移动端设计。

---

## 4. 数据库设计

### 4.1 概念模型（类图）

```mermaid
classDiagram
    class ModelProvider {
      +int id
      +string name
      +string type
      +string status
      +string endpoint
      +string api_key
      +string description
      +int modelCount() int
    }
    class LLMModel {
      +int id
      +string name
      +string model_id
      +int provider_id
      +string status
    }
    ModelProvider "1" --> "0..*" LLMModel : 提供模型
    note "删除供应商级联删除其下模型；ProviderRead 不返回 api_key 明文"
```

### 4.2 物理模型（ER 图）

```mermaid
erDiagram
    MODEL_PROVIDERS ||--o{ MODELS : "1:N ON DELETE CASCADE"

    MODEL_PROVIDERS {
      bigint id PK "自增"
      varchar name "供应商名称"
      varchar type "openai/anthropic/aliyun/azure/local/custom"
      varchar status "connected/disconnected/error，默认 disconnected"
      varchar endpoint "API 端点地址"
      text api_key "API密钥，可空（不返回前端）"
      varchar description "描述，可空"
      datetime created_at "创建时间"
      datetime updated_at "更新时间"
    }
    MODELS {
      bigint id PK "自增"
      varchar name "模型显示名称"
      varchar model_id UK "模型标识，唯一"
      bigint provider_id FK "model_providers.id ON DELETE CASCADE"
      varchar capabilities "能力标签，逗号分隔"
      int context_length "上下文窗口大小"
      varchar status "available/unavailable/rate_limited"
      numeric input_price "输入价格"
      numeric output_price "输出价格"
      varchar currency "货币单位"
      boolean is_default "是否默认模型"
      text description "描述"
      datetime created_at
      datetime updated_at
    }
```

### 4.3 约束、索引与升级要点

| 项 | 要求 |
|---|---|
| 主键 | `model_providers.id`：`BigInteger().with_variant(Integer, "sqlite")` 自增 |
| 外键 | `models.provider_id` → `model_providers.id`，`ON DELETE CASCADE`（删除供应商级联删除模型） |
| 唯一约束 | 数据库无额外唯一约束（保持一期），但创建供应商时 Service 已按名称查重（重复返回 `code=40001`）；`models.model_id` 唯一（由 model-plan 维护） |
| 敏感字段 | `api_key` 可空、不通过 API 响应返回；前端编辑时掩码显示；日志不打印密钥明文 |
| 表结构变更 | 本模块表结构无变更；平台级 `users.token_version`、`system_meta` 由 platform-plan 的 V2 Alembic 迁移创建 |
| 种子数据 | 保留一期演示供应商；种子升级不清空既有供应商与模型数据；新增权限仅影响 RBAC 数据 |

---

## 5. 实施任务拆解

| 编号 | 任务 | 产出 | 依赖 |
|---|---|---|---|
| Pv-01 | 路由权限接入清单 | 6 个路由与 `require_permission` 映射表；匿名/越权响应说明 | platform-plan P-03/P-05 |
| Pv-02 | 接口行为审查 | 确认分页搜索、详情、删除级联提示、连接测试返回结构保持一期兼容 | 无 |
| Pv-03 | 前端菜单与路由权限接入 | `/models/providers` 路由守卫需 `provider:list`；模型管理菜单显示条件 `model:list 或 provider:list` | frontend-shell-plan |
| Pv-04 | 页面按钮权限接入清单 | 新建/编辑/删除/测试连接按钮映射与隐藏规则；403 提示 | frontend-shell-plan |
| Pv-05 | 供应商子页原型设计 | `docs/ui/v3_models.html` 供应商管理视图、弹窗、测试结果、只读视角 | 无 |
| Pv-06 | 权限实时生效验证方案 | 角色权限调整后不重新登录立即判定用例 | role-plan |
| Pv-07 | 模块测试方案 | AC-05/07/10/14 及供应商专项用例（第 6 章） | Pv-01~Pv-05 |
| Pv-08 | 现状字段与菜单落点对齐 | `model_count` 恒为 0 的展示口径；仅有 `provider:list` 菜单落点 `/models/providers`（platform-plan 2.5）与用例 | provider-plan 2.3, frontend-shell-plan |

---

## 6. 测试与验收

| 验收编号 | 验证要点 |
|---|---|
| AC-05 | `operator` 调用 `POST /providers`、`PUT /providers/{id}`、`DELETE /providers/{id}`、`POST /providers/{id}/test` 返回 403；`GET /providers`、`GET /providers/{id}` 正常 |
| AC-06 | 超管即使未绑定 `provider:*` 权限仍可访问全部供应商接口 |
| AC-07 | 管理员给 `operator` 角色新增 `provider:create` 后，其下一次请求无需重新登录即可成功创建；移除后下一次请求返回 403 |
| AC-10 | 前端 `operator` 可进入供应商列表但看不到新建/编辑/删除/测试入口；缺少 `model:list` 与 `provider:list` 的用户看不到"模型管理"菜单；仅有 `provider:list` 的用户点击"模型管理"菜单跳转 `/models/providers` 并可正常访问，直接访问 `/models` 显示无权限访问页 |
| AC-14 | 一期供应商 CRUD、连接测试、分页回归通过 |

供应商模块专项用例：

1. 匿名访问全部供应商接口 → 401。
2. `operator` 读成功、写与测试 403；`admin` 全部成功。
3. 创建供应商：必填校验、成功返回 `ProviderRead`（不含 `api_key`）；列表可查到。
4. 更新供应商：部分字段更新生效；不泄露密钥。
5. 删除供应商：成功后其关联模型被级联删除；详情返回不存在。
6. 连接测试：成功/失败均返回可读结果，不返回 500 未处理异常；需要 `provider:test` 权限。
7. 分页搜索：页大小、关键字、总数正确。
8. 前端：只读视角按钮不渲染；删除确认弹窗含级联删除提示；403 提示不登出。

---

## 7. 风险与注意事项

| 风险 | 缓解 |
|---|---|
| 删除供应商误删关联模型 | 数据库级联语义明确，删除确认弹窗强提示；测试覆盖级联结果 |
| API 密钥泄漏到响应/日志/原型 | Schema 不返回密钥；日志脱敏不打印；原型掩码展示 |
| 仅按 `model:list` 控制页面导致仅有 `provider:list` 的用户无法进入供应商页 | 按 FR-C2 特殊处理菜单可见条件，子页分别校验 `provider:list` |
| 连接测试耗时阻塞页面 | 前端测试按钮加载态与独立结果反馈；后端超时处理保持既有行为 |
| 漏加 `provider:test` 权限 | 路由矩阵测试覆盖 6 个接口与 5 个权限编码映射 |

---

## 8. 交付物清单

- 本次交付为计划文档，不包含实现代码或原型 HTML 文件
- 本文档：`docs/design/plans/provider-plan.md`
- 关联文档：`model-plan.md`、`platform-plan.md`、`frontend-shell-plan.md`、`role-plan.md`
- 实现阶段（非本次）：供应商路由权限接入、前端权限控制接入、供应商子页原型修订/页面、供应商模块自动化测试
