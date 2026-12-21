# 知识库模块实施计划书（knowledge-plan）

> 文档版本：V1.0　编写日期：2026-12-17　依据：`docs/prd/PROJECT_SPEC_V2.md`（FR-B1、FR-B3、FR-B4、FR-C2/C3/C4、AC-05/07/10/14）
> 对应代码模块：`src/modules/knowledge/`；前端页面：`app/src/pages/knowledge/`（`/knowledge`、`/knowledge/create`、`/knowledge/:id`、`/knowledge/:id/documents`、`/knowledge/:id/segments`、`/knowledge/:id/test`）
> 模块定位：管理知识库、文档、分段与检索测试（RAG 基础数据）。V2 重点是细粒度权限接入（含 `knowledge:upload` 与 `knowledge:test` 独立编码）、文档上传接口权限迁移与前端权限控制。

---

## 1. 模块定位与范围

### 1.1 目标

| 编号 | 目标 |
|---|---|
| G-K1 | 知识库 15 个接口全部接入 `require_permission`，覆盖 `knowledge:list/create/update/delete/upload/test` |
| G-K2 | 文档上传接口由一期 `get_current_user` 升级为 `knowledge:upload` 权限校验（保留当前用户注入，沿用一期以 `str(user.id)` 记录 `uploaded_by`，行为向后兼容） |
| G-K3 | 细粒度操作映射：编辑配置/编辑分段=`knowledge:update`；删除知识库/文档/分段=`knowledge:delete`；上传/重试=`knowledge:upload`；检索测试=`knowledge:test` |
| G-K4 | 前端路由与按钮按权限矩阵接入；`operator` 只读（列表/详情/文档/分段查看），无任何写/上传/测试入口 |
| G-K5 | 保持一期路径、请求/响应结构、分页与级联删除语义 |

### 1.2 范围

- 接口（15 个）：
  - 知识库：`POST /knowledge-bases`、`GET /knowledge-bases`、`GET /knowledge-bases/{kb_id}`、`PUT /knowledge-bases/{kb_id}`、`PUT /knowledge-bases/{kb_id}/config`、`DELETE /knowledge-bases/{kb_id}`
  - 文档：`POST /knowledge-bases/{kb_id}/documents`、`GET /knowledge-bases/{kb_id}/documents`、`DELETE /knowledge-bases/{kb_id}/documents/{doc_id}`、`POST /knowledge-bases/{kb_id}/documents/{doc_id}/retry`、`GET /knowledge-bases/{kb_id}/documents/{doc_id}/segments`
  - 分段：`GET /knowledge-bases/{kb_id}/segments`、`PUT /knowledge-bases/{kb_id}/segments/{seg_id}`、`DELETE /knowledge-bases/{kb_id}/segments/{seg_id}`
  - 检索测试：`POST /knowledge-bases/{kb_id}/retrieval-test`
- 前端知识库相关 6 个页面路由的权限守卫与操作按钮权限控制。
- 知识库/文档/分段数据模型及级联关系说明。

### 1.3 非范围

- 真实向量化模型调用/Embedding 服务集成（保持一期处理逻辑/演示数据行为）。
- 检索测试算法实现：一期 `KnowledgeService.retrieval_test` 为 TODO 占位直接返回 `None`，V2 不实现检索算法、不改业务返回，仅接入权限与参数校验（详见 2.2）。
- MinIO 部署与服务端加密升级（沿用一期可选 MinIO；本地未启用时快速失败不阻塞启动）。
- 文档解析器/分段算法重写（沿用一期 `fixed/sentence/paragraph` 配置语义）。
- 数据权限（如按创建者限制可见知识库）。

### 1.4 架构约束（已确定）

- 前后端分离：React PC Web + FastAPI；接口前缀 `/api/v1/knowledge-bases`。
- 分层：api → service → repository → ORM model；Schema Pydantic v2。
- 响应外层 `{code, message, data}`；分页 `PageResult<T>`；文件上传使用 multipart/form-data。
- 授权依赖显式注入 `require_permission(code)`；超管特判放行；精确匹配、无通配；权限实时生效。
- 对象存储 MinIO 可选；本地 SQLite + fakeredis 可运行。

---

## 2. 架构设计

### 2.1 模块分层

| 层级 | 职责 | V2 变更点 |
|---|---|---|
| API | 15 个路由、权限依赖、统一响应 | 全部路由添加 `require_permission`；上传接口用权限依赖解析并返回当前用户，沿用一期以 `str(user.id)` 记录 `uploaded_by` |
| Schema | KnowledgeBase*/DocumentRead/Segment*/RetrievalTest* | 保持字段与校验（chunk_size 100–2000、chunk_overlap 0–500、top_k 1–20、similarity_threshold 0–1 等）；不改结构 |
| Service | 知识库/文档/分段 CRUD、计数维护、配置更新、重试、检索测试、MinIO 交互 | 保持业务规则；错误信息可读 |
| Repository | 分页查询、按 kb_id/doc_id 查询、删除 | 沿用/扩展既有实现 |
| Model | `KnowledgeBase`、`Document`、`Segment` | 无结构变更 |

### 2.2 接口与权限矩阵（15 个）

除 `/health` 外均省略前缀 `/api/v1`；知识库资源前缀 `/knowledge-bases`：

| 方法 | 路径 | 访问要求 | 前端操作 |
|---|---|---|---|
| GET | `/knowledge-bases` | `knowledge:list` | 知识库列表/分页搜索 |
| GET | `/knowledge-bases/{kb_id}` | `knowledge:list` | 知识库详情 |
| GET | `/knowledge-bases/{kb_id}/documents` | `knowledge:list` | 文档列表 |
| GET | `/knowledge-bases/{kb_id}/documents/{doc_id}/segments` | `knowledge:list` | 文档分段列表 |
| GET | `/knowledge-bases/{kb_id}/segments` | `knowledge:list` | 知识库分段列表 |
| POST | `/knowledge-bases` | `knowledge:create` | 创建知识库 |
| PUT | `/knowledge-bases/{kb_id}` | `knowledge:update` | 编辑知识库基本信息 |
| PUT | `/knowledge-bases/{kb_id}/config` | `knowledge:update` | 更新分段/检索配置 |
| PUT | `/knowledge-bases/{kb_id}/segments/{seg_id}` | `knowledge:update` | 编辑分段内容 |
| DELETE | `/knowledge-bases/{kb_id}` | `knowledge:delete` | 删除知识库（级联删除文档/分段） |
| DELETE | `/knowledge-bases/{kb_id}/documents/{doc_id}` | `knowledge:delete` | 删除文档（级联删除分段） |
| DELETE | `/knowledge-bases/{kb_id}/segments/{seg_id}` | `knowledge:delete` | 删除分段 |
| POST | `/knowledge-bases/{kb_id}/documents` | `knowledge:upload` | 上传文档（multipart） |
| POST | `/knowledge-bases/{kb_id}/documents/{doc_id}/retry` | `knowledge:upload` | 重试失败文档处理 |
| POST | `/knowledge-bases/{kb_id}/retrieval-test` | `knowledge:test` | 检索测试 |

规则：

- 匿名访问全部返回业务 401；已登录但缺权限返回业务 403。
- 上传文档：权限依赖解析出当前用户后，Service 仍需记录 `uploaded_by = str(当前用户 ID)`（沿用一期 `api.py` 的 `str(user.id)`）；不支持的文件类型（按一期 `allowed_mime` 白名单校验上传文件的 `content_type`（MIME 类型）：pdf、msword(doc)、docx、txt、markdown、html、csv、xls、xlsx；扩展名仅用于从 `file_name` 提取并写入 `file_type` 字段与展示，`doc/xls/xlsx` 也在一期支持范围内）返回业务错误 `code=43002`；缺少上传文件字段由全局 `RequestValidationError` 处理器统一返回 HTTP 200 + `code=400` 可读中文提示（2026-12-21 用户确认的显式 V2 变更：统一覆盖全部接口参数校验错误，不再保留一期默认 422）；一期未实现文件大小上限校验，V2 不新增 10MB 限制。
- 目标知识库/文档/分段不存在，或资源不属于路径中的知识库（如 doc_id 不属于 kb_id）返回可读业务错误。
- 检索测试请求 `{query, strategy, top_k, similarity_threshold}`：**一期 `KnowledgeService.retrieval_test` 为 TODO 占位实现，直接返回 `None`（响应 `data: null`）**。V2 只接入 `knowledge:test` 权限校验与参数校验，不实现检索算法、不改变业务返回行为；V2 验收不要求返回匹配结果或排序（实现检索能力属后续需求范围）。

### 2.3 知识库配置与计数语义（保持一期）

| 配置项 | 默认值 | 约束 |
|---|---|---|
| `embedding_model` | `text-embedding-ada-002` | 字符串 |
| `chunk_method` | `fixed` | fixed / sentence / paragraph |
| `chunk_size` | 500 | 100–2000 |
| `chunk_overlap` | 50 | 0–500 |
| `retrieval_strategy` | `hybrid` | vector / fulltext / hybrid |
| `top_k` | 5 | 1–20 |
| `similarity_threshold` | 0.7 | 0.0–1.0 |

- 知识库维护 `document_count`、`segment_count` 统计字段：文档增删、重试、分段增删时由 Service 更新计数（保持一期一致）。
- 知识库状态 `empty / ready / indexing / error`；文档状态 `pending / processing / completed / failed`，失败时记录 `error_message`，重试后按处理流程更新状态。
- 删除知识库/文档/分段使用数据库级联删除，同时保持计数一致。

### 2.4 前端页面权限接入

| 路由/元素 | 权限 |
|---|---|
| `/knowledge`、`/knowledge/:id`、`/knowledge/:id/documents`、`/knowledge/:id/segments` | `knowledge:list` |
| `/knowledge/create` | `knowledge:create` |
| `/knowledge/:id/test` | `knowledge:test` |
| 菜单"知识库" | `knowledge:list` |
| "新建知识库"按钮 | `knowledge:create`，无权限不渲染 |
| "编辑知识库"/"保存配置"按钮 | `knowledge:update`，无权限不渲染 |
| "编辑分段"按钮 | `knowledge:update`，无权限不渲染 |
| "删除知识库/删除文档/删除分段"按钮 | `knowledge:delete`，无权限不渲染 |
| "上传文档"按钮/上传控件 | `knowledge:upload`，无权限不渲染/不渲染上传区 |
| "重试"按钮（失败文档） | `knowledge:upload`，无权限不渲染 |
| "检索测试"入口（页面路由 `/knowledge/:id/test`） | `knowledge:test`；无此权限时隐藏入口且直接访问路由显示无权限页 |

- 业务 403 提示不登出、不跳转登录；前端权限判断 `is_superuser || permissions.includes(code)`。
- 只看 `knowledge:list` 的 `operator` 可浏览知识库、文档、分段，但看不到创建/编辑/删除/上传/重试/检索测试入口。

---

## 3. UI 设计（静态原型）

### 3.1 原型清单

| 原型文件 | 页面 | 变更 |
|---|---|---|
| `docs/ui/v5_kb.html` | 知识库管理（列表/详情/文档/分段/检索测试） | 补充权限态：`operator` 只读视角隐藏创建/编辑/配置/删除/上传/重试/编辑分段/检索测试入口；文档上传区与失败重试态；检索测试结果展示 |
| 现有 `v1`–`v9` 其他原型 | — | 菜单与系统管理由 frontend-shell-plan 统一规范 |

### 3.2 知识库列表页（`/knowledge`）

```text
┌─ 知识库 ────────────────────────────────────────────────────────────┐
│ 说明文字：管理文档知识库、分段策略与检索配置                           │
│ [ 搜索知识库名称...            ]                    [ + 新建知识库 ]  │
│ ┌───────────────────────────────────────────────────────────────┐   │
│ │ 名称         │ 描述        │ 向量模型      │ 文档数 │ 分段数 │ 状态  │ 操作              │
│ │ 产品帮助中心 │ 产品使用文档 │ text-embed…  │ 2      │ 4      │ 就绪  │ [文档][分段][测试][编辑][删除]│
│ │ 公司规章制度 │ 内部制度     │ text-embed…  │ 1      │ 2      │ 就绪  │ [文档][分段][测试][编辑][删除]│
│ └───────────────────────────────────────────────────────────────┘   │
│ 共 N 条                                          [上一页] 1 2 [下一页]│
└─────────────────────────────────────────────────────────────────────┘
```

| 元素/交互 | 权限与规则 |
|---|---|
| 页面访问 | 需 `knowledge:list`；无权限进入无权限访问页 |
| 搜索 | 关键字分页搜索；防抖/回车 |
| 新建知识库按钮 | `knowledge:create`；无权限不渲染；跳转 `/knowledge/create` |
| 文档/分段入口 | `knowledge:list` 可进入 |
| 测试入口 | `knowledge:test`；无权限不渲染；跳转 `/knowledge/:id/test` |
| 编辑按钮 | `knowledge:update`；无权限不渲染；编辑名称/描述/向量模型 |
| 删除按钮 | `knowledge:delete`；无权限不渲染；确认弹窗说明"删除后将同时删除全部文档与分段，不可恢复" |
| 状态徽标 | empty（空/灰）、ready（就绪/绿）、indexing（索引中/黄）、error（异常/红） |
| 只读视角（`operator`） | 仅可见列表、搜索、文档/分段入口；写操作与测试入口不渲染 |
| 加载/空态/失败 | 加载占位；空列表提示；失败提示与重试 |

### 3.3 创建知识库页（`/knowledge/create`）

```text
┌─ 新建知识库 ──────────────────────────────────────┐
│ 名称        [ 请输入知识库名称                   ]  │
│ 描述        [ 可选                               ]  │
│ ── 向量化与分段策略 ───────────────────────────    │
│ 向量模型    [ text-embedding-ada-002          ▼ ]  │
│ 分段方式    [ 固定长度                       ▼ ]  │
│ 分段大小    [ 500 ]  重叠大小 [ 50 ]              │
│ ── 检索策略 ───────────────────────────────────    │
│ 检索策略    [ 混合检索                       ▼ ]  │
│ Top K       [ 5 ]   相似度阈值 [ 0.7 ]            │
│ [错误提示（条件显示）]                              │
│                              [取消]  [保存]        │
└────────────────────────────────────────────────────┘
```

- 必填：名称；数值范围前端同步校验（分段大小 100–2000、重叠 0–500、Top K 1–20、阈值 0–1），最终以服务端校验为准。
- 保存中禁用；成功后进入详情或列表。

### 3.4 知识库详情页（`/knowledge/:id`）

```text
┌─ 知识库详情：产品帮助中心 ───────────────────────────────┐
│ 基本信息卡：名称/描述/状态/文档数/分段数/创建者/时间       │
│ 配置卡：向量模型/分段方式/分段大小/重叠/检索策略/TopK/阈值 │
│ 配置卡右上角：[编辑配置]（knowledge:update）              │
│ 区块入口：[文档管理] [分段管理] [检索测试(knowledge:test)] │
│ 危险区：[删除知识库]（knowledge:delete，红字确认弹窗）     │
└──────────────────────────────────────────────────────────┘
```

- 编辑配置弹窗/表单包含分段与检索全部字段，保存调用 `PUT /knowledge-bases/{id}/config`。
- 无 `knowledge:update`/`knowledge:delete`/`knowledge:test` 时对应按钮不渲染。
- 详情加载失败（不存在）展示错误与返回列表入口。

### 3.5 文档管理页（`/knowledge/:id/documents`）

```text
┌─ 文档管理：产品帮助中心 ─────────────────────────────────────┐
│ [ 上传文档 ]（knowledge:upload，无权限不渲染）                 │
│ ┌─────────────────────────────────────────────────────────┐ │
│ │ 文件名         │ 类型 │ 大小    │ 状态     │ 分段 │ 上传者 │ 操作          │
│ │ 快速入门指南.md │ md   │ 4.2 KB  │ 已完成   │ 2    │ admin │ [分段][删除]  │
│ │ 报销流程.pdf    │ pdf  │ 156 KB  │ 处理失败 │ 0    │ admin │ [重试][删除]  │
│ └─────────────────────────────────────────────────────────┘ │
│ 共 N 条                                      [上一页] 1 2 [下一页]│
└──────────────────────────────────────────────────────────────┘
```

| 元素/交互 | 权限与规则 |
|---|---|
| 上传文档 | `knowledge:upload`；点击打开文件选择/上传弹窗（支持类型与一期后端白名单一致：PDF/DOC/DOCX/TXT/MD/HTML/CSV/XLS/XLSX；一期无服务端大小上限校验，前端不写死 10MB 限制断言）；上传中显示加载；失败展示错误原因；成功后刷新列表 |
| 重试按钮 | 仅失败/可重试状态文档显示；`knowledge:upload`；点击后进入处理中状态并刷新 |
| 分段按钮 | `knowledge:list`；跳转文档分段列表 |
| 删除按钮 | `knowledge:delete`；确认弹窗说明将同时删除该文档所有分段 |
| 状态徽标 | pending（待处理/灰）、processing（处理中/蓝）、completed（已完成/绿）、failed（失败/红，展示错误信息悬浮/展开） |
| 错误信息 | 失败文档展示 `error_message` 摘要，可展开查看完整错误 |
| 只读视角 | `operator` 看不到上传区、重试按钮、删除按钮，仅可查看与进入分段 |

### 3.6 分段管理页（`/knowledge/:id/segments` 与文档分段）

```text
┌─ 分段管理：产品帮助中心 ──────────────────────────────────────┐
│ [文档筛选：全部文档 ▼]（可选）                                  │
│ ┌─────────────────────────────────────────────────────────┐ │
│ │ #  │ 所属文档       │ 内容摘要                  │ 字数 │ 命中 │ 操作        │
│ │ 1  │ 快速入门指南.md │ 辰光Agent平台是…          │ 96   │ 10   │ [编辑][删除] │
│ │ 2  │ 快速入门指南.md │ 快速创建第一个 Agent…     │ 88   │ 7    │ [编辑][删除] │
│ └─────────────────────────────────────────────────────────┘ │
│ 共 N 条                                      [上一页] 1 2 [下一页]│
└──────────────────────────────────────────────────────────────┘
```

| 元素/交互 | 权限与规则 |
|---|---|
| 页面访问 | `knowledge:list` |
| 分段列表 | 分页展示位置序号、所属文档、内容摘要（可点击展开全文）、字数、Token 数、命中次数 |
| 编辑按钮 | `knowledge:update`；弹窗/侧滑编辑分段正文，展示字数/Token 统计；保存调用 `PUT /knowledge-bases/{kb_id}/segments/{seg_id}`，成功后刷新 |
| 删除按钮 | `knowledge:delete`；确认弹窗说明不可恢复；删除后刷新并更新计数 |
| 只读视角 | `operator` 可查看分段内容，无编辑/删除按钮 |

### 3.7 检索测试页（`/knowledge/:id/test`）

```text
┌─ 检索测试：产品帮助中心 ──────────────────────────────────┐
│ 查询内容  [ 输入测试问题...                             ]  │
│ 检索策略  [ 混合检索 ▼ ]  Top K [ 5 ]  阈值 [ 0.7 ]        │
│ [ 开始检索 ]（knowledge:test，加载态）                      │
│ ── 结果 ───────────────────────────────────────────────    │
│ ┌ 得分 0.92  来源：快速入门指南.md  分段 #1 ────────────┐  │
│ │ 内容片段…                                              │  │
│ └────────────────────────────────────────────────────────┘  │
│ 空态：未找到匹配分段         失败态：错误提示 + 可重试       │
└───────────────────────────────────────────────────────────┘
```

- 页面路由 `/knowledge/:id/test` 需 `knowledge:test`；无权限不显示入口且直接访问显示无权限页。
- 跨模块权限组合：测试页可能需要基础知识库信息（`GET /knowledge-bases/{kb_id}`，`knowledge:list`）。按 platform-plan 2.5，建议 `knowledge:test` 配套授予 `knowledge:list`；缺少 `knowledge:list` 时页面展示缺失权限提示（含编码），不白屏、不跳登录页。
- 原型保留结果展示区设计（得分、来源文档、分段内容、空态/失败态）；**一期后端为占位实现（`data: null`），页面在 `data` 为空时展示空态，不将结果展示纳入 V2 功能验收**。

### 3.8 视觉与交互规范

- 沿用 `v5_kb.html` 设计令牌；表格固定表头、行悬停、状态徽标、分页控件统一。
- 仅 PC 布局，最小宽度 1280px；弹窗 Esc/取消关闭（提交/处理中禁止关闭）。
- 可访问性：状态同时以文本徽标呈现；上传控件有可读标签；错误提示与字段关联；对比度 ≥ 4.5:1。

---

## 4. 数据库设计

### 4.1 概念模型（类图）

```mermaid
classDiagram
    class KnowledgeBase {
      +int id
      +string name
      +string description
      +string status
      +int document_count
      +int segment_count
      +string embedding_model
      +string chunk_method
      +int chunk_size
      +int chunk_overlap
      +string retrieval_strategy
      +int top_k
      +float similarity_threshold
      +string created_by
      +documents() Document[]
    }
    class Document {
      +int id
      +int knowledge_base_id
      +string file_name
      +string file_type
      +string file_size
      +string minio_path
      +string status
      +int segment_count
      +int word_count
      +string error_message
      +string uploaded_by
      +datetime processed_at
      +segments() Segment[]
    }
    class Segment {
      +int id
      +int knowledge_base_id
      +int document_id
      +int position
      +string content
      +int word_count
      +int token_count
      +int hit_count
    }
    KnowledgeBase "1" --> "0..*" Document : 包含
    Document "1" --> "0..*" Segment : 分段
    KnowledgeBase "1" --> "0..*" Segment : 归属
    note "删除知识库级联删除文档与分段；删除文档级联删除分段"
```

### 4.2 物理模型（ER 图）

```mermaid
erDiagram
    KNOWLEDGE_BASES ||--o{ DOCUMENTS : "1:N ON DELETE CASCADE"
    DOCUMENTS ||--o{ SEGMENTS : "1:N ON DELETE CASCADE"
    KNOWLEDGE_BASES ||--o{ SEGMENTS : "1:N ON DELETE CASCADE"

    KNOWLEDGE_BASES {
      bigint id PK "自增"
      varchar name "知识库名称"
      varchar description "描述，可空"
      varchar status "empty/ready/indexing/error，默认 empty"
      int document_count "文档数量，默认 0"
      int segment_count "分段数量，默认 0"
      varchar embedding_model "向量化模型，默认 text-embedding-ada-002"
      varchar chunk_method "fixed/sentence/paragraph，默认 fixed"
      int chunk_size "分段大小 tokens，默认 500"
      int chunk_overlap "重叠大小 tokens，默认 50"
      varchar retrieval_strategy "vector/fulltext/hybrid，默认 hybrid"
      int top_k "返回结果数，默认 5"
      float similarity_threshold "相似度阈值，默认 0.7"
      varchar created_by "创建者，可空"
      datetime created_at
      datetime updated_at
    }
    DOCUMENTS {
      bigint id PK "自增"
      bigint knowledge_base_id FK "knowledge_bases.id ON DELETE CASCADE"
      varchar file_name "文件名"
      varchar file_type "扩展名：pdf/doc/docx/txt/md/html/csv/xls/xlsx（一期从文件名提取）"
      varchar file_size "文件大小（展示字符串），可空"
      varchar minio_path "MinIO 存储路径，可空"
      varchar status "pending/processing/completed/failed，默认 pending"
      int segment_count "分段数量，默认 0"
      int word_count "字数，默认 0"
      text error_message "错误信息，可空"
      varchar uploaded_by "上传者，可空"
      datetime processed_at "处理完成时间，可空"
      datetime created_at
      datetime updated_at
    }
    SEGMENTS {
      bigint id PK "自增"
      bigint knowledge_base_id FK "knowledge_bases.id ON DELETE CASCADE"
      bigint document_id FK "documents.id ON DELETE CASCADE"
      int position "在文档中的位置序号"
      text content "分段内容"
      int word_count "字数，默认 0"
      int token_count "Token 数，默认 0"
      int hit_count "检索命中次数，默认 0"
      datetime created_at
      datetime updated_at
    }
```

### 4.3 约束、索引与升级要点

| 项 | 要求 |
|---|---|
| 主键 | 三表主键均 `BigInteger().with_variant(Integer, "sqlite")` 自增 |
| 外键 | `documents.knowledge_base_id`、`segments.knowledge_base_id`、`segments.document_id` 均 `ON DELETE CASCADE` |
| 索引 | `documents.knowledge_base_id`、`segments.knowledge_base_id`、`segments.document_id` 一期均无索引，V2 不新增（按 platform-plan 4.3 统一口径） |
| 统计字段一致性 | `knowledge_bases.document_count/segment_count`、`documents.segment_count/word_count` 由 Service 在增删/处理/重试/编辑分段时维护，与明细数据保持一致 |
| 对象存储 | `minio_path` 记录 MinIO 对象路径；删除文档时可同步清理对象（保持一期行为）；MinIO 不可用时文件上传功能不可用但不阻塞应用启动 |
| 表结构变更 | 本模块表结构无变更；平台级 `users.token_version`、`system_meta` 由 platform-plan 的 V2 Alembic 迁移创建 |
| 种子数据 | 保留一期演示知识库/文档/分段（含 3 个知识库、4 个文档、8 个分段）；升级不清空业务数据 |

---

## 5. 实施任务拆解

| 编号 | 任务 | 产出 | 依赖 |
|---|---|---|---|
| K-01 | 路由权限接入清单 | 15 个路由与 6 个权限编码（list/create/update/delete/upload/test）逐条映射表 | platform-plan P-03/P-05 |
| K-02 | 文档上传权限迁移设计 | `POST /documents` 由 `get_current_user` 改为 `require_permission("knowledge:upload")` 并返回当前用户；沿用 `uploaded_by = str(user.id)`；兼容性说明 | platform-plan P-04, user-plan |
| K-03 | 细粒度操作映射审查 | 确认更新类、删除类、上传/重试、检索测试接口与权限编码一一对应；资源归属校验（kb/doc/segment） | K-01 |
| K-04 | 前端路由/菜单权限接入 | 6 个页面路由权限映射；菜单 `knowledge:list`；`/knowledge/create` 与 `/knowledge/:id/test` 守卫 | frontend-shell-plan |
| K-05 | 页面按钮权限接入清单 | 创建/编辑/配置/编辑分段/删除/上传/重试/检索测试入口映射、隐藏规则、403 提示 | frontend-shell-plan |
| K-06 | 知识库原型修订 | `docs/ui/v5_kb.html` 列表/详情/文档/分段/检索测试权限态与关键弹窗设计 | 无 |
| K-07 | 模块测试方案 | AC-05/06/07/10/14 及知识库专项用例（第 6 章） | K-01~K-05 |
| K-08 | 检索测试页权限组合与上传现状对齐 | 按 platform-plan 2.5 实现 `knowledge:test`+`knowledge:list` 降级提示；文件类型/大小断言与一期一致；`uploaded_by` 为 `str(user.id)` | K-02, K-04 |

---

## 6. 测试与验收

| 验收编号 | 验证要点 |
|---|---|
| AC-05 | `operator` 调用全部写接口（创建知识库、更新配置、编辑分段、删除知识库/文档/分段、上传文档、重试、检索测试）返回 403；调用 `GET /knowledge-bases` 等读接口正常 |
| AC-06 | 超管即使无 `knowledge:*` 权限仍可访问全部知识库接口 |
| AC-07 | 管理员给 `operator` 角色新增 `knowledge:upload` 后，下一次请求无需重新登录即可上传；移除后立即 403 |
| AC-10 | 前端 `operator` 可浏览知识库/文档/分段，但看不到新建/编辑/配置/删除/上传/重试/检索测试入口；缺少 `knowledge:list` 看不到菜单且直接访问 `/knowledge` 显示无权限页 |
| AC-14 | 一期知识库 CRUD、文档上传/重试、分段编辑/删除、检索测试回归通过 |

知识库模块专项用例：

1. 匿名访问 15 个接口全部 401。
2. `operator`：5 个 GET 读接口全部 200；其余 10 个写/上传/测试接口全部 403。
3. `admin`：全部 15 个接口正常访问。
4. 创建知识库：默认配置值正确；边界参数（chunk_size=100/2000、top_k=1/20、threshold=0/1）合法，越界拒绝。
5. 更新知识库基本信息 vs 更新配置：分别只修改对应字段，受影响权限均为 `knowledge:update`。
6. 上传文档：需要 `knowledge:upload`；成功创建文档记录且 `uploaded_by == str(当前用户ID)`；不在一期 `allowed_mime` 白名单的 `content_type` 被拒绝返回可读错误；支持类型覆盖 9 种 MIME（含 doc/xls/xlsx），`file_type` 入库为文件名扩展名；一期无大小上限校验，不设超限拒绝断言；重试接口更新状态。
7. 分段：列表分页与文档过滤正确；编辑分段正文成功并更新字数/Token；删除分段后计数更新。
8. 删除知识库/文档：级联删除关联文档/分段；后续查询返回不存在。
9. 检索测试：权限与参数校验生效——有 `knowledge:test` 可调用、无权限 403、非法参数按一期校验拒绝；一期返回 `data: null`（占位实现），V2 不断言结果列表/排序（不实现检索算法）。
10. 前端：只读视角隐藏写/上传/测试入口；路由守卫拦截 `/knowledge/create`、`/knowledge/:id/test`；403 提示不登出。
11. 前端权限组合：仅有 `knowledge:test` 无 `knowledge:list` 时访问测试页，页面展示缺失 `knowledge:list` 提示，不白屏、不跳登录页。

---

## 7. 风险与注意事项

| 风险 | 缓解 |
|---|---|
| 上传接口替换依赖导致 `uploaded_by` 丢失 | 权限依赖解析出当前用户后沿用一期以 `str(user.id)` 记录 `uploaded_by`；测试校验 |
| 细粒度权限映射错误（update/delete/upload/test 混用） | 按 PRD 4.2.3 逐条映射并纳入路由矩阵自动化测试 |
| 分段/文档归属未校验导致越权跨知识库操作 | Service 校验资源属于路径知识库；测试覆盖不匹配 doc_id/kb_id 场景 |
| 计数字段与实际明细不一致 | 增删/重试/编辑分段统一经 Service 事务维护；测试校验 |
| 删除知识库误删数据 | 确认弹窗强提示 + 级联删除测试 |
| 仅有 `knowledge:test` 无 `knowledge:list` 用户测试页取不到详情 | 按 platform-plan 2.5：建议 `knowledge:test` 配套授予 `knowledge:list`；缺少详情数据权限时页面给出缺失编码提示，不白屏、不静默 403（路由权限仍按 PRD 为 `knowledge:test`） |
| MinIO 未部署导致上传失败 | 应用启动不阻塞；上传失败返回可读错误；本地可用演示数据验证其余功能 |
| 检索测试一期为占位返回 null | 计划明确仅做权限/参数接入与页面空态设计，不扩为检索算法实现，避免 V2 验收失败或范围蔓延 |

---

## 8. 交付物清单

- 本次交付为计划文档，不包含实现代码或原型 HTML 文件
- 本文档：`docs/design/plans/knowledge-plan.md`
- 关联文档：`platform-plan.md`、`frontend-shell-plan.md`、`role-plan.md`
- 实现阶段（非本次）：知识库接口权限接入与上传权限迁移、前端路由/按钮权限接入、知识库原型修订、知识库模块自动化测试
