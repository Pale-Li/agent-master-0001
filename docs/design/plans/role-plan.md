# 角色模块实施计划书（role-plan）

> 文档版本：V1.0　编写日期：2026-12-17　依据：`docs/prd/PROJECT_SPEC_V2.md`（FR-B1、FR-B2、FR-B3、FR-B4、FR-B5、3.2、5.2、AC-03/05/07/09/10/13）
> 对应代码模块：`src/modules/role/`（model/schema/repository/service/api）
> 模块定位：RBAC 授权载体。V2 将角色 CRUD 与权限分配接口全部纳入权限校验，落实内置角色保护、默认角色权限（admin 44 项 / operator 9 项只读）及存量升级。

---

## 1. 模块定位与范围

### 1.1 目标

| 编号 | 目标 |
|---|---|
| G-R1 | 角色全部接口接入权限校验：`role:list/create/update/delete/assign` |
| G-R2 | 内置 `admin` 角色不可删除；角色 `code` 创建后不可修改（更新仅允许 name/description） |
| G-R3 | 角色权限分配接口生效并实时影响该角色下用户的下一次请求 |
| G-R4 | 默认角色定义落地：`admin` 拥有全部 44 项权限；`operator` 拥有 9 项只读权限；自定义角色创建时无权限 |
| G-R5 | 存量库升级：保留自定义角色及其仍有效权限，清理 6 项废弃内置权限关联，幂等可重复 |

### 1.2 范围

- 接口：`GET /roles/search`、`GET /roles/`、`GET /roles/{role_id}`、`POST /roles`、`PUT /roles/{role_id}`、`DELETE /roles/{role_id}`、`PUT /roles/{role_id}/permissions`。
- 角色 Schema/Service/API 与权限校验接入、内置角色保护。
- 角色管理前端页面（系统管理-角色管理）与分配权限交互设计。
- 角色的种子与升级逻辑（与 platform-plan 协同）。

### 1.3 非范围

- 用户与角色的绑定接口（见 user-plan：`PUT /users/{user_id}/roles`）。
- 权限项本身的 CRUD 与清单定义（见 permission-plan / platform-plan）。
- 数据权限/行级权限。
- 角色删除时对用户的自定义联动规则（沿用数据库外键级联解除关联）。

### 1.4 架构约束（已确定）

- 前后端分离：React PC Web + FastAPI；角色接口前缀 `/api/v1/roles`。
- 分层：api → service → repository → ORM model；Schema Pydantic v2。
- 授权：显式依赖注入 `require_permission("<code>")`；超管特判放行；权限并集精确匹配。
- 响应外层保持 `{code, message, data}`。

---

## 2. 架构设计

### 2.1 模块分层

| 层级 | 职责 | V2 变更点 |
|---|---|---|
| API | 路由、权限依赖、统一响应 | 7 个路由逐一添加 `require_permission` |
| Schema | `RoleCreate/RoleUpdate/RoleRead/RoleAssignPermissions` | 明确 `RoleUpdate` 仅允许 name/description（不含 code）；`RoleRead` 嵌套权限列表保持兼容 |
| Service | 角色 CRUD、分配权限、内置角色保护 | 新增：删除 `admin` 拦截、管理规则校验、确保权限 ID 存在性校验说明 |
| Repository | 角色查询、分页搜索、关联更新 | 沿用既有；按需补充按 code 查询 |
| Model | `Role`、`role_permissions`、`user_roles` | 无新增表/字段；关联关系与级联保持不变 |

### 2.2 接口与权限矩阵

除 `/health` 外均省略前缀 `/api/v1`：

| 方法 | 路径 | 访问要求 | 说明 |
|---|---|---|---|
| GET | `/roles/search` | `role:list` | 分页搜索角色（`PageParams`） |
| GET | `/roles/` | `role:list` | 全部角色列表（用于用户分配角色下拉/复选） |
| GET | `/roles/{role_id}` | `role:list` | 角色详情（含权限列表） |
| POST | `/roles` | `role:create` | 创建角色（code、name、description） |
| PUT | `/roles/{role_id}` | `role:update` | 修改角色（仅 name/description；code 不可改） |
| DELETE | `/roles/{role_id}` | `role:delete` | 删除角色（内置 admin 拒绝；关联自动解除） |
| PUT | `/roles/{role_id}/permissions` | `role:assign` | 覆盖式分配角色权限（permission_ids） |

权限语义说明：

- 读接口（含 `/roles/` 列表）统一 `role:list`；`operator` 的 9 项只读权限含 `role:list`，因此只读角色可查看角色与权限配置但不能写。
- 越权尝试返回 `code=403, message="无操作权限"`（或包含权限编码的可读提示，不泄露内部实现细节）。
- 目标角色不存在、权限 ID 不存在等返回可读业务错误（沿用一期约定）。

### 2.3 RBAC 自身管理保护（FR-B5）

| 规则 | 设计 |
|---|---|
| 内置 `admin` 角色不可删除 | `DELETE /roles/{role_id}`：若目标角色 `code == "admin"`，抛出业务错误（如"内置管理员角色不可删除"），不执行删除 |
| `operator` 与自定义角色 | PRD 仅规定 `admin` 内置不可删除；`operator` 与自定义角色按一期允许编辑/删除及权限分配（PRD 第 9 章第 4 条：`operator` 默认权限可由管理员调整）。本计划不将 `operator` 认定为受保护内置角色（仅 `admin` 不可删除，按 PRD FR-B5 执行）；若未来需求要求保护 `operator`，按变更流程扩展。`operator` 角色与 `operator/123456` 演示账号仅在空库初始化或 V2 首次升级（`system_meta.rbac_seed_version` 缺失或小于 "2"）时创建，之后被管理员删除不会在下次启动复活 |
| 内置 `admin` 角色 `code` 不可修改 | `RoleUpdate` Schema 仅含 `name`、`description`；所有角色 `code` 创建后不可修改；更新接口忽略/拒绝 `code` 字段 |
| 内置 `admin` 角色权限保护 | `admin` 初始拥有全部 44 项权限；仅在角色首次创建或 V2 首次升级时补齐一次（升级版本标记控制），之后管理员调整保留（V2 未禁止调整）；后续启动不重新授予已移除权限 |
| 删除角色后关联解除 | `user_roles`、`role_permissions` 外键 `ON DELETE CASCADE` 自动清除 |
| 角色 `code` 唯一 | 创建时校验唯一性，冲突返回可读业务错误 |
| 自定义角色 | 创建时无权限（`permissions=[]`），由管理员通过 `/roles/{role_id}/permissions` 分配 |

### 2.4 默认角色与权限分配（3.2 / FR-B4）

| 角色 code | 名称 | 默认权限 | 约束 |
|---|---|---|---|
| `admin` | 管理员 | 全部 44 项权限编码 | 内置，不可删除，code 不可改 |
| `operator` | 运营人员 | 9 项只读：`user:list`、`role:list`、`permission:list`、`provider:list`、`model:list`、`prompt:list`、`knowledge:list`、`tool:list`、`agent:list` | 可编辑权限分配 |
| 自定义角色 | 管理员创建 | 创建时无权限 | 可增删改、可分配权限 |

角色权限分配设计：

- 请求 `{permission_ids: [int]}` 覆盖角色当前权限集合。
- 校验所有 `permission_ids` 存在；不存在的 ID 返回业务错误（或在服务层明确拒绝，保持数据一致性）。
- 分配完成后，该角色下所有用户无需重新登录，下一次请求按最新权限并集判定（后端每次请求加载用户及角色权限）。
- 权限分配弹窗按权限编码前缀（冒号前）分组展示模块，便于管理员批量选择只读/写操作。

### 2.5 实时生效机制说明

- 授权判定在每次请求时加载当前用户的角色与权限（依赖现有`lazy="selectin"` 查询方式，不引入额外多次往返）。
- 管理员修改角色权限或用户角色后：该用户已持有的 token 仍有效，但下一次请求即使用最新权限判定。
- 前端以下一次拉取 `/users/me`（刷新或重新登录）为准；后端实时生效不依赖前端刷新。

### 2.6 存量升级与种子（与 platform-plan 5.2 / 4.4 一致）

1. 一次性 V2 升级（`system_meta.rbac_seed_version` 缺失或 < "2"）时：确保 `admin` 角色存在并按权限编码补齐 44 项关联。
2. 一次性 V2 升级时：确保 `operator` 角色存在并授予 9 项只读权限；若管理员此前已存在同名角色/账号，沿用既有账号（不重置密码）。
3. 清理 6 项废弃内置权限（`user:update`、`agent:*`、`model:*`、`prompt:*`、`knowledge:*`、`tool:*`）及其 `role_permissions` 关联；只清理该白名单，保留自定义权限。
4. 自定义角色记录保留；其引用的废弃编码随清理失效，升级说明提示管理员按新清单重新分配。
5. 幂等：升级完成后写入 `system_meta.rbac_seed_version="2"`；重复执行跳过升级动作，不产生重复关联、不报错。
6. 管理员调整保留：`admin`/`operator` 默认权限只在空库初始化或 V2 首次升级时授予一次（由 platform-plan 4.4 的 `system_meta` 标记控制）；升级后管理员对角色权限的调整、以及删除 `operator` 角色或演示账号的操作，在后续启动/重复升级中保持不变（不重新授予、不复活）。PRD 第 9 章第 4 条允许管理员调整 `operator` 默认权限。

---

## 3. UI 设计（静态原型）

### 3.1 原型清单

| 原型文件 | 页面 | 变更 |
|---|---|---|
| `docs/ui/v9_system.html` | 系统管理-角色管理 | 在现有原型基础上补充：角色列表列设计、分配权限按模块分组、内置 admin 不可删除态、`operator` 只读视角（隐藏创建/编辑/删除/分配权限） |
| 现有 `v1`–`v9` 其他原型 | — | 菜单/系统管理子项按权限隐藏由 frontend-shell-plan 统一规范 |

### 3.2 角色管理页面（`/system/roles`）

```text
┌─ 角色管理 ────────────────────────────────────────────────────────┐
│ 说明文字：管理系统角色及权限分配                                     │
│ [ 搜索角色名称/编码...        ]                    [ + 创建角色 ]  │
│ ┌─────────────────────────────────────────────────────────────┐   │
│ │ 角色编码 │ 角色名称 │ 描述          │ 权限数/标签 │ 操作       │   │
│ │ admin    │ 管理员   │ 系统管理员…   │ 44 项       │ [权限]     │   │
│ │ operator │ 运营人员 │ 日常业务…     │ 9 项        │ [编辑][权限][删除]│
│ │ custom   │ 自定义…  │ …             │ N 项        │ [编辑][权限][删除]│
│ └─────────────────────────────────────────────────────────────┘   │
│ 共 N 条                                       [上一页] 1 2 [下一页]│
└──────────────────────────────────────────────────────────────────┘
```

| 元素/交互 | 权限与规则 |
|---|---|
| 页面访问 | 路由需 `role:list`；无权限进入无权限页 |
| 搜索框 | 分页搜索角色（`/roles/search`） |
| 创建角色按钮 | `role:create`；无权限不渲染；弹窗字段：角色编码（创建后不可改）、角色名称、描述；前端校验编码格式（非空、建议小写字母/下划线，最终以服务端校验为准） |
| 编辑按钮 | `role:update`；无权限不渲染；弹窗中编码字段只读/禁用，仅可修改名称与描述；`admin` 角色编辑时 `code` 仍不可改 |
| 删除按钮 | `role:delete`；无权限不渲染；内置 `admin` 角色不显示删除按钮（或禁用并附提示"内置角色不可删除"，推荐不渲染删除入口）；其他角色删除前确认弹窗说明会解除关联 |
| 分配权限按钮/弹窗 | `role:assign`；无权限不渲染；打开后加载全部权限，按模块分组（用户、角色、权限、供应商、模型、Prompt、知识库、工具、Agent）展示复选框；回显角色当前已选权限；支持全选/取消；保存调用 `PUT /roles/{id}/permissions`，成功后刷新 |
| 只读视角（`operator`） | 创建/编辑/删除/分配权限按钮全部不渲染，可见列表与详情 |
| 错误提示 | 创建重复 code、删除 admin、403 等展示后端可读 `message` |
| 加载/空态/分页 | 加载中展示占位；空列表"暂无角色"；分页显示总数与翻页 |

### 3.3 分配权限弹窗

> 权限组合说明：弹窗加载全部权限依赖 `GET /permissions/`（`permission:list`）。按 platform-plan 2.5，建议 `role:assign` 配套授予 `permission:list`；缺少 `permission:list` 时弹窗展示明确提示（缺少 `permission:list`，无法加载权限列表），不白屏、不跳登录页。

```text
┌─ 分配权限：运营人员 (operator) ─────────────────────────┐
│ 用户    ☑ user:list  ☐ user:create  ☐ user:assign …     │
│ 角色    ☑ role:list  ☐ role:create  ☐ role:update …     │
│ 权限    ☑ permission:list  ☐ permission:create …        │
│ 供应商  ☑ provider:list  ☐ provider:create …            │
│ 模型    ☑ model:list  ☐ model:create …                  │
│ Prompt  ☑ prompt:list  …                                │
│ 知识库  ☑ knowledge:list …                              │
│ 工具    ☑ tool:list  …                                  │
│ Agent   ☑ agent:list  ☐ agent:create …                  │
│ 已选 N 项                          [取消]  [保存]        │
└─────────────────────────────────────────────────────────┘
```

- 弹窗内容区可滚动（最大高度限制），模块分组标题固定清晰；每个权限展示编码与中文名称。
- 保存中禁用按钮并显示"保存中..."；取消不提交；保存失败展示错误且保留已选状态。

### 3.4 交互与视觉规范

- 沿用 `docs/ui/v9_system.html` 视觉：主色 `#2563EB`、表格固定表头、徽标展示权限数量与角色编码。
- 仅 PC 布局；弹窗支持 Esc/遮罩点击关闭（提交中禁止关闭）。
- 可访问性：复选框分组具备可读标签；颜色不是唯一状态区分手段。
- Mock 模式保持一期现状，不纳入 V2 权限验收。

---

## 4. 数据库设计

### 4.1 概念模型（类图）

```mermaid
classDiagram
    class Role {
      +int id
      +string code
      +string name
      +string description
      +datetime created_at
      +datetime updated_at
      +isBuiltin() bool
    }
    class Permission {
      +int id
      +string code
      +string name
      +string description
    }
    class User {
      +int id
      +string username
    }
    class RolePermission {
      +int role_id
      +int permission_id
    }
    class UserRole {
      +int user_id
      +int role_id
    }
    Role "1" --> "*" RolePermission : 拥有
    Permission "1" --> "*" RolePermission : 被授予
    User "1" --> "*" UserRole : 拥有
    Role "1" --> "*" UserRole : 被分配
    note "admin 为内置角色（code 固定且不可删除）；删除角色级联解除关联"
```

### 4.2 物理模型（ER 图）

```mermaid
erDiagram
    ROLES ||--o{ ROLE_PERMISSIONS : "包含"
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : "被引用"
    ROLES ||--o{ USER_ROLES : "被分配"
    USERS ||--o{ USER_ROLES : "拥有"

    ROLES {
      bigint id PK "自增"
      varchar code UK "角色编码，唯一，创建后不可修改"
      varchar name "角色名称"
      varchar description "描述，可空"
      datetime created_at "创建时间"
      datetime updated_at "更新时间"
    }
    ROLE_PERMISSIONS {
      bigint role_id PK,FK "roles.id ON DELETE CASCADE"
      bigint permission_id PK,FK "permissions.id ON DELETE CASCADE"
    }
    USER_ROLES {
      bigint user_id PK,FK "users.id ON DELETE CASCADE"
      bigint role_id PK,FK "roles.id ON DELETE CASCADE"
    }
    PERMISSIONS {
      bigint id PK
      varchar code UK
      varchar name
      varchar description
    }
    USERS {
      bigint id PK
      varchar username UK
      boolean is_active
      boolean is_superuser
    }
```

### 4.3 约束、索引与升级要点

| 表/字段 | 约束/索引 | 说明 |
|---|---|---|
| `roles.code` | UNIQUE | 全局唯一角色标识；`admin` 为内置不可删除编码；`operator` 为默认演示角色编码（PRD FR-B5 仅要求 `admin` 不可删除，未限制 `operator` 删除）；所有角色 `code` 创建后不可修改 |
| `roles.name` | 普通字段 | 显示名称 |
| `role_permissions` | 复合主键 `(role_id, permission_id)` | 防重复；两外键 `ON DELETE CASCADE` |
| `user_roles` | 复合主键 `(user_id, role_id)` | 防重复；两外键 `ON DELETE CASCADE` |
| 表结构变更 | 无（本模块） | 本模块不新增表/列；平台级 `users.token_version` 与 `system_meta` 由 platform-plan 的同一 V2 Alembic 迁移创建；角色模块仅数据升级 |

种子/升级数据要求（AC-09）：

- `admin`：绑定 44 项权限；`operator`：绑定 9 项只读权限（默认授权仅首次创建/V2 首次升级执行一次，之后管理员调整不被覆盖）；演示账号 `operator/123456` 绑定 `operator` 角色（账号创建详见 user-plan / platform-plan）。
- 重复执行升级结果一致；不删除自定义角色；仅清理 6 项废弃内置权限及关联。
- 升级前自定义角色引用的废弃通配/旧内置编码被清理后不再生效，需管理员按 44 项清单重新分配（在升级文档/日志中提示）。

---

## 5. 实施任务拆解

| 编号 | 任务 | 产出 | 依赖 |
|---|---|---|---|
| R-01 | 权限矩阵与依赖接入清单 | 7 个路由的 `require_permission` 映射表；异常返回码确认 | platform-plan P-03/P-05 |
| R-02 | 内置角色保护设计 | `admin` 不可删除、code 不可修改校验规则与错误提示；`RoleUpdate` 字段边界 | 无 |
| R-03 | 权限分配规则设计 | `permission_ids` 存在性校验、覆盖式更新、删除后关联解除、实时生效说明 | permission-plan |
| R-04 | 默认角色与升级清单 | admin 44 项 / operator 9 项映射表；6 项废弃编码清理白名单；`system_meta.rbac_seed_version` 一次性闸门、幂等/不复活校验点 | platform-plan P-10 |
| R-05 | 角色管理原型修订 | `docs/ui/v9_system.html` 角色管理区块：列表、编辑弹窗、分配权限分组弹窗、只读视角、admin 保护态 | 无 |
| R-06 | 前端权限与交互接入清单 | 创建/编辑/删除/分配权限按钮权限映射；错误提示；分页与加载态 | frontend-shell-plan |
| R-07 | 角色模块测试方案 | AC-03/05/07/09/10/13 及专项用例（第 6 章） | R-01~R-04 |
| R-08 | 分配权限弹窗权限组合与默认授权一次化 | 按 platform-plan 2.5 实现 `permission:list` 降级提示；默认授权仅首次/V2 升级执行一次的升级标记与回归用例 | R-03, R-04 |

---

## 6. 测试与验收

| 验收编号 | 验证要点 |
|---|---|
| AC-03 | 种子基线环境下 `admin`（经 `/users/me`）返回全部 44 项；`operator` 返回 9 项只读 |
| AC-05 | `operator` 调用 `POST /roles`、`DELETE /roles/{id}`、`PUT /roles/{id}`、`PUT /roles/{id}/permissions` 均返回 403；调用 `GET /roles/`、`GET /roles/search` 正常 |
| AC-07 | 管理员给角色增删权限后，该角色用户不重新登录，下一次请求即按新权限判定（例如新增 `agent:create` 后立即能创建 Agent；移除后立即 403） |
| AC-09 | `admin` 角色恰有 44 项权限；`operator` 角色恰有 9 项只读权限；种子无通配编码；重复执行升级结果不变 |
| AC-10 | 前端 `operator` 看到角色管理列表但看不到创建/编辑/删除/分配权限入口；缺少 `role:list` 看不到菜单；直接访问 `/system/roles` 显示无权限页 |
| AC-13 | 删除内置 `admin` 角色被拒绝并返回可读业务错误；其他角色可正常删除且关联自动解除 |
| AC-14 | 一期角色 CRUD 与权限分配回归通过 |

角色模块专项用例：

1. 匿名访问角色全部接口 → 401。
2. `operator` 只读访问成功、全部写接口 403。
3. 创建角色：重复 code 被拒绝；创建后 `permissions=[]`。
4. 更新角色：仅修改 name/description 成功；尝试修改 code 不生效/被拒绝；内置 admin 的 code 保持 `admin`。
5. 删除 admin → 业务错误且角色仍存在；删除自定义角色 → 成功，相关 `user_roles`/`role_permissions` 关联解除。
6. 分配权限：传入不存在权限 ID 被拒绝；传入合法 ID 全部替换角色权限；分配后用户权限并集实时更新。
7. 前端：分配权限弹窗分组、回显、保存、失败提示；缺少 `permission:list` 时弹窗展示缺失权限提示；`operator` 视角按钮不渲染。
8. 管理员调整保留：升级后管理员撤销 `operator` 的 `agent:list`，重新执行升级脚本/重启服务后该权限仍为撤销状态（不被默认权限补齐恢复）。
8-1. 删除不复活：管理员删除 `operator` 角色或 `operator/123456` 账号后，重启/重复执行升级脚本，二者不被重新创建。
9. 前端：仅有 `role:assign` 无 `permission:list` 时打开分配权限弹窗展示缺失权限提示，不白屏、不跳登录页。

---

## 7. 风险与注意事项

| 风险 | 缓解 |
|---|---|
| 误删内置 admin 角色导致系统不可管理 | 服务端硬校验 `code == "admin"` 拒绝删除；前端同时隐藏删除入口 |
| 角色 code 被修改破坏权限/账号绑定语义 | Schema 不含 code 更新字段；服务端保持不可变 |
| 分配权限覆盖导致误操作 | 弹窗回显当前权限并明确"保存将替换"；保存需管理员确认 |
| 升级清理误删自定义权限 | 仅按 6 项废弃编码白名单清理；保留自定义权限并测试验证 |
| 存量自定义角色权限失效 | 升级提示已废弃编码清理影响，管理员按 44 项清单重配 |
| 角色删除后用户权限未即时变化 | 每次请求从数据库加载，外键级联删除后立即生效；测试覆盖 |

---

## 8. 交付物清单

- 本次交付为计划文档，不包含实现代码或原型 HTML 文件
- 本文档：`docs/design/plans/role-plan.md`
- 关联文档：`permission-plan.md`、`user-plan.md`、`platform-plan.md`、`frontend-shell-plan.md`
- 实现阶段（非本次）：角色接口权限接入与保护逻辑、权限分配交互、角色管理原型修订/页面、角色模块与升级脚本测试
