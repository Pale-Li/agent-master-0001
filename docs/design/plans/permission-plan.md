# 权限模块实施计划书（permission-plan）

> 文档版本：V1.0　编写日期：2026-12-17　依据：`docs/prd/PROJECT_SPEC_V2.md`（FR-B1、FR-B3、FR-B4、5.2、AC-08/09）
> 对应代码模块：`src/modules/permission/`
> 模块定位：RBAC 权限项管理。V2 负责 44 项细粒度权限清单落地、权限编码规范约束、权限管理接口权限接入，以及权限编码集中定义（单一事实来源）与存量废弃权限清理。

---

## 1. 模块定位与范围

### 1.1 目标

| 编号 | 目标 |
|---|---|
| G-P1 | 权限编码规范 `资源:操作`，全局唯一、创建后不可修改（更新仅允许 name/description） |
| G-P2 | 44 项 V2 权限清单作为唯一事实来源，集中定义并供路由权限声明与种子脚本引用 |
| G-P3 | 权限管理接口全部接入权限校验：`permission:list/create/update/delete` |
| G-P4 | 存量升级：补齐 44 项、仅清理 6 项废弃内置编码、保留自定义权限、幂等 |
| G-P5 | 权限管理页面展示按编码前缀分组（模块标签），支持只读视角 |

### 1.2 范围

- 接口：`GET /permissions/`、`GET /permissions/search`、`GET /permissions/{permission_id}`、`POST /permissions`、`PUT /permissions/{permission_id}`、`DELETE /permissions/{permission_id}`。
- 权限常量集中定义方案（代码实现阶段落到公共模块，供 platform-plan 的 `require_permission` 与 `init_data.py` 引用）。
- 44 项权限清单与 6 项废弃编码清理规则。
- 权限管理前端页面（系统管理-权限管理）设计。

### 1.3 非范围

- 角色分配权限操作（见 role-plan：`PUT /roles/{role_id}/permissions`）。
- 用户权限集合计算与授权依赖内部实现（见 user-plan / platform-plan）。
- 通配符匹配机制（明确不做；仅 `is_superuser` 特判）。
- 权限删除后对自定义编码的保留/清理决策（仅 6 项内置白名单清理，见 2.5）。

### 1.4 架构约束（已确定）

- 前后端分离：React PC Web + FastAPI；权限接口前缀 `/api/v1/permissions`。
- 分层：api → service → repository → ORM model；Schema Pydantic v2。
- 响应外层 `{code, message, data}`；业务异常 `BizException`。
- 授权判定采用完整编码精确匹配，非通配。

---

## 2. 架构设计

### 2.1 模块分层

| 层级 | 职责 | V2 变更点 |
|---|---|---|
| API | 路由、权限依赖、响应包装 | 6 个路由逐一接入 `require_permission` |
| Schema | PermissionCreate/Update/Read | 保持 `code` 创建后不可修改；补充编码格式校验说明 |
| Service | 权限 CRUD、唯一性校验 | 删除权限时关联自动解除（外键级联）；补充冲突可读错误 |
| Repository | 权限分页/列表/按 ID/按 code 查询 | 沿用 `BaseRepository`；按需增加按 code 批量查询 |
| Model | `Permission` ORM | 无结构变更 |

公共常量模块（实现阶段建议新增于 `src/core/` 下，名称由实现者确定）：

- 以 Python 枚举/常量字典集中维护 44 项权限编码、中文名称、描述、所属模块。
- 每条路由的 `require_permission(...)` 必须引用常量而非裸字符串；`init_data.py` 种子与升级从同一常量生成权限清单，保证单一事实来源。
- 提供"按角色/用户聚合权限编码去重"的公共查询能力（供 `/users/me` 与授权依赖使用），查询方式沿用每次请求加载用户角色权限。

### 2.2 接口与权限矩阵

除 `/health` 外均省略前缀 `/api/v1`：

| 方法 | 路径 | 访问要求 | 说明 |
|---|---|---|---|
| GET | `/permissions/` | `permission:list` | 全部权限列表（角色分配权限弹窗使用） |
| GET | `/permissions/search` | `permission:list` | 分页搜索权限（keyword 匹配 code/name） |
| GET | `/permissions/{permission_id}` | `permission:list` | 权限详情 |
| POST | `/permissions` | `permission:create` | 创建权限（code、name、description） |
| PUT | `/permissions/{permission_id}` | `permission:update` | 更新权限名称/描述（code 不可修改） |
| DELETE | `/permissions/{permission_id}` | `permission:delete` | 删除权限（关联角色自动解除） |

- 匿名访问任一接口返回业务 401；已登录但无对应权限返回 403。
- 创建/更新/删除冲突或资源不存在返回可读业务错误。
- 权限编码全局唯一（数据库 UNIQUE + 服务层友好提示，如"权限编码已存在"）。

### 2.3 权限编码规范（FR-B1）

| 项 | 规则 |
|---|---|
| 格式 | `资源:操作`，资源为模块名小写单数，操作使用统一动词集合 |
| 统一动词 | `list`、`create`、`update`、`delete`、`assign`、`publish`、`operate`、`upload`、`test` |
| 唯一性 | 全局唯一；创建后不可修改（`PermissionUpdate` 不含 `code`） |
| 匹配方式 | 完整编码精确匹配；不做通配符匹配；一期通配编码在 V2 废弃清理 |
| 创建校验（V2 定稿） | 创建时服务端校验：① 编码非空且去除首尾空白后与原文一致；② 恰好包含一个冒号，冒号前后资源与操作均非空；③ 资源为小写字母/数字/下划线（`^[a-z][a-z0-9_]*$`）；④ 操作必须属于统一动词集合 `list/create/update/delete/assign/publish/operate/upload/test`；⑤ 禁止包含 `*` 通配符。任一不满足返回参数类业务错误 `code=400` 与可读提示（如"权限编码格式应为 资源:操作，操作需为统一动词之一"）；重复编码返回业务冲突错误 |
| 删除影响 | 被角色引用时删除权限，`role_permissions` 关联自动解除（数据库外键级联） |

### 2.4 V2 权限清单（44 项，单一事实来源）

| 模块（资源前缀） | 权限编码 | 名称 |
|---|---|---|
| 用户（user） | `user:list` | 查看用户 |
| 用户 | `user:create` | 创建用户 |
| 用户 | `user:assign` | 分配用户角色 |
| 用户 | `user:delete` | 删除用户 |
| 角色（role） | `role:list` | 查看角色 |
| 角色 | `role:create` | 创建角色 |
| 角色 | `role:update` | 修改角色 |
| 角色 | `role:delete` | 删除角色 |
| 角色 | `role:assign` | 分配角色权限 |
| 权限（permission） | `permission:list` | 查看权限 |
| 权限 | `permission:create` | 创建权限 |
| 权限 | `permission:update` | 修改权限 |
| 权限 | `permission:delete` | 删除权限 |
| 供应商（provider） | `provider:list` | 查看供应商 |
| 供应商 | `provider:create` | 创建供应商 |
| 供应商 | `provider:update` | 修改供应商 |
| 供应商 | `provider:delete` | 删除供应商 |
| 供应商 | `provider:test` | 测试供应商连接 |
| 模型（model） | `model:list` | 查看模型 |
| 模型 | `model:create` | 添加模型 |
| 模型 | `model:update` | 修改模型 |
| 模型 | `model:delete` | 删除模型 |
| Prompt（prompt） | `prompt:list` | 查看 Prompt |
| Prompt | `prompt:create` | 创建 Prompt |
| Prompt | `prompt:update` | 修改 Prompt |
| Prompt | `prompt:delete` | 删除 Prompt |
| Prompt | `prompt:publish` | 发布/回滚 Prompt 版本 |
| 知识库（knowledge） | `knowledge:list` | 查看知识库/文档/分段 |
| 知识库 | `knowledge:create` | 创建知识库 |
| 知识库 | `knowledge:update` | 修改知识库/配置/分段 |
| 知识库 | `knowledge:delete` | 删除知识库/文档/分段 |
| 知识库 | `knowledge:upload` | 上传文档/重试处理 |
| 知识库 | `knowledge:test` | 检索测试 |
| 工具（tool） | `tool:list` | 查看工具 |
| 工具 | `tool:create` | 注册工具 |
| 工具 | `tool:update` | 修改/启用/禁用工具 |
| 工具 | `tool:delete` | 删除工具 |
| 工具 | `tool:test` | 测试工具 |
| Agent（agent） | `agent:list` | 查看 Agent |
| Agent | `agent:create` | 创建 Agent |
| Agent | `agent:update` | 修改 Agent |
| Agent | `agent:delete` | 删除 Agent |
| Agent | `agent:publish` | 发布/回滚 Agent 版本 |
| Agent | `agent:operate` | 启动/停止 Agent |

合计 44 项。

### 2.5 种子与存量升级（与 platform-plan 5.2 / 4.4 一致）

| 步骤 | 规则 |
|---|---|
| 1. 权限补齐 | 按 44 项清单以 `code` 幂等插入缺失项，不重复；**已有记录统一保留原名称/描述、不覆盖**（含自定义与既有内置记录，与 platform-plan P-10/4.4 一致） |
| 2. 废弃清理 | **仅删除以下 6 项内置编码**及其角色关联：`user:update`、`agent:*`、`model:*`、`prompt:*`、`knowledge:*`、`tool:*` |
| 3. 自定义保留 | 不在 4.2.4 清单内且不属于上述 6 项白名单的自定义权限**不得删除** |
| 4. 角色补齐 | **仅在 `system_meta.rbac_seed_version` 缺失或 < "2" 的一次性 V2 升级中**：`admin` 补齐 44 项、`operator` 补齐 9 项只读（由 role-plan/种子脚本执行）；之后不重新授予管理员已移除的权限 |
| 5. 幂等 | 升级成功后写入 `system_meta.rbac_seed_version="2"`；重复执行时标记已为 "2" 则跳过全部升级动作，无重复数据、不报错、不改变存量用户/角色权限与其他业务数据，不重建已删除的 `operator` 角色/演示账号 |

### 2.6 权限管理前端页面（系统管理-权限管理）

- 页面路由 `/system/permissions` 需 `permission:list`。
- 操作入口按钮：创建（`permission:create`）、编辑（`permission:update`）、删除（`permission:delete`）。
- 模块标签：依据权限编码冒号前前缀展示模块分类；需补充 V2 新增资源前缀的中文映射（user/role/permission/provider/model/prompt/knowledge/tool/agent），未知前缀回退显示原前缀。
- 编码字段：创建表单可输入，编辑表单只读/禁用；提示格式 `模块:操作`。

---

## 3. UI 设计（静态原型）

### 3.1 原型清单

| 原型文件 | 页面 | 变更 |
|---|---|---|
| `docs/ui/v9_system.html` | 系统管理-权限管理 | 更新模块标签与配色映射（覆盖 9 个资源前缀）；补充只读视角（`operator` 隐藏创建/编辑/删除）；编辑弹窗编码只读；删除确认弹窗 |
| 现有 `v9_system.html` 其他区块 | 用户/角色管理 | 弹窗复用权限分组数据，由 role-plan 负责 |

### 3.2 权限管理页面（`/system/permissions`）

```text
┌─ 权限管理 ────────────────────────────────────────────────────────┐
│ 说明文字：管理系统权限项，编码格式 资源:操作，创建后不可修改         │
│ [ 搜索权限编码/名称...        ]                    [ + 创建权限 ]  │
│ ┌─────────────────────────────────────────────────────────────┐   │
│ │ 模块    │ 权限编码            │ 权限名称        │ 操作        │   │
│ │ [用户]  │ user:list           │ 查看用户        │ [编辑][删除]│   │
│ │ [角色]  │ role:assign         │ 分配角色权限    │ [编辑][删除]│   │
│ │ [Agent] │ agent:operate       │ 启动/停止 Agent │ [编辑][删除]│   │
│ └─────────────────────────────────────────────────────────────┘   │
│ 共 N 条                                       [上一页] 1 2 [下一页]│
└──────────────────────────────────────────────────────────────────┘
```

| 元素/交互 | 权限与规则 |
|---|---|
| 页面访问 | 需 `permission:list`，否则无权限访问页 |
| 搜索 | 分页搜索编码/名称；回车或防抖触发 |
| 模块徽标 | 按 `code.split(':')[0]` 映射中文模块名与固定配色；覆盖 user、role、permission、provider、model、prompt、knowledge、tool、agent；未知前缀展示原文 |
| 创建权限按钮 | `permission:create`；无权限不渲染；弹窗字段：权限编码、权限名称、描述；编码提示"格式：资源:操作，如 agent:create"；前端校验非空与冒号格式；保存中禁用；错误展示 |
| 编辑按钮 | `permission:update`；无权限不渲染；弹窗中编码只读禁用，仅可改名称、描述 |
| 删除按钮 | `permission:delete`；无权限不渲染；确认弹窗说明"删除后引用该权限的角色关联将被解除"；确认后删除并刷新 |
| 只读视角（`operator`） | 有 `permission:list`，隐藏创建/编辑/删除入口 |
| 加载/空态/分页 | 加载占位；空列表提示；分页控件显示总条数与页码 |

### 3.3 创建/编辑权限弹窗

```text
┌─ 创建权限 ──────────────────────┐
│ 权限编码  [ 如 agent:create    ]  │
│           （编辑时只读禁用）      │
│ 权限名称  [ 如 创建 Agent       ]  │
│ 描述      [ 可选                ]  │
│ [错误提示（条件显示）]            │
│                [取消]  [保存]    │
└─────────────────────────────────┘
```

- 编码格式帮助文字常驻显示；错误文字红色紧邻字段；保存成功关闭弹窗并刷新列表。
- 颜色规范沿用 `v9_system.html`：各模块徽标使用区分度明确的浅底深字标签。

### 3.4 交互与视觉规范

- 仅 PC 布局，最小宽度 1280px；表格固定表头、行悬停高亮、分页样式统一。
- 可访问性：模块徽标不单独依赖颜色传达信息（同时显示文字）；表单错误与输入框关联。
- 与角色分配权限弹窗共享权限清单数据来源与模块分组顺序。

---

## 4. 数据库设计

### 4.1 概念模型（类图）

```mermaid
classDiagram
    class Permission {
      +int id
      +string code
      +string name
      +string description
      +datetime created_at
      +datetime updated_at
    }
    class Role {
      +int id
      +string code
      +string name
    }
    class RolePermission {
      +int role_id
      +int permission_id
    }
    class PermissionCatalog {
      +string code
      +string name
      +string module
      +string action
    }
    Permission "1" --> "*" RolePermission : 被授予
    Role "1" --> "*" RolePermission : 包含
    PermissionCatalog ..> Permission : 种子/升级生成 44 项
    note "code 全局唯一且创建后不可变；没有通配符权限"
```

### 4.2 物理模型（ER 图）

```mermaid
erDiagram
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : "被授予"
    ROLES ||--o{ ROLE_PERMISSIONS : "包含"

    PERMISSIONS {
      bigint id PK "自增"
      varchar code UK "权限编码，唯一索引，创建后不可修改"
      varchar name "权限名称"
      varchar description "权限描述，可空"
      datetime created_at "创建时间"
      datetime updated_at "更新时间"
    }
    ROLE_PERMISSIONS {
      bigint role_id PK,FK "roles.id ON DELETE CASCADE"
      bigint permission_id PK,FK "permissions.id ON DELETE CASCADE"
    }
    ROLES {
      bigint id PK
      varchar code UK
      varchar name
    }
```

### 4.3 约束、索引与升级要点

| 项 | 要求 |
|---|---|
| 唯一约束 | `permissions.code` UNIQUE；服务层提供冲突可读错误 |
| 不可变性 | `code` 创建后不可修改（Schema 更新模型不包含 `code`） |
| 主键 | `BigInteger().with_variant(Integer, "sqlite")` 自增 |
| 外键级联 | `role_permissions.permission_id` `ON DELETE CASCADE`，删除权限自动解除角色关联 |
| 表结构变更 | 本模块无新增表/列；平台级 `users.token_version` 与 `system_meta` 由 platform-plan 的同一 V2 Alembic 迁移创建；权限模块自身仅数据升级 |
| 种子 | 44 项来自集中权限常量，按 code 幂等插入；已有记录不覆盖名称/描述；一次性升级由 `system_meta.rbac_seed_version` 闸门控制 |
| 废弃清理 | 仅清理 `user:update`、`agent:*`、`model:*`、`prompt:*`、`knowledge:*`、`tool:*` 六项及其关联 |
| 自定义保护 | 自定义权限不因不在 44 项清单内而被删除 |

---

## 5. 实施任务拆解

| 编号 | 任务 | 产出 | 依赖 |
|---|---|---|---|
| P-01 | 44 项权限常量定义设计 | 权限清单表（编码/名称/描述/资源模块/操作动词）；提示 `require_permission` 与种子共享来源 | platform-plan P-03 |
| P-02 | 权限接口权限接入清单 | 6 个路由与 `require_permission` 映射表；匿名/越权响应说明 | platform-plan P-05 |
| P-03 | 编码规范与校验设计 | 编码格式规则、创建校验提示、禁止通配、不可修改约束、唯一性冲突处理 | 无 |
| P-04 | 删除与级联语义设计 | 删除权限解除角色关联说明；确认弹窗提示文案 | role-plan |
| P-05 | 种子与升级清理设计 | 一次性升级（`system_meta.rbac_seed_version` 闸门）、按 code 幂等补齐且不覆盖既有名称/描述、6 项白名单清理、自定义权限保留、幂等/不覆盖验证用例 | platform-plan P-10 |
| P-06 | 权限管理原型修订 | `docs/ui/v9_system.html` 权限管理区块：模块徽标映射、弹窗、只读视角、分页 | 无 |
| P-07 | 前端权限接入清单 | 创建/编辑/删除按钮权限映射与隐藏规则 | frontend-shell-plan |
| P-08 | 权限模块测试方案 | AC-08/09 路由矩阵与种子清理测试，接口 CRUD 权限测试 | P-01~P-05 |

---

## 6. 测试与验收

| 验收编号 | 验证要点 |
|---|---|
| AC-05 | `operator` 调用 `POST/PUT/DELETE /permissions` 返回 403；调用 `GET /permissions` 正常 |
| AC-08 | 应用全部业务路由均归类为公开/登录即可/权限编码，且与 4.2.3 矩阵一致；声明使用的权限编码全部存在于 44 项清单中（无清单外编码、无通配编码） |
| AC-09 | 种子定义的权限恰为 44 项且不含通配编码；升级仅清理 6 项废弃内置编码，不删除用户自定义权限；重复执行结果不变 |
| AC-10 | 前端 `operator` 仅可见权限列表，无创建/编辑/删除按钮；无 `permission:list` 看不到菜单且直接访问 `/system/permissions` 显示无权限页 |
| AC-14 | 一期权限 CRUD 与分页搜索回归通过 |

权限模块专项用例：

1. 匿名访问权限接口 → 401；`operator` 读成功、写 403；`admin` 全部成功。
2. 创建权限：重复 code 返回可读错误；缺少必要字段返回参数错误；编码字段不合法（空、无冒号、多个冒号、资源含大写/非法字符、操作不在统一动词集合、含 `*` 通配）均返回 `code=400` 与可读提示。
3. 更新权限：仅 name/description 可改；请求携带 code 不影响数据库 code（或被 Schema 拒绝）。
4. 删除权限：被角色引用时删除成功且 `role_permissions` 关联消失；角色再次查询不再包含该权限。
5. 种子/升级：
   - 空库初始化后权限恰为 44 项且全部匹配清单，且 `system_meta.rbac_seed_version="2"`。
   - 构造包含 6 项废弃编码 + 自定义权限 + 已被管理员改名的既有权限的存量库，首次升级后：6 项被删除、关联被清理、自定义权限仍在、既有权限名称/描述保持原值不被覆盖、用户与角色记录保留、`admin` 44 项、`operator` 9 项、写入标记 "2"。
   - 再次执行升级（标记已为 "2"）结果为 no-op，不产生重复数据、不报错。
6. 权限并集去重：两个角色含同一权限时 `/users/me` 返回的 `permissions` 仅出现一次。
7. 前端：模块徽标映射覆盖 9 类资源前缀；只读视角按钮隐藏；弹窗交互与错误提示。

---

## 7. 风险与注意事项

| 风险 | 缓解 |
|---|---|
| 权限编码散落魔法字符串导致声明与清单漂移 | 集中常量定义作为唯一事实来源；AC-08 自动化测试校验 |
| 清理逻辑误删自定义权限 | 仅按 6 项废弃编码白名单删除；单独测试"自定义权限保留" |
| 重复升级产生重复权限 | 按 code 查询幂等插入；唯一约束兜底 |
| 权限删除影响已有角色 | 外键级联解除关联；删除前弹窗提示影响；测试验证角色查询结果 |
| 旧通配编码仍被缓存/前端引用 | 升级清理后，后端精确匹配自然失效；前端按钮按新权限编码控制 |
| 模块标签未覆盖新资源前缀 | 更新标签/颜色映射并测试未知前缀回退展示 |

---

## 8. 交付物清单

- 本次交付为计划文档，不包含实现代码或原型 HTML 文件
- 本文档：`docs/design/plans/permission-plan.md`
- 关联文档：`role-plan.md`、`platform-plan.md`、`frontend-shell-plan.md`、`user-plan.md`
- 实现阶段（非本次）：权限常量模块、权限接口权限接入、种子/升级清理逻辑、权限管理原型修订/页面、权限模块与升级自动化测试
