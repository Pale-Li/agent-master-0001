# Prompt 管理模块实施计划书（prompt-plan）

> 文档版本：V1.0　编写日期：2026-12-17　依据：`docs/prd/PROJECT_SPEC_V2.md`（FR-B1、FR-B3、FR-B4、FR-C2/C3/C4、AC-05/07/10/14）
> 对应代码模块：`src/modules/prompt/`；前端页面：`app/src/pages/prompt/`（`/prompts`、`/prompts/create`、`/prompts/:id/edit`、`/prompts/:id/versions`）
> 模块定位：管理 Prompt 模板、变量定义与版本发布/回滚。V2 重点是接口权限接入（含发布/回滚独立权限 `prompt:publish`）与前端权限控制。

---

## 1. 模块定位与范围

### 1.1 目标

| 编号 | 目标 |
|---|---|
| G-Pr1 | Prompt 8 个接口全部接入 `require_permission`：`prompt:list/create/update/delete/publish` |
| G-Pr2 | 保持一期接口路径、请求/响应结构与版本规则 |
| G-Pr3 | 发布与回滚统一使用 `prompt:publish` 权限；版本列表属于查看类使用 `prompt:list` |
| G-Pr4 | 前端路由与按钮权限控制：列表/版本页 `prompt:list`，创建 `prompt:create`，编辑 `prompt:update`，发布/回滚按钮 `prompt:publish` |
| G-Pr5 | 权限调整实时生效，删除 Prompt 级联删除版本快照 |

### 1.2 范围

- 接口：`GET /prompts`、`GET /prompts/{prompt_id}`、`GET /prompts/{prompt_id}/versions`、`POST /prompts`、`PUT /prompts/{prompt_id}`、`DELETE /prompts/{prompt_id}`、`POST /prompts/{prompt_id}/publish`、`POST /prompts/{prompt_id}/rollback`。
- 前端 Prompt 列表、创建/编辑、版本页权限控制与原型设计。
- Prompt 与 PromptVersion 数据模型、版本快照与回滚语义说明。

### 1.3 非范围

- Prompt 实际调用大模型执行/调试能力（V2 权限矩阵无该接口）。
- 提示词效果评估、A/B 测试等无后端模块页面。
- 数据权限。

### 1.4 架构约束（已确定）

- 前后端分离：React PC Web + FastAPI；接口前缀 `/api/v1/prompts`。
- 分层：api → service → repository → ORM model；Schema Pydantic v2。
- 响应外层 `{code, message, data}`；分页 `PageResult<T>`。
- 授权依赖显式注入 `require_permission(code)`；超管特判放行；精确匹配、无通配；每次请求加载权限实时生效。

---

## 2. 架构设计

### 2.1 模块分层

| 层级 | 职责 | V2 变更点 |
|---|---|---|
| API | 路由、权限依赖、响应包装 | 8 个路由逐一添加 `require_permission` |
| Schema | PromptCreate/Update/Read、PromptVersionRead、PublishRequest、RollbackRequest | 保持字段与校验（变量定义、标签等）；不改请求/响应结构 |
| Service | Prompt CRUD、版本创建/发布/回滚、当前版本维护 | 业务规则保持一期；权限仅通过 API 依赖控制 |
| Repository | 分页查询、详情（含版本）、删除 | 沿用 `BaseRepository` / 既有实现 |
| Model | `Prompt`、`PromptVersion` | 无结构变更 |

### 2.2 接口与权限矩阵

除 `/health` 外均省略前缀 `/api/v1`：

| 方法 | 路径 | 访问要求 | 前端对应操作 |
|---|---|---|---|
| GET | `/prompts` | `prompt:list` | Prompt 列表/分页搜索 |
| GET | `/prompts/{prompt_id}` | `prompt:list` | 详情/编辑回显 |
| GET | `/prompts/{prompt_id}/versions` | `prompt:list` | 版本历史页 |
| POST | `/prompts` | `prompt:create` | 创建 Prompt（初始 `version=v0.1`、`status=draft`，不生成版本快照） |
| PUT | `/prompts/{prompt_id}` | `prompt:update` | 编辑 Prompt 内容/元信息 |
| DELETE | `/prompts/{prompt_id}` | `prompt:delete` | 删除 Prompt |
| POST | `/prompts/{prompt_id}/publish` | `prompt:publish` | 发布新版本（changelog） |
| POST | `/prompts/{prompt_id}/rollback` | `prompt:publish` | 回滚到指定历史版本（version_id） |

规则：

- 匿名访问返回业务 401；已登录但缺权限返回业务 403。
- 查看类（含版本列表）统一 `prompt:list`；发布与回滚同属 `prompt:publish`。
- 目标 Prompt 不存在、版本不存在（回滚的 `version_id` 不属于该 Prompt 或不存在）返回可读业务错误。
- 删除 Prompt 级联删除 `prompt_versions`（`ON DELETE CASCADE`）。

### 2.3 版本管理语义（保持一期）

| 操作 | 行为 |
|---|---|
| 创建 | 新建 Prompt：`version=v0.1`、`status=draft`，**不创建 `PromptVersion` 快照**（与一期 `PromptService.create_prompt` 一致）；`created_by` 字段沿用一期传入值（现状接口未向 Service 传当前用户，可能为空；种子演示数据另有 v1.0 初始版本行，属数据初始化而非创建接口行为） |
| 编辑 | 更新 Prompt 内容与元信息（名称、描述、分类、标签、正文、变量）；是否自动生成新版本保持一期规则（一期为编辑更新当前记录，发布时生成版本快照——以既有实现为准，不在 V2 改变） |
| 发布 | 请求 `{changelog}`；生成当前内容的新版本快照，`is_current=true`，旧版本置为非当前；更新 Prompt 的 `version`、`status=published` |
| 版本列表 | 按版本 id 倒序返回该 Prompt 全部版本快照（内容、变更说明、是否当前、发布者、发布时间） |
| 回滚 | 请求 `{version_id}`；将目标版本设为当前（内容回到该版本快照，`is_current` 切换），返回更新后的 Prompt |
| 版本号 | 沿用语义化版本字符串（如 `v0.1`、`v1.0`、`v1.1` 等既有规则）；首次发布时按一期既有发布规则生成下一版本快照 |

### 2.4 前端页面权限接入

> 现状说明：`created_by`、`published_by` 字段保留在模型与响应中；一期 API 路由未向 Service 传递当前用户，通过接口创建/发布时这两个字段可能为空。V2 不将补齐这两个字段作为需求变更；若实现阶段选择复用 `require_permission` 返回的当前用户填充，需作为显式变更记录并补充测试（见 platform-plan P-04）。


| 路由/元素 | 权限 |
|---|---|
| `/prompts`、`/prompts/:id/versions` | `prompt:list` |
| `/prompts/create` | `prompt:create` |
| `/prompts/:id/edit` | `prompt:update` |
| 菜单"Prompt管理" | `prompt:list` |
| "新建 Prompt"按钮 | `prompt:create`，无权限不渲染 |
| "编辑"按钮 | `prompt:update`，无权限不渲染 |
| "删除"按钮 | `prompt:delete`，无权限不渲染 |
| "发布"按钮 | `prompt:publish`，无权限不渲染 |
| "回滚"按钮 | `prompt:publish`，无权限不渲染 |
| 版本历史入口 | `prompt:list` 可查看 |

- 业务 403 提示不登出、不跳登录；前端权限判断 `is_superuser || permissions.includes(code)`。
- Mock 模式保持一期现状，不纳入 V2 权限验收。

---

## 3. UI 设计（静态原型）

### 3.1 原型清单

| 原型文件 | 页面 | 变更 |
|---|---|---|
| `docs/ui/v4_prompts.html` | Prompt 管理列表 | 补充权限态：`operator` 只读视角隐藏新建/编辑/删除/发布/回滚入口；列设计含名称、分类、标签、版本、变量数、状态、操作 |
| `docs/ui/v4_prompts.html`（表单区块扩展） | Prompt 创建/编辑页 | 名称、描述、分类、标签、正文编辑器、变量定义列表（变量名/类型/描述/默认值/是否必填） |
| `docs/ui/v4_prompts.html`（版本区块扩展） | Prompt 版本历史页 | 版本时间线/列表：版本号、是否当前、变更说明、发布者、发布时间、内容预览与回滚按钮 |

### 3.2 Prompt 列表页（`/prompts`）

```text
┌─ Prompt 管理 ───────────────────────────────────────────────────────┐
│ 说明文字：管理提示词模板、变量与版本发布                              │
│ [ 搜索 Prompt 名称...          ]                    [ + 新建 Prompt ]│
│ ┌───────────────────────────────────────────────────────────────┐   │
│ │ 名称           │ 分类     │ 版本  │ 变量数 │ 标签      │ 状态   │ 操作              │
│ │ 智能客服助手   │ 客服     │ v1.0  │ 1      │ [客服]    │ 已发布 │ [版本][编辑][发布][删除]│
│ │ 代码审查专家   │ 开发     │ v1.0  │ 2      │ [代码]    │ 已发布 │ [版本][编辑][发布][删除]│
│ └───────────────────────────────────────────────────────────────┘   │
│ 共 N 条                                         [上一页] 1 2 [下一页]│
└─────────────────────────────────────────────────────────────────────┘
```

| 元素/交互 | 权限与规则 |
|---|---|
| 页面访问 | 需 `prompt:list`；无权限显示无权限访问页 |
| 搜索 | 关键字分页搜索；防抖/回车 |
| 新建 Prompt 按钮 | `prompt:create`；无权限不渲染；跳转 `/prompts/create` |
| 版本按钮 | 跳转 `/prompts/:id/versions`（`prompt:list` 可见） |
| 编辑按钮 | `prompt:update`；无权限不渲染 |
| 发布按钮 | `prompt:publish`；无权限不渲染；点击弹出变更说明（changelog）输入弹窗，确认后发布并刷新 |
| 删除按钮 | `prompt:delete`；无权限不渲染；确认弹窗说明"将同时删除全部历史版本" |
| 状态徽标 | draft（草稿/灰）、published（已发布/绿） |
| 标签 | 多个标签以徽标展示，超出折叠/换行 |
| 只读视角（`operator`） | 可见列表、搜索、版本；新建/编辑/发布/删除按钮不渲染 |
| 加载/空态/失败 | 加载占位；空列表"暂无 Prompt"；失败提示与重试 |

### 3.3 创建/编辑 Prompt 页

```text
┌─ 新建 Prompt / 编辑 Prompt ────────────────────────────────┐
│ 名称        [ 请输入 Prompt 名称                         ]  │
│ 分类        [ general                                  ▼ ]  │
│ 标签        [ 输入标签后回车添加                  ] [+ ]   │
│ 描述        [ 可选                                       ]  │
│ 正文内容    ┌──────────────────────────────────────────┐   │
│             │ 支持 {{变量名}} 占位符...                │   │
│             └──────────────────────────────────────────┘   │
│ 变量定义                                  [ + 添加变量 ]    │
│  ┌────────┬──────┬──────────┬────────┬──────┬──────┐      │
│  │ 变量名 │ 类型 │ 描述     │ 默认值 │ 必填 │ 操作 │      │
│  │ question│string│ 用户问题 │        │ ☑   │ 删除 │      │
│  └────────┴──────┴──────────┴────────┴──────┴──────┘      │
│ [错误提示（条件显示）]                                       │
│                                   [取消]  [保存]            │
└─────────────────────────────────────────────────────────────┘
```

| 交互/校验 | 设计 |
|---|---|
| 必填 | 名称、正文内容；变量名非空且不重复（可做基本校验，最终以服务端为准） |
| 正文辅助 | 提示可用 `{{变量名}}` 引用变量；展示字符数计数（可选，原型标注） |
| 变量类型 | string / number / boolean / text 下拉 |
| 保存 | 创建调用 `POST /prompts`，编辑调用 `PUT /prompts/{id}`；保存中禁用；成功后返回列表 |
| 错误 | 展示后端可读 `message`（如名称/内容缺失） |

### 3.4 版本历史页（`/prompts/:id/versions`）

```text
┌─ 版本历史：智能客服助手 ─────────────────────────────────┐
│ 当前版本：v1.0 ｜ 状态：已发布                            │
│ ┌────────────────────────────────────────────────────┐   │
│ │ ● v1.0  [当前]  发布者：admin  时间：2026-…         │   │
│ │   变更说明：初始版本                                │   │
│ │   [查看内容]                            [回滚到此版本]│   │
│ │ ○ v0.9  发布者：admin  时间：2026-…                 │   │
│ │   变更说明：…                          [回滚到此版本]│   │
│ └────────────────────────────────────────────────────┘   │
│                                          [返回列表]       │
└──────────────────────────────────────────────────────────┘
```

| 元素/交互 | 权限与规则 |
|---|---|
| 页面访问 | `/prompts/:id/versions` 需 `prompt:list` |
| 版本列表 | 显示版本号、当前标记、发布者、发布时间、变更说明；支持内容预览弹窗/展开 |
| 回滚按钮 | `prompt:publish`；无权限不渲染；当前版本不显示回滚按钮；确认弹窗后调用 `POST /prompts/{id}/rollback`；成功后刷新 |
| 回滚失败 | 展示可读错误（如版本不存在） |
| 只读视角（`operator`） | 可查看历史和内容，无回滚按钮 |

### 3.5 视觉与交互规范

- 沿用 `v4_prompts.html` 设计令牌；表格固定表头、行悬停、状态徽标、标签徽标。
- 仅 PC 布局，最小宽度 1280px；弹窗 Esc 关闭（提交中禁止关闭）。
- 可访问性：按钮具可读文本/标签；错误提示与字段关联；对比度 ≥ 4.5:1。

---

## 4. 数据库设计

### 4.1 概念模型（类图）

```mermaid
classDiagram
    class Prompt {
      +int id
      +string name
      +string description
      +string category
      +list tags
      +string content
      +list variables
      +string version
      +string status
      +string created_by
      +versions() PromptVersion[]
    }
    class PromptVersion {
      +int id
      +int prompt_id
      +string version
      +string content
      +string changelog
      +bool is_current
      +string published_by
      +datetime published_at
    }
    Prompt "1" --> "0..*" PromptVersion : 版本快照(按 id 倒序)
    note "发布/回滚切换 is_current；删除 Prompt 级联删除所有版本"
```

### 4.2 物理模型（ER 图）

```mermaid
erDiagram
    PROMPTS ||--o{ PROMPT_VERSIONS : "1:N ON DELETE CASCADE"

    PROMPTS {
      bigint id PK "自增"
      varchar name "Prompt 名称"
      varchar description "描述，可空"
      varchar category "分类，默认 general"
      json tags "标签数组，可空"
      text content "Prompt 正文内容"
      json variables "变量定义数组，可空"
      varchar version "当前版本号，默认 v0.1"
      varchar status "draft/published，默认 draft"
      varchar created_by "创建者，可空"
      datetime created_at
      datetime updated_at
    }
    PROMPT_VERSIONS {
      bigint id PK "自增"
      bigint prompt_id FK "prompts.id ON DELETE CASCADE"
      varchar version "版本号"
      text content "该版本内容快照"
      varchar changelog "变更说明，可空"
      boolean is_current "是否当前版本，默认 false"
      varchar published_by "发布者，可空"
      datetime published_at "发布时间，可空"
      datetime created_at
      datetime updated_at
    }
```

### 4.3 约束、索引与升级要点

| 项 | 要求 |
|---|---|
| 主键 | 两表主键均 `BigInteger().with_variant(Integer, "sqlite")` 自增 |
| 外键 | `prompt_versions.prompt_id` → `prompts.id` `ON DELETE CASCADE` |
| 索引 | `prompt_versions.prompt_id` 一期无索引，V2 不新增（按 platform-plan 4.3 统一口径）；版本列表按 `PromptVersion.id.desc()` 排序 |
| 当前版本约束 | 同一 Prompt 仅一个 `is_current=true` 版本（由 Service 事务保证；发布/回滚切换） |
| JSON 字段 | `tags`、`variables` 使用 JSON；响应转换为数组对象；`variables` 元素结构含 name/type/description/default_value/required |
| 表结构变更 | 本模块表结构无变更；平台级 `users.token_version`、`system_meta` 由 platform-plan 的 V2 Alembic 迁移创建 |
| 种子数据 | 保留一期 Prompt 与版本演示数据；升级不清空业务数据；新增权限仅影响 RBAC 数据 |

---

## 5. 实施任务拆解

| 编号 | 任务 | 产出 | 依赖 |
|---|---|---|---|
| Pr-01 | 路由权限接入清单 | 8 个路由与 `require_permission` 映射表（publish/rollback 同为 `prompt:publish`） | platform-plan P-03/P-05 |
| Pr-02 | 版本语义审查 | 确认创建/编辑/发布/回滚/版本列表行为与一期一致；当前版本唯一性说明 | 无 |
| Pr-03 | 前端路由/菜单权限接入 | `/prompts`、`/prompts/create`、`/prompts/:id/edit`、`/prompts/:id/versions` 权限映射；菜单 `prompt:list` | frontend-shell-plan |
| Pr-04 | 页面按钮权限接入清单 | 新建/编辑/删除/发布/回滚按钮与权限映射、隐藏规则、403 提示 | frontend-shell-plan |
| Pr-05 | Prompt 列表/表单/版本原型修订 | `docs/ui/v4_prompts.html` 权限态与页面区块设计 | 无 |
| Pr-06 | 模块测试方案 | AC-05/06/07/10/14 及 Prompt 专项用例（第 6 章） | Pr-01~Pr-04 |

---

## 6. 测试与验收

| 验收编号 | 验证要点 |
|---|---|
| AC-05 | `operator` 调用 `POST /prompts`、`PUT /prompts/{id}`、`DELETE /prompts/{id}`、`POST /prompts/{id}/publish`、`POST /prompts/{id}/rollback` 均返回 403；`GET /prompts`、`GET /prompts/{id}`、`GET /prompts/{id}/versions` 正常 |
| AC-06 | 超管即使无 `prompt:*` 权限仍可访问全部 Prompt 接口 |
| AC-07 | 管理员给 `operator` 角色新增 `prompt:publish` 后，下一次请求无需重新登录即可发布/回滚；移除后立即 403 |
| AC-10 | 前端 `operator` 可查看 Prompt 列表与版本，但看不到新建/编辑/删除/发布/回滚入口；缺少 `prompt:list` 看不到菜单且直接访问 `/prompts` 显示无权限页 |
| AC-14 | 一期 Prompt CRUD、版本发布/回滚回归通过 |

Prompt 模块专项用例：

1. 匿名访问全部接口 → 401；`operator` 读成功写/发布 403；`admin` 全成功。
2. 创建 Prompt：缺少名称/内容返回参数错误；成功后 `version=v0.1`、`status=draft`、版本列表为空（无初始快照，保持一期行为）；可查询详情；变量与标签正确回显。
3. 更新 Prompt：部分/全量字段更新生效；更新不存在 Prompt 返回业务错误。
4. 发布：首次发布按一期规则生成版本快照；后续发布新增版本快照且 `is_current=true` 唯一；Prompt 版本号与状态正确；变更说明保存。
5. 版本列表：按倒序返回全部版本、字段完整。
6. 回滚：回滚到历史版本后当前内容与 `is_current` 正确切换；无效 `version_id` 返回业务错误。
7. 删除：删除 Prompt 后其版本全部删除（数据库级联）。
8. 前端：只读视角按钮隐藏；版本页当前版本无回滚按钮；403 提示不登出。

---

## 7. 风险与注意事项

| 风险 | 缓解 |
|---|---|
| 发布/回滚权限误用 `prompt:update` | 明确接口与前端按钮统一使用 `prompt:publish`；路由矩阵测试校验 |
| 当前版本标记出现多个 true | Service 事务内先清除旧当前标记再设置新当前；测试校验唯一性 |
| 版本列表接口被误加 `prompt:publish` | 明确查看类接口统一 `prompt:list` |
| 删除 Prompt 误删版本 | 确认弹窗强提示 + 级联删除测试 |
| 仅 `prompt:list` 用户可进入创建页 | 前端路由守卫 `prompt:create` 拦截，直接输入 URL 显示无权限页 |
| Mock 模式与真实模式差异导致权限未生效验证 | 验收仅针对 `VITE_USE_MOCK=false`；Mock 保持既有行为 |

---

## 8. 交付物清单

- 本次交付为计划文档，不包含实现代码或原型 HTML 文件
- 本文档：`docs/design/plans/prompt-plan.md`
- 关联文档：`platform-plan.md`、`frontend-shell-plan.md`、`role-plan.md`
- 实现阶段（非本次）：Prompt 接口权限接入、前端路由/按钮权限接入、列表/表单/版本页原型修订、Prompt 模块自动化测试
