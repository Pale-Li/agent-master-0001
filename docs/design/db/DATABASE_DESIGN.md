# 辰光 Agent 平台数据库设计报告（V2）

| 项 | 内容 |
| --- | --- |
| 文档版本 | V1.0（对应产品需求 `PROJECT_SPEC_V2.md`） |
| 编写日期 | 2026-12-18 |
| 适用项目 | chenguang-agent-platform（后端 `src/` FastAPI + SQLAlchemy 2.0，前端 `app/` React） |
| 设计依据 | `docs/prd/PROJECT_SPEC_V2.md`、`docs/design/plans/*-plan.md`（13 份模块计划书）、现有 ORM 模型与 Alembic 迁移 |
| 数据库选型 | 关系型：生产 MySQL 8.0，当前开发 SQLite；NoSQL：Redis（开发阶段 fakeredis） |
| 交付物目录 | `docs/design/db/` |

## 1. 概述

本报告面向辰光 Agent 平台 V2（RBAC 认证与功能权限补强 + 一期业务基线）给出关系型数据库与缓存层的完整设计，覆盖 RBAC、模型供应商与模型、Prompt、知识库 RAG、工具、Agent 六大业务域，共 **16 张表、151 个字段、11 个外键、6 个唯一约束**，并给出 Redis 验证码缓存设计。

设计目标：

1. **完整承载 V2 需求**：44 项 `资源:操作` 权限编码、`admin` / `operator` 默认角色与账号、`users.token_version` 凭据版本、`system_meta` 升级标记表；支持 AC-03、AC-05、AC-09、AC-13 的验收要求。
2. **保持一期兼容**：保留一期全部业务表、字段语义与 `ON DELETE CASCADE / SET NULL` 行为；除 `users.token_version` 与 `system_meta` 外不新增表/列，不破坏既有接口。
3. **双数据库平滑演进**：开发阶段使用 SQLite（`chenguang.db`，由 SQLAlchemy ORM + Alembic 维护），上线切换 MySQL 8.0；字段类型与约束按 SQLite 可映射方式设计，见第 8 节。
4. **分层存储**：结构化业务数据落关系型数据库；短生命周期验证码放 Redis，不落库、不写日志。
5. **可交付、可校验**：提供可直接执行的 `script.sql`、`init_data.sql`，以及概念模型与物理模型 ER 图（PNG）与对应可编辑 HTML 源文件。

### 1.1 交付物清单

| 文件 | 说明 |
| --- | --- |
| `script.sql` | MySQL 8.0 建库与 16 张表建表脚本（InnoDB、utf8mb4、字段注释、主键/唯一键/外键） |
| `init_data.sql` | MySQL 8.0 初始化数据：44 项权限、角色、演示账号、角色权限、`system_meta` 与业务演示数据 |
| `DATABASE_DESIGN.md` | 本数据库设计报告（含概念模型、物理模型、数据字典、Redis 设计、迁移与运维说明） |
| `er-conceptual.html` / `er-conceptual.png` | 概念设计模型（ER Diagram）源文件与 3120×1880 高清 PNG |
| `er-physical.html` / `er-physical.png` | 物理设计模型（列级 Schema / ER Diagram）源文件与 5520×3000 高清 PNG |

> 两张 ER 图使用 Diagram Design 默认皮肤（用户确认选择），画布内容水平/垂直居中，PNG 由浏览器按 2x 缩放导出，满足高清展示要求。

## 2. 技术选型与总体架构

### 2.1 关系型数据库

| 环境 | 选型 | 说明 |
| --- | --- | --- |
| 生产 / 上线目标 | **MySQL 8.0**（InnoDB） | 数据库名 `chenguang`，字符集 `utf8mb4`，排序规则 `utf8mb4_0900_ai_ci`；支持事务、外键约束、JSON 列与 `CURRENT_TIMESTAMP` 自动维护 |
| 开发 / 本地 | **SQLite**（`chenguang.db`） | 通过 SQLAlchemy 2.0 异步 + aiosqlite 访问，Alembic 迁移；单文件免安装；`PRAGMA foreign_keys=ON` 由连接事件开启（见 platform-plan 4.3） |

切换方式：`src/core/config.py` 中 `DATABASE_URL` 当前固定返回 `sqlite+aiosqlite:///./chenguang.db`；上线时改为读取环境变量并指向 MySQL（例如 `mysql+aiomysql://user:password@host:3306/chenguang?charset=utf8mb4`），应用层 ORM 模型与 Alembic 迁移保持一致。

### 2.2 NoSQL 缓存

| 环境 | 选型 | 说明 |
| --- | --- | --- |
| 生产 | **Redis** | 通过 `REDIS_HOST` / `REDIS_PORT` / `REDIS_PASSWORD` / `REDIS_DB` 配置；本设计使用 DB 0 存验证码 |
| 开发 | **fakeredis**（进程内存） | 接口与 Redis 一致，可本地免 Docker 运行；多 worker 场景需真实 Redis |

Redis 在 V2 中仅承担验证码短期存储（`captcha:{uuid}`，TTL 300 秒），不承担业务数据持久化；详细设计见第 6 节。

### 2.3 数据访问与分层

- ORM：SQLAlchemy 2.0 声明式模型（`src/modules/*/model.py`），Repository / Service / API 五层结构；每次请求实时从数据库加载用户及角色权限，保证权限调整下一次请求即生效（FR-B2、AC-07）。
- 事务边界：写操作由 Service 开启事务；版本发布/回滚、角色权限分配、删除保护等在同一事务内完成。
- 对象存储：知识库文档原文件可存 MinIO，数据库仅保存 `documents.minio_path`；MinIO 不可用不阻塞应用启动。

## 3. 设计约定

| 项 | 约定 |
| --- | --- |
| 命名 | 表名、列名均为 snake_case 小写；表名使用复数（如 `users`、`agent_versions`）；外键列名为 `<关联表单数>_id`；约束名 `uk_<表>_<列>`、`fk_<表>_<列>` |
| 主键 | 业务表主键统一 `id BIGINT AUTO_INCREMENT`（ORM 中为 `BigInteger().with_variant(Integer, "sqlite")`，SQLite 自动降级为 `INTEGER PRIMARY KEY`（依赖 SQLite rowid 自增，未显式使用 `AUTOINCREMENT` 关键字））；关联表使用复合主键，`system_meta` 以 `key` 为主键 |
| 时间字段 | 业务表统一包含 `created_at`、`updated_at`（`DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP`，`updated_at` 追加 `ON UPDATE CURRENT_TIMESTAMP`） |
| 布尔语义 | MySQL 用 `TINYINT(1)`（0/1）；SQLite 中映射为 INTEGER 0/1；对应 ORM `Boolean` |
| 状态/类型字段 | 统一使用 `VARCHAR` 存储枚举语义值（如 `status`），不使用 MySQL `ENUM`，保证 SQLite/MySQL 一致与后续扩展 |
| JSON 字段 | `prompts.tags`、`prompts.variables`、`tools.config`、`tools.function_definition`、`agents.config`、`agent_versions.config` 使用 MySQL `JSON`（SQLite 由 SQLAlchemy JSON 序列化为 TEXT） |
| 金额/比率 | 模型价格 `DECIMAL(10,6)`，成功率 `DECIMAL(5,2)`，相似度阈值 `FLOAT`；避免浮点精度问题 |
| 外键策略 | 关系表默认 `ON DELETE CASCADE`；`agents.model_id → models.id` 为 `ON DELETE SET NULL`（删除模型不删除 Agent，见 model-plan） |
| 索引策略 | 沿用 V2 各模块统一口径：除主键、唯一约束与复合主键外，**V2 不新增非唯一二级索引**；MySQL InnoDB 会为外键列自动创建索引（受 FK 约束驱动），SQLite 不会；后续按性能监控单独迁移补充（见 7.3） |
| 逻辑关联 | `agents.config` 中引用的 `tools` / `knowledge_bases` 为 JSON 逻辑引用，不建立数据库外键（tool-plan 4.3、platform-plan）；工具/知识库删除时由 Service 负责清理或容忍悬空引用 |
| 删除策略 | 物理删除；RBAC 自身保护（内置角色、当前登录用户、最后一个启用超管）由 Service 校验，不依赖数据库触发器（FR-B5） |
| 字符集 | MySQL 库/表/连接统一 `utf8mb4`，支持中文与 Emoji；`utf8mb4_0900_ai_ci` 为 MySQL 8.0 默认排序规则 |

## 4. 概念设计模型

概念模型按业务域分为 4 个区域（见 `er-conceptual.png`）：

1. **ACCESS CONTROL · RBAC**：`USERS`、`ROLES`、`PERMISSIONS`、`SYSTEM_META`。`USERS M:N ROLES` 通过 `user_roles` 实现，`ROLES M:N PERMISSIONS` 通过 `role_permissions` 实现；`SYSTEM_META` 为平台升级元数据。
2. **MODEL & AGENT RUNTIME**：`MODEL_PROVIDERS`、`MODELS`、`AGENTS`、`AGENT_VERSIONS`。供应商 `1:N` 模型；模型与 Agent：每个 Agent 可绑定 `0..1` 个模型，每个模型可被 `0..N` 个 Agent 使用（Agent 可未绑定模型）；Agent `1:N` 版本快照。
3. **PROMPT & TOOLS**：`PROMPTS`、`PROMPT_VERSIONS`、`TOOLS`。Prompt `1:N` 版本快照；`TOOLS` 独立存在，Agent 通过 `config` JSON 逻辑引用工具。
4. **KNOWLEDGE BASE · RAG**：`KNOWLEDGE_BASES`、`DOCUMENTS`、`SEGMENTS`。知识库 `1:N` 文档，文档 `1:N` 分段；`SEGMENTS.knowledge_base_id` 保留指向知识库的冗余外键，直接支持按知识库级联清理与检索过滤。

![概念设计 ER 图](er-conceptual.png)

> 可交互查看源文件：`er-conceptual.html`（内容居中，viewBox 1560×940）。

概念模型的关键语义：

- **版本快照**：`agent_versions.config`、`prompt_versions.content` 保存完整快照；发布/回滚仅切换 `is_current` 并同步主表当前版本号，历史版本保留用于回滚。同一 Agent/Prompt 仅一个 `is_current = 1` 由 Service 事务保证。
- **模型解绑**：删除 `models` 记录时，`agents.model_id` 由 `ON DELETE SET NULL` 自动置空，Agent 本身及历史版本保留。
- **级联清理**：删除 `roles` / `permissions` 自动清理关联表；删除供应商级联删除其模型（模型删除再置空 Agent 绑定）；删除 Prompt/Agent/知识库/文档/分段按外键级联删除从属版本或分段。
- **逻辑引用**：`agents.config` 中的 `knowledgeBaseIds` / `tools.toolIds` 为 JSON 逻辑引用，不建立物理外键；删除知识库/工具后由应用层处理悬空引用（报告中明确提示）。
- **缓存边界**：验证码不进入概念实体模型，以 Redis 键 `captcha:{uuid}` 表示，见概念图底部图例与第 6 节。

## 5. 物理设计模型

物理模型共 16 张表，按 5 列排布（RBAC 核心、RBAC 关联与模型、Agent 运行时与工具、Prompt、知识库），完整展示每张表的列名、SQL 类型、`PK/FK/UQ/NN` 约束标记与 11 条列级外键连线（含 `ON DELETE` 动作）。

![物理设计 ER 图](er-physical.png)

> 可交互查看源文件：`er-physical.html`（内容居中，viewBox 2760×1500）。

### 5.1 表总览

| 表名 | 业务域 | 字段数 | 主键 | 唯一约束 | 外键（删除动作） |
| --- | --- | --- | --- | --- | --- |
| `users` | RBAC 与认证 | 10 | `(id)` | `username`、`email` | — |
| `roles` | RBAC 与认证 | 6 | `(id)` | `code` | — |
| `permissions` | RBAC 与认证 | 6 | `(id)` | `code` | — |
| `user_roles` | RBAC 与认证 | 2 | `(user_id, role_id)` | — | `user_id` → `users.id`（CASCADE）；`role_id` → `roles.id`（CASCADE） |
| `role_permissions` | RBAC 与认证 | 2 | `(role_id, permission_id)` | — | `role_id` → `roles.id`（CASCADE）；`permission_id` → `permissions.id`（CASCADE） |
| `system_meta` | RBAC 与认证 | 4 | `(key)` | — | — |
| `model_providers` | 模型与 Agent 运行时 | 9 | `(id)` | — | — |
| `models` | 模型与 Agent 运行时 | 14 | `(id)` | `model_id` | `provider_id` → `model_providers.id`（CASCADE） |
| `prompts` | Prompt 与工具 | 12 | `(id)` | — | — |
| `prompt_versions` | Prompt 与工具 | 10 | `(id)` | — | `prompt_id` → `prompts.id`（CASCADE） |
| `knowledge_bases` | 知识库与 RAG | 16 | `(id)` | — | — |
| `documents` | 知识库与 RAG | 14 | `(id)` | — | `knowledge_base_id` → `knowledge_bases.id`（CASCADE） |
| `segments` | 知识库与 RAG | 10 | `(id)` | — | `knowledge_base_id` → `knowledge_bases.id`（CASCADE）；`document_id` → `documents.id`（CASCADE） |
| `tools` | Prompt 与工具 | 13 | `(id)` | `name` | — |
| `agents` | 模型与 Agent 运行时 | 13 | `(id)` | — | `model_id` → `models.id`（SET NULL） |
| `agent_versions` | 模型与 Agent 运行时 | 10 | `(id)` | — | `agent_id` → `agents.id`（CASCADE） |

### 5.2 数据字典

#### 5.2.1 `users`（用户表）

用户账户、密码哈希、启用状态、超级管理员标记、最近登录时间与 V2 凭据版本。

| 列名 | MySQL 类型 | 可空 | 默认值 | 键 / 约束 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `id` | `BIGINT` | 否 | — | PK | 用户ID，主键自增 |
| `username` | `VARCHAR(50)` | 否 | — | UQ、NN | 用户名，全局唯一 |
| `email` | `VARCHAR(100)` | 否 | — | UQ、NN | 邮箱，全局唯一 |
| `hashed_password` | `VARCHAR(255)` | 否 | — | NN | bcrypt 密码哈希 |
| `is_active` | `TINYINT(1)` | 否 | `1` | NN | 是否启用：1 启用，0 禁用 |
| `is_superuser` | `TINYINT(1)` | 否 | `0` | NN | 是否超级管理员：1 是，0 否 |
| `last_login` | `DATETIME` | 是 | — | — | 最后登录时间 |
| `token_version` | `INT` | 否 | `0` | NN | V2 凭据版本，改密时 +1 |
| `created_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 创建时间 |
| `updated_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 更新时间 |

> 主键：`(id)`；唯一约束：`username`、`email`；外键：无。

#### 5.2.2 `roles`（角色表）

角色定义；`admin` 为内置角色，`operator` 为默认运营角色，`code` 创建后不可修改。

| 列名 | MySQL 类型 | 可空 | 默认值 | 键 / 约束 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `id` | `BIGINT` | 否 | — | PK | 角色ID，主键自增 |
| `code` | `VARCHAR(100)` | 否 | — | UQ、NN | 角色编码，全局唯一且不可修改 |
| `name` | `VARCHAR(100)` | 否 | — | NN | 角色名称 |
| `description` | `VARCHAR(200)` | 是 | — | — | 角色描述 |
| `created_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 创建时间 |
| `updated_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 更新时间 |

> 主键：`(id)`；唯一约束：`code`；外键：无。

#### 5.2.3 `permissions`（权限表）

权限编码字典；V2 共 44 项 `资源:操作` 编码，`code` 创建后不可修改。

| 列名 | MySQL 类型 | 可空 | 默认值 | 键 / 约束 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `id` | `BIGINT` | 否 | — | PK | 权限ID，主键自增 |
| `code` | `VARCHAR(100)` | 否 | — | UQ、NN | 权限编码（资源:操作），全局唯一且不可修改 |
| `name` | `VARCHAR(100)` | 否 | — | NN | 权限名称 |
| `description` | `VARCHAR(200)` | 是 | — | — | 权限描述 |
| `created_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 创建时间 |
| `updated_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 更新时间 |

> 主键：`(id)`；唯一约束：`code`；外键：无。

#### 5.2.4 `user_roles`（用户-角色关联表）

用户与角色的 M:N 关联表，复合主键天然防重，删除任一端级联解除关联。

| 列名 | MySQL 类型 | 可空 | 默认值 | 键 / 约束 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `user_id` | `BIGINT` | 否 | — | PK、FK → `users.id`（ON DELETE CASCADE） | 用户ID |
| `role_id` | `BIGINT` | 否 | — | PK、FK → `roles.id`（ON DELETE CASCADE） | 角色ID |

> 主键：`(user_id, role_id)`；外键：`user_id → users.id`（`fk_user_roles_user`，ON DELETE CASCADE）；`role_id → roles.id`（`fk_user_roles_role`，ON DELETE CASCADE）。

#### 5.2.5 `role_permissions`（角色-权限关联表）

角色与权限的 M:N 关联表，复合主键天然防重，删除任一端级联解除关联。

| 列名 | MySQL 类型 | 可空 | 默认值 | 键 / 约束 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `role_id` | `BIGINT` | 否 | — | PK、FK → `roles.id`（ON DELETE CASCADE） | 角色ID |
| `permission_id` | `BIGINT` | 否 | — | PK、FK → `permissions.id`（ON DELETE CASCADE） | 权限ID |

> 主键：`(role_id, permission_id)`；外键：`role_id → roles.id`（`fk_role_permissions_role`，ON DELETE CASCADE）；`permission_id → permissions.id`（`fk_role_permissions_permission`，ON DELETE CASCADE）。

#### 5.2.6 `system_meta`（平台级键值元数据表（V2 新增））

平台级键值元数据；当前存放 `rbac_seed_version = '2'`，作为 V2 数据一次性升级闸门。

| 列名 | MySQL 类型 | 可空 | 默认值 | 键 / 约束 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `key` | `VARCHAR(100)` | 否 | — | PK | 元数据键，如 rbac_seed_version |
| `value` | `VARCHAR(500)` | 否 | — | NN | 元数据值，如 2 |
| `created_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 创建时间 |
| `updated_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 更新时间 |

> 主键：`(key)`；外键：无。

#### 5.2.7 `model_providers`（模型供应商表）

模型供应商接入信息；`api_key` 在应用层加密、接口与日志均不返回明文。

| 列名 | MySQL 类型 | 可空 | 默认值 | 键 / 约束 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `id` | `BIGINT` | 否 | — | PK | 供应商ID，主键自增 |
| `name` | `VARCHAR(100)` | 否 | — | NN | 供应商名称 |
| `type` | `VARCHAR(50)` | 否 | — | NN | 供应商类型：openai/anthropic/aliyun/azure/local/custom |
| `status` | `VARCHAR(50)` | 否 | `'disconnected'` | NN | 连接状态：connected/disconnected/error |
| `endpoint` | `VARCHAR(500)` | 否 | — | NN | API 端点地址 |
| `api_key` | `TEXT` | 是 | — | — | API 密钥（应用层加密存储，不返回前端） |
| `description` | `VARCHAR(500)` | 是 | — | — | 供应商描述 |
| `created_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 创建时间 |
| `updated_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 更新时间 |

> 主键：`(id)`；外键：无。

#### 5.2.8 `models`（大语言模型表）

可调度的大语言模型定义，包含供应商标识、能力标签、上下文长度、价格与默认模型标记。

| 列名 | MySQL 类型 | 可空 | 默认值 | 键 / 约束 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `id` | `BIGINT` | 否 | — | PK | 模型ID，主键自增 |
| `name` | `VARCHAR(100)` | 否 | — | NN | 模型显示名称 |
| `model_id` | `VARCHAR(100)` | 否 | — | UQ、NN | 模型标识符，全局唯一 |
| `provider_id` | `BIGINT` | 否 | — | FK → `model_providers.id`（ON DELETE CASCADE）、NN | 所属供应商ID |
| `capabilities` | `VARCHAR(500)` | 是 | — | — | 能力标签，逗号分隔：function_call,vision,streaming |
| `context_length` | `INT` | 否 | `4096` | NN | 上下文窗口大小 |
| `status` | `VARCHAR(50)` | 否 | `'available'` | NN | 状态：available/unavailable/rate_limited |
| `input_price` | `DECIMAL(10,6)` | 否 | `0` | NN | 输入价格（每 1K tokens） |
| `output_price` | `DECIMAL(10,6)` | 否 | `0` | NN | 输出价格（每 1K tokens） |
| `currency` | `VARCHAR(10)` | 否 | `'USD'` | NN | 货币单位 |
| `is_default` | `TINYINT(1)` | 否 | `0` | NN | 是否默认模型：1 是，0 否 |
| `description` | `TEXT` | 是 | — | — | 模型描述 |
| `created_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 创建时间 |
| `updated_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 更新时间 |

> 主键：`(id)`；唯一约束：`model_id`；外键：`provider_id → model_providers.id`（`fk_models_provider`，ON DELETE CASCADE）。

#### 5.2.9 `prompts`（Prompt 模板表）

Prompt 模板主表，保存当前正文、变量定义、标签与发布状态。

| 列名 | MySQL 类型 | 可空 | 默认值 | 键 / 约束 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `id` | `BIGINT` | 否 | — | PK | Prompt ID，主键自增 |
| `name` | `VARCHAR(200)` | 否 | — | NN | Prompt 名称 |
| `description` | `VARCHAR(500)` | 是 | — | — | 描述 |
| `category` | `VARCHAR(50)` | 否 | `'general'` | NN | 分类 |
| `tags` | `JSON` | 是 | — | — | 标签数组（JSON） |
| `content` | `TEXT` | 否 | — | NN | Prompt 正文内容 |
| `variables` | `JSON` | 是 | — | — | 变量定义数组（JSON） |
| `version` | `VARCHAR(50)` | 否 | `'v0.1'` | NN | 当前版本号 |
| `status` | `VARCHAR(50)` | 否 | `'draft'` | NN | 状态：draft/published |
| `created_by` | `VARCHAR(100)` | 是 | — | — | 创建者 |
| `created_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 创建时间 |
| `updated_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 更新时间 |

> 主键：`(id)`；外键：无。

#### 5.2.10 `prompt_versions`（Prompt 版本快照表）

Prompt 内容版本快照；`is_current = 1` 标记当前版本，由 Service 事务保证唯一。

| 列名 | MySQL 类型 | 可空 | 默认值 | 键 / 约束 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `id` | `BIGINT` | 否 | — | PK | 版本ID，主键自增 |
| `prompt_id` | `BIGINT` | 否 | — | FK → `prompts.id`（ON DELETE CASCADE）、NN | 所属 Prompt ID |
| `version` | `VARCHAR(50)` | 否 | — | NN | 版本号 |
| `content` | `TEXT` | 否 | — | NN | 该版本内容快照 |
| `changelog` | `VARCHAR(500)` | 是 | — | — | 变更说明 |
| `is_current` | `TINYINT(1)` | 否 | `0` | NN | 是否当前版本：1 是，0 否 |
| `published_by` | `VARCHAR(100)` | 是 | — | — | 发布者 |
| `published_at` | `DATETIME` | 是 | — | — | 发布时间 |
| `created_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 创建时间 |
| `updated_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 更新时间 |

> 主键：`(id)`；外键：`prompt_id → prompts.id`（`fk_prompt_versions_prompt`，ON DELETE CASCADE）。

#### 5.2.11 `knowledge_bases`（知识库表）

知识库主表，包含文档/分段计数（由 Service 维护）、分段策略与检索策略配置。

| 列名 | MySQL 类型 | 可空 | 默认值 | 键 / 约束 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `id` | `BIGINT` | 否 | — | PK | 知识库ID，主键自增 |
| `name` | `VARCHAR(200)` | 否 | — | NN | 知识库名称 |
| `description` | `VARCHAR(500)` | 是 | — | — | 描述 |
| `status` | `VARCHAR(50)` | 否 | `'empty'` | NN | 状态：empty/ready/indexing/error |
| `document_count` | `INT` | 否 | `0` | NN | 文档数量（由 Service 维护） |
| `segment_count` | `INT` | 否 | `0` | NN | 分段数量（由 Service 维护） |
| `embedding_model` | `VARCHAR(100)` | 否 | `'text-embedding-ada-002'` | NN | 向量化模型 |
| `chunk_method` | `VARCHAR(20)` | 否 | `'fixed'` | NN | 分段方式：fixed/sentence/paragraph |
| `chunk_size` | `INT` | 否 | `500` | NN | 分段大小（tokens） |
| `chunk_overlap` | `INT` | 否 | `50` | NN | 重叠大小（tokens） |
| `retrieval_strategy` | `VARCHAR(20)` | 否 | `'hybrid'` | NN | 检索策略：vector/fulltext/hybrid |
| `top_k` | `INT` | 否 | `5` | NN | 返回结果数 |
| `similarity_threshold` | `FLOAT` | 否 | `0.7` | NN | 相似度阈值 |
| `created_by` | `VARCHAR(100)` | 是 | — | — | 创建者 |
| `created_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 创建时间 |
| `updated_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 更新时间 |

> 主键：`(id)`；外键：无。

#### 5.2.12 `documents`（知识库文档表）

知识库文档元数据与处理状态；`minio_path` 指向 MinIO 对象路径（可选）。

| 列名 | MySQL 类型 | 可空 | 默认值 | 键 / 约束 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `id` | `BIGINT` | 否 | — | PK | 文档ID，主键自增 |
| `knowledge_base_id` | `BIGINT` | 否 | — | FK → `knowledge_bases.id`（ON DELETE CASCADE）、NN | 所属知识库ID |
| `file_name` | `VARCHAR(500)` | 否 | — | NN | 文件名 |
| `file_type` | `VARCHAR(50)` | 否 | — | NN | 文件类型：pdf/doc/docx/txt/md/html/csv/xls/xlsx |
| `file_size` | `VARCHAR(50)` | 是 | — | — | 文件大小（展示字符串） |
| `minio_path` | `VARCHAR(1000)` | 是 | — | — | MinIO 存储路径 |
| `status` | `VARCHAR(50)` | 否 | `'pending'` | NN | 处理状态：pending/processing/completed/failed |
| `segment_count` | `INT` | 否 | `0` | NN | 分段数量 |
| `word_count` | `INT` | 否 | `0` | NN | 字数 |
| `error_message` | `TEXT` | 是 | — | — | 错误信息 |
| `uploaded_by` | `VARCHAR(100)` | 是 | — | — | 上传者 |
| `processed_at` | `DATETIME` | 是 | — | — | 处理完成时间 |
| `created_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 创建时间 |
| `updated_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 更新时间 |

> 主键：`(id)`；外键：`knowledge_base_id → knowledge_bases.id`（`fk_documents_knowledge_base`，ON DELETE CASCADE）。

#### 5.2.13 `segments`（文档分段表）

文档分段内容；同时保留 `knowledge_base_id` 冗余外键便于按知识库检索与级联清理。

| 列名 | MySQL 类型 | 可空 | 默认值 | 键 / 约束 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `id` | `BIGINT` | 否 | — | PK | 分段ID，主键自增 |
| `knowledge_base_id` | `BIGINT` | 否 | — | FK → `knowledge_bases.id`（ON DELETE CASCADE）、NN | 所属知识库ID（冗余外键） |
| `document_id` | `BIGINT` | 否 | — | FK → `documents.id`（ON DELETE CASCADE）、NN | 所属文档ID |
| `position` | `INT` | 否 | — | NN | 在文档中的位置序号 |
| `content` | `TEXT` | 否 | — | NN | 分段内容 |
| `word_count` | `INT` | 否 | `0` | NN | 字数 |
| `token_count` | `INT` | 否 | `0` | NN | Token 数 |
| `hit_count` | `INT` | 否 | `0` | NN | 检索命中次数 |
| `created_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 创建时间 |
| `updated_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 更新时间 |

> 主键：`(id)`；外键：`knowledge_base_id → knowledge_bases.id`（`fk_segments_knowledge_base`，ON DELETE CASCADE）；`document_id → documents.id`（`fk_segments_document`，ON DELETE CASCADE）。

#### 5.2.14 `tools`（工具表）

可被 Agent 通过 Function Calling 调用的工具（内置、HTTP API、自定义函数）。

| 列名 | MySQL 类型 | 可空 | 默认值 | 键 / 约束 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `id` | `BIGINT` | 否 | — | PK | 工具ID，主键自增 |
| `name` | `VARCHAR(200)` | 否 | — | UQ、NN | 工具名称，全局唯一 |
| `description` | `TEXT` | 是 | — | — | 工具描述 |
| `type` | `VARCHAR(50)` | 否 | — | NN | 工具类型：builtin/http_api/custom_function |
| `status` | `VARCHAR(50)` | 否 | `'disabled'` | NN | 状态：enabled/disabled/error |
| `config` | `JSON` | 是 | — | — | 工具配置（因类型而异） |
| `function_definition` | `JSON` | 是 | — | — | Function Calling 定义（OpenAI 格式） |
| `call_count_7d` | `INT` | 否 | `0` | NN | 近 7 天调用次数 |
| `success_rate` | `DECIMAL(5,2)` | 否 | `0` | NN | 成功率 % |
| `avg_latency` | `INT` | 否 | `0` | NN | 平均延迟 ms |
| `created_by` | `VARCHAR(100)` | 是 | — | — | 创建者 |
| `created_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 创建时间 |
| `updated_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 更新时间 |

> 主键：`(id)`；唯一约束：`name`；外键：无。

#### 5.2.15 `agents`（Agent 表）

Agent 主表，保存绑定模型、完整配置 JSON、运行统计与当前版本号。

| 列名 | MySQL 类型 | 可空 | 默认值 | 键 / 约束 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `id` | `BIGINT` | 否 | — | PK | Agent ID，主键自增 |
| `name` | `VARCHAR(200)` | 否 | — | NN | Agent 名称 |
| `description` | `TEXT` | 是 | — | — | 描述 |
| `type` | `VARCHAR(50)` | 否 | — | NN | 类型：conversation/tool/analysis/creative/workflow |
| `status` | `VARCHAR(50)` | 否 | `'draft'` | NN | 状态：active/inactive/error/draft |
| `model_id` | `BIGINT` | 是 | — | FK → `models.id`（ON DELETE SET NULL） | 关联的模型ID，删除模型时置空 |
| `config` | `JSON` | 是 | — | — | Agent 完整配置（model/prompt/rag/tools/advanced） |
| `success_rate` | `DECIMAL(5,2)` | 否 | `0` | NN | 成功率 % |
| `call_count_7d` | `INT` | 否 | `0` | NN | 近 7 天调用次数 |
| `version` | `VARCHAR(50)` | 否 | `'v0.1'` | NN | 当前版本号 |
| `created_by` | `VARCHAR(100)` | 是 | — | — | 创建者 |
| `created_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 创建时间 |
| `updated_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 更新时间 |

> 主键：`(id)`；外键：`model_id → models.id`（`fk_agents_model`，ON DELETE SET NULL）。

#### 5.2.16 `agent_versions`（Agent 版本快照表）

Agent 配置版本快照；发布/回滚切换 `is_current` 并同步 `agents.version`。

| 列名 | MySQL 类型 | 可空 | 默认值 | 键 / 约束 | 说明 |
| --- | --- | --- | --- | --- | --- |
| `id` | `BIGINT` | 否 | — | PK | 版本ID，主键自增 |
| `agent_id` | `BIGINT` | 否 | — | FK → `agents.id`（ON DELETE CASCADE）、NN | 所属 Agent ID |
| `version` | `VARCHAR(50)` | 否 | — | NN | 版本号 |
| `config` | `JSON` | 是 | — | — | 该版本的配置快照 |
| `changelog` | `VARCHAR(500)` | 是 | — | — | 变更说明 |
| `is_current` | `TINYINT(1)` | 否 | `0` | NN | 是否当前版本：1 是，0 否 |
| `published_by` | `VARCHAR(100)` | 是 | — | — | 发布者 |
| `published_at` | `DATETIME` | 是 | — | — | 发布时间 |
| `created_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 创建时间 |
| `updated_at` | `DATETIME` | 否 | `CURRENT_TIMESTAMP` | NN | 更新时间 |

> 主键：`(id)`；外键：`agent_id → agents.id`（`fk_agent_versions_agent`，ON DELETE CASCADE）。

## 6. Redis 非关系型数据库设计

### 6.1 存储对象与键设计

| 项 | 设计 |
| --- | --- |
| 业务对象 | 登录图形验证码挑战（CaptchaChallenge） |
| 键格式 | `captcha:{uuid}`，`{uuid}` 为一次挑战的随机标识，由后端生成并随图形验证码返回给前端 |
| 值类型 | Redis String；值为 4 位大写字母 + 数字（排除易混淆字符），校验时忽略大小写 |
| TTL | **300 秒**（5 分钟），通过 `SET key value EX 300` 写入，到期由 Redis 自动删除 |
| 消费语义 | 校验成功后立即 `DEL`（一次性使用，防重放）；校验失败保留至过期，允许用户重试（保持一期行为） |
| 生产/消费接口 | `GET/POST /api/v1/captcha` 生成；`POST /api/v1/auth/login` 登录流程校验 `captcha_key + captcha_code` |
| 关系表 | **无对应关系表**，不新增 Alembic 迁移 |
| 用途范围 | V2 仅用于验证码；不缓存会话、权限或业务列表（权限每次请求实时查询数据库，符合 FR-B2 / AC-07） |

键示例：

```text
captcha:7f3c1a2e-9b4d-4b6e-8b2f-3d5a6c7e8f90  ->  "K7M2"   TTL 300s
```

### 6.2 时序与异常策略

1. 用户打开登录页 → 前端请求验证码 → 后端生成 `uuid` 与 4 位码，写入 Redis（TTL 300s）并返回 `key` 与图形验证码。
2. 用户提交登录 → 后端按 `captcha:{uuid}` 读取；不存在或过期返回 `code=10001`（验证码不存在或已过期）；不匹配返回 `code=10002`（验证码错误，与一期错误码兼容）。
3. 校验通过后立即删除该键；登录失败时按一期行为由前端自动刷新获取新验证码。
4. Redis 不可用时返回系统错误，**不降级为跳过验证**；本地 fakeredis 无外部依赖；多 worker 部署必须切换真实 Redis。

### 6.3 容量、持久化与安全

- 容量极小：仅当前正在登录的挑战，按峰值并发估算为数千个键级别；无需分片或集群（生产可按现有单实例/主从部署）。
- 持久化：验证码为短生命周期数据，可不开启 AOF/RDB 持久化或使用默认 RDB；Redis 重启导致验证码失效属于可接受降级（用户重新获取）。
- 隔离：使用配置项 `REDIS_DB`（默认 0）；如与其他系统共用 Redis，建议独立实例或独立 DB 并限制访问。
- 安全：验证码明文不写入日志/控制台；日志脱敏遵循 FR-A6；Redis 生产环境应设置密码（`REDIS_PASSWORD`）与网络访问控制。
- 与 SQLite/MySQL 的边界：验证码不进入 SQL 备份与迁移；测试环境可通过 fakeredis 时间推进验证 TTL 行为。

## 7. 初始化数据与升级设计

### 7.1 `init_data.sql` 内容

| 数据类别 | 数量 | 说明 |
| --- | --- | --- |
| 权限（`permissions`） | 44 | 严格对应 FR-B4 的 44 项编码，无 `user:update` 与任何通配编码 |
| 角色（`roles`） | 2 | `admin`（id=1，内置管理员）、`operator`（id=2，运营人员） |
| 用户（`users`） | 2 | `admin / 123456`（`is_superuser=1`，绑定 `admin`）、`operator / 123456`（`is_superuser=0`，绑定 `operator`）；密码均为 bcrypt 哈希 |
| 角色权限（`role_permissions`） | 53 | `admin` 拥有全部 44 项；`operator` 拥有 9 项只读权限 |
| 系统元数据（`system_meta`） | 1 | `rbac_seed_version = '2'` |
| 供应商（`model_providers`） | 5 | OpenAI、Anthropic、阿里云通义千问、智谱AI、DeepSeek |
| 模型（`models`） | 10 | GPT-4o / GPT-4o Mini / Claude 3.5 Sonnet / Haiku / Qwen-Max / Qwen-Plus / GLM-4 / GLM-4-Flash / DeepSeek Chat / Coder |
| Prompt（`prompts` / `prompt_versions`） | 4 / 4 | 4 个 Prompt 及各自 v1.0 初始版本快照 |
| 知识库（`knowledge_bases` / `documents` / `segments`） | 3 / 4 / 8 | 产品帮助中心、公司规章制度、技术知识库及演示文档/分段，与一期 `init_data.py` 数据一致 |
| 工具（`tools`） | 4 | 天气查询、网络搜索、计算器、代码执行器（含配置与 Function Calling 定义） |
| Agent（`agents` / `agent_versions`） | 4 / 4 | 智能客服助手、代码审查助手、营销文案生成器、数据分析助手及初始版本快照 |

> 安全提示：`init_data.sql` 中的账号密码、演示 API Key（`sk-demo-*`）仅用于本地演示与验收，**不是真实密钥**；生产部署后必须立即修改密码、替换供应商密钥并启用密钥加密存储。`init_data.sql` 与 `script.sql` 均带空库前置检查：前者要求 16 张表全部为空，后者要求库中不存在任何表，否则立即报错中止；二者仅用于空库全量初始化/建表，不可用于存量库升级或重复执行。存量库升级请使用项目既有 `init_data.py` / `bootstrap_db.py` 增量逻辑（以 `system_meta.rbac_seed_version` 为闸门）。

### 7.2 V2 权限清单（44 项）

| 模块 | 数量 | 权限编码 |
| --- | --- | --- |
| 用户 | 4 | `user:list`、`user:create`、`user:assign`、`user:delete` |
| 角色 | 5 | `role:list`、`role:create`、`role:update`、`role:delete`、`role:assign` |
| 权限 | 4 | `permission:list`、`permission:create`、`permission:update`、`permission:delete` |
| 供应商 | 5 | `provider:list`、`provider:create`、`provider:update`、`provider:delete`、`provider:test` |
| 模型 | 4 | `model:list`、`model:create`、`model:update`、`model:delete` |
| Prompt | 5 | `prompt:list`、`prompt:create`、`prompt:update`、`prompt:delete`、`prompt:publish` |
| 知识库 | 6 | `knowledge:list`、`knowledge:create`、`knowledge:update`、`knowledge:delete`、`knowledge:upload`、`knowledge:test` |
| 工具 | 5 | `tool:list`、`tool:create`、`tool:update`、`tool:delete`、`tool:test` |
| Agent | 6 | `agent:list`、`agent:create`、`agent:update`、`agent:delete`、`agent:publish`、`agent:operate` |

`operator` 默认 9 项只读权限：`user:list`、`role:list`、`permission:list`、`provider:list`、`model:list`、`prompt:list`、`knowledge:list`、`tool:list`、`agent:list`。

### 7.3 索引设计说明

- **唯一索引**：`users.username`、`users.email`、`roles.code`、`permissions.code`、`models.model_id`、`tools.name`；用于登录、权限编码幂等与业务唯一性校验。
- **复合主键**：`user_roles(user_id, role_id)`、`role_permissions(role_id, permission_id)` 自带主键索引并防止重复关联。
- **外键列索引**：按 V2 各模块计划书统一口径（platform-plan 4.3），V2 不新增 `provider_id`、`prompt_id`、`knowledge_base_id`、`document_id`、`agent_id`、`model_id` 等非唯一索引。MySQL InnoDB 会为每个外键自动建立索引（以保证引用完整性检查性能）；SQLite 不会自动索引，本地开发数据量小可接受。后续性能优化应通过独立 Alembic 迁移评估：MySQL 侧优先考虑高频查询的**复合索引**（如 `segments(document_id, position)`、`documents(knowledge_base_id, status)`），避免与 InnoDB 自动生成的单列外键索引重复；SQLite 侧如确有需要才补充单列外键索引。
- **JSON 字段**：V2 不对 `tags/variables/config` 建索引；如后续需要按标签筛选，可在 MySQL 8.0 使用多值索引或在应用层提供冗余关系表。

### 7.4 V2 升级与存量库处理

`script.sql` 与 `init_data.sql` 是空库全量 V2 设计产物（均带空库前置检查，不可直接用于存量库）；现有开发库（`chenguang.db`）与线上存量库的升级遵循 `platform-plan 4.4` 与各模块计划：

1. 同一 V2 Alembic 迁移中新增 `users.token_version`（`INT NOT NULL DEFAULT 0`）并发起 `system_meta` 建表；
2. RBAC 升级以 `system_meta.rbac_seed_version` 为闸门，一次性补齐 44 项权限、`admin`/`operator` 角色与 `operator` 演示账号，并仅清理 6 项废弃内置权限（`user:update`、`agent:*`、`model:*`、`prompt:*`、`knowledge:*`、`tool:*`）及其角色关联，保留自定义权限与自定义角色；
3. 存量用户（如 `zhangsan`）与全部业务数据保留；管理员对角色权限/演示账号的后续调整在升级脚本重复执行时不被覆盖；
4. 升级逻辑接入 `bootstrap_db.py` / `start.bat`，无需手工清库重建；SQLite 连接需启用 `PRAGMA foreign_keys=ON` 确保级联删除一致。

### 7.5 部署步骤（MySQL 8.0）

```bash
# 1. 建库建表（需具备 CREATE DATABASE / CREATE TABLE 权限的账号）
mysql -h <host> -u <user> -p < docs/design/db/script.sql

# 2. 写入初始化数据
mysql -h <host> -u <user> -p chenguang < docs/design/db/init_data.sql
```

> 应用上线切换前，请同步修改 `src/core/config.py` 的数据库连接配置为 MySQL 异步驱动，并使用最小权限的独立数据库账号（禁止使用 root）。
>
> **Alembic 版本表说明**：`script.sql` 不创建 `alembic_version`。若上线后的 MySQL 继续由 Alembic 管理（或后续执行 `alembic upgrade head`），请在 `init_data.sql` 之后执行一次 `alembic stamp head`（将当前 MySQL 库标记为最新 revision），避免 Alembic 尝试重复建表；生产环境不应运行仅面向 SQLite 的 `bootstrap_db.py` 建库/重建逻辑。若生产完全以 SQL 脚本管理结构，则需将后续变更加入对应 SQL 迁移并保持与 Alembic 版本同步。

## 8. SQLite 开发环境与 MySQL 上线迁移对照

| 设计项 | MySQL 8.0（`script.sql`） | SQLite 开发（SQLAlchemy / Alembic） | 注意事项 |
| --- | --- | --- | --- |
| 主键自增 | `BIGINT NOT NULL AUTO_INCREMENT` | `INTEGER PRIMARY KEY`（依赖 SQLite rowid 自增，未显式使用 `AUTOINCREMENT`；`BigInteger().with_variant(Integer, "sqlite")`） | `BaseModel.id` 已做方言变体，无需修改 ORM |
| 布尔 | `TINYINT(1)` 0/1 | `BOOLEAN`（以 0/1 存） | ORM `Boolean` 透明转换 |
| JSON | 原生 `JSON` | SQLAlchemy `JSON` 存为 TEXT（序列化 JSON 字符串） | 查询/过滤性能在 MySQL 更佳；避免依赖 SQLite JSON 函数 |
| 时间 | `DATETIME DEFAULT CURRENT_TIMESTAMP`，`updated_at ON UPDATE CURRENT_TIMESTAMP` | `DATETIME DEFAULT CURRENT_TIMESTAMP`，ORM `onupdate=func.now()` | MySQL 服务端自动更新时间；SQLite 应用层更新 |
| 数值 | `DECIMAL(10,6)` / `DECIMAL(5,2)` / `FLOAT` | NUMERIC / REAL（SQLite 亲和类型） | 应用层按 Decimal 处理价格/成功率 |
| 字符集 | `utf8mb4` / `utf8mb4_0900_ai_ci` | UTF-8（SQLite 默认） | 中文、Emoji 均安全 |
| 外键执行 | InnoDB 默认强制外键 | 需连接事件执行 `PRAGMA foreign_keys=ON` | platform-plan P-13 已要求；否则级联与 SET NULL 不生效 |
| 保留字 | `system_meta.key` 需反引号 | 同样建议使用双引号/反引号或 ORM 转义 | 脚本中已使用反引号包裹全部标识符 |
| 并发/锁 | 行级锁、事务隔离 | 库级锁、写串行 | 生产并发场景使用 MySQL |
| 索引 | 唯一索引 + InnoDB 自动 FK 索引 | 唯一索引 + 无 FK 自动索引 | 见 7.3 索引策略 |

## 9. 安全性、性能与运维建议

### 9.1 安全

- **密码**：仅存 bcrypt 哈希（`$2b$`），不存明文；`users.token_version` 在修改密码时原子 +1，使旧 JWT 立即失效（FR-A4）。
- **权限**：44 项权限按 `资源:操作` 精确匹配，不做通配；RBAC 授权同时在后端接口与前端菜单/按钮生效，后端为准（FR-B2 / AC-05）。
- **敏感字段**：`model_providers.api_key` 应用层加密后存储（TEXT 可容纳密文），接口响应返回掩码，日志不输出；测试/演示 Key 不得带入生产。
- **数据库账号**：创建 `chenguang_app` 业务账号，仅授予 `chenguang.*` 必要的 `SELECT/INSERT/UPDATE/DELETE` 权限；DDL 与备份使用独立运维账号；禁止公网直连数据库。
- **备份**：MySQL 每日全量 + binlog 增量（或按云数据库自动备份）；恢复演练覆盖 RBAC 关联表与业务数据；SQLite 开发库使用文件备份（`bootstrap_db.py` 已有失败备份重建逻辑）。

### 9.2 性能

- 当前数据规模（Agent/模型/知识库数量级为百级，用户千级）单实例 MySQL 完全满足；每次鉴权查询用户 + 角色 + 权限（3 表 join 或 selectin）依赖主键/唯一索引与关联表复合主键。
- 大字段（`prompts.content`、`segments.content`、`agents.config`、`model_providers.api_key`）使用 TEXT/JSON，避免放入过宽索引；分段检索与向量召回由应用/检索服务处理，V2 不引入额外关系索引。
- 批量导入/初始化时使用事务（`init_data.sql` 已包 `START TRANSACTION ... COMMIT`）；生产大批量数据写入应分批提交。
- 连接池：SQLAlchemy 异步连接池参数按 MySQL `max_connections` 与 worker 数配置；上线前压测确认。

### 9.3 数据一致性与已知边界

- 计数类字段（`knowledge_bases.document_count/segment_count`、`documents.segment_count/word_count`）由 Service 在增删改、处理/重试、编辑分段时事务内维护，数据库不提供触发器自动汇总；应在测试中覆盖并定期校验（如比对实际聚合）。
- `is_current = 1` 的唯一性（同一 Agent/Prompt 仅一个当前版本）由 Service 事务保证，数据库无部分唯一索引；如未来需要强约束，可在 MySQL 8.0 增加生成列 + 唯一索引的独立迁移。
- SQLite 需显式开启外键；`init_data.sql` 中的时间戳为固定演示时间（`2026-12-17 10:00:00`），便于截图/测试复现。

## 10. 验收对照与设计校验

| 验收项 / 质量要求 | 本设计的对应保障 |
| --- | --- |
| PRD AC-03（`/users/me` 权限集合） | 44 项权限表、`user_roles` / `role_permissions` M:N 结构、`admin` 全部 44 项、`operator` 9 项只读 |
| PRD AC-05（operator 写接口 403） | 权限编码精确落表，无通配；角色权限关联（`role_permissions`）作为后端 `require_permission` 唯一数据来源 |
| PRD AC-09（种子与升级、44 项无通配） | `init_data.sql` 写入恰好 44 项权限、2 角色、2 账号及 `rbac_seed_version=2`；不含废弃编码；带空库前置检查（仅用于空库初始化，不可用于存量库） |
| PRD AC-13（RBAC 删除保护） | `admin` 角色不可删除、删除当前登录用户/最后一个启用超管保护由 Service 基于 `roles`、`users.is_superuser/is_active` 判定；外键不设置删除角色级联用户的危险行为 |
| PRD 5.1（`token_version`） | `users.token_version INT NOT NULL DEFAULT 0`，改密事务 +1；`system_meta` 记录升级版本 |
| FR-B2 / AC-07（权限实时生效） | 关联表外键级联与实时查询设计，角色/权限变更下一请求生效 |
| 数据库脚本可执行性 | `script.sql` 可在 MySQL 8.0 从空库执行；`init_data.sql` 在 `script.sql` 之后执行；字段/约束与 16 张表一致 |
| ER 图质量 | Diagram Design 规范校验：`self_check.py` 与 `verify_geometry.py` 均通过（0 findings）；PNG 分辨率 3120×1880 与 5520×3000，内容居中 |
| 数据字典一致性 | 本报告 5.2 数据字典由 `script.sql` 同一 Schema 定义生成；ER 物理图展示全部 16 表与 11 个 FK |

### 10.1 已验证事实

- `script.sql`：16 条 `CREATE TABLE IF NOT EXISTS`，覆盖 16 张表、151 列、11 个外键；数据库 `chenguang`，InnoDB + utf8mb4；脚本带空库前置检查（库中已有表时立即中止）。
- `init_data.sql`：16 条 `INSERT`（脚本含空库前置检查，仅对空库执行），44 项权限、53 条角色权限映射、5 个供应商、10 个模型、4 个 Prompt + 4 个版本、3 个知识库 + 4 个文档 + 8 个分段、4 个工具、4 个 Agent + 4 个版本。
- `er-conceptual.png`：3120×1880（2x），概念模型含 14 个实体（含聚合根 `AGENTS`）、9 条实体关系 + 1 条 JSON 逻辑引用、Redis 缓存图例。
- `er-physical.png`：5520×3000（2x），物理模型含 16 张表、全部字段、约束标记与 11 条列级外键（含 1 条焦点级联与桥接跳线）。

---

*本报告与 `script.sql`、`init_data.sql`、`er-conceptual.*`、`er-physical.*` 共同构成 V2 数据库设计交付物，存放在 `docs/design/db/`。*
