# 用户模块实施计划书（user-plan）

> 文档版本：V1.0　编写日期：2026-12-17　依据：`docs/prd/PROJECT_SPEC_V2.md`（FR-A3、FR-A4、FR-B3、FR-B5、AC-03/04/05/10/13）
> 对应代码模块：`src/modules/user/`（model/schema/repository/service/api）
> 模块定位：RBAC 主体之一。V2 在保留一期用户增删查与角色分配接口的基础上，补齐 `/users/me` 权限信息返回与修改密码能力，并对全部用户接口接入权限校验与自身管理保护。

---

## 1. 模块定位与范围

### 1.1 目标

| 编号 | 目标 |
|---|---|
| G-U1 | `GET /users/me` 返回当前用户基础信息、角色摘要与去重权限编码集合（超管返回权限表中的全部权限编码，种子基线环境恰为 44 项），登录即可访问 |
| G-U2 | 新增 `PUT /users/me/password`：校验旧密码、新密码 6–32 位且不与旧密码相同；成功更新哈希并递增 `token_version` 使旧 token 立即失效 |
| G-U3 | 现有用户管理接口全部接入 `require_permission`（`user:list/create/assign/delete`） |
| G-U4 | 删除用户保护：不能删除自己；不能删除最后一个启用中的超管 |
| G-U5 | 接口路径、请求/响应外层格式与一期保持兼容；仅做向后兼容扩展与新接口新增 |

### 1.2 范围

- 接口：`/users/me`、`/users/me/password`（新增）、`/users/search`、`/users`、`/users/{user_id}`、`/users/{user_id}/roles`（GET/PUT）、`POST /users`、`DELETE /users/{user_id}`。
- 用户 ORM/Schema/Repository/Service/API 与迁移（`users.token_version`）。
- 用户管理页面（系统管理-用户管理）与个人中心/设置-修改密码前端入口（权限控制遵循 frontend-shell-plan）。

### 1.3 非范围

- 用户资料编辑接口（修改邮箱、启用/禁用用户界面等）不在 V2 新增。
- 重置密码（管理员为他人重置）不在 V2 需求内。
- 角色与权限本身的 CRUD（见 role-plan、permission-plan）。
- 登录接口本体（见 auth-plan）与验证码（见 captcha-plan）。

### 1.4 架构约束（已确定）

- 前后端分离：React PC Web + FastAPI；用户接口统一前缀 `/api/v1/users`。
- 分层：api（依赖注入 + 权限声明）→ service（业务规则）→ repository（数据访问）→ ORM model；Schema 使用 Pydantic v2。
- 响应统一 `ResponseSchema{code, message, data}`；业务错误 `BizException(code, message)`，HTTP 200。
- 认证：JWT Bearer；授权：`require_permission(code)`；`is_superuser=true` 特判放行。

---

## 2. 架构设计

### 2.1 模块分层

| 层级 | 职责 | V2 变更点 |
|---|---|---|
| API | 路由、权限依赖声明、异常由全局处理器转换 | 各路由加 `require_permission`；新增 `/users/me/password`；`/users/me` 保持登录即可 |
| Schema | 请求/响应模型与校验 | `UserRead` 保留兼容；`/users/me` 响应扩展 `is_superuser`、`roles`、`permissions`；新增修改密码请求模型与校验 |
| Service | 用户 CRUD、角色分配、当前用户权限聚合、改密、删除保护 | 新增权限聚合、改密、删除保护；`user:assign` 逻辑保持 |
| Repository | 基于 `BaseRepository` 的查询与分页 | 按需增加按条件统计启用超管数量等查询 |
| Model | `User` ORM、`user_roles` 关联 | 新增 `token_version` 字段（Integer，NOT NULL，默认 0） |

### 2.2 接口与权限矩阵

除 `/health` 外均省略公共前缀 `/api/v1`：

| 方法 | 路径 | 访问要求 | 说明 |
|---|---|---|---|
| GET | `/users/me` | 登录即可 | 返回当前用户 + 角色摘要 + 权限编码数组 |
| PUT | `/users/me/password`（新增） | 登录即可 | 修改当前登录用户自己的密码 |
| GET | `/users/search` | `user:list` | 分页搜索用户（`PageParams` → `PageResult`） |
| GET | `/users` | `user:list` | 用户列表（保持一期路径与响应结构） |
| GET | `/users/{user_id}` | `user:list` | 用户详情（含角色） |
| GET | `/users/{user_id}/roles` | `user:list` | 用户角色列表 |
| POST | `/users` | `user:create` | 创建用户（用户名/邮箱/初始密码，密码哈希存储） |
| PUT | `/users/{user_id}/roles` | `user:assign` | 分配用户角色（覆盖式设置角色 ID 集合） |
| DELETE | `/users/{user_id}` | `user:delete` | 删除用户（含自身/最后超管保护） |

安全约束：

- 所有接口匿名访问均返回业务 `code=401`（由 `get_current_user`/`require_permission` 统一产生）。
- 不要求登录即可接口做权限编码校验；不得为 `user:list` 等接口遗漏权限依赖。
- 前端路由/按钮权限对应：`/system/users` 页面需 `user:list`；创建按钮 `user:create`；分配角色 `user:assign`；删除 `user:delete`。

### 2.3 `/users/me` 设计（FR-A3）

响应 `data` 字段：

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | int | 用户 ID |
| `username` | string | 用户名 |
| `email` | string | 邮箱 |
| `is_active` | bool | 是否启用 |
| `is_superuser` | bool | 是否超级管理员 |
| `roles` | `[{id, code, name}]` | 角色摘要列表，不含权限明细 |
| `permissions` | `string[]` | 该用户通过所有角色获得的权限编码去重数组 |

计算规则：

1. 查询当前用户及其角色（`lazy="selectin"` 已加载角色）。
2. 聚合所有角色的权限编码并去重（建议顺序稳定，如按权限清单顺序或编码字典序，保证响应可预期）。
3. `is_superuser=true` 时，`permissions` 返回 `permissions` 表中的**全部权限编码**（包括管理员自定义的权限；种子基线环境恰为 44 项，AC-03 在该基线下断言 44 项）。
4. 普通用户返回角色并集；无角色时 `roles=[]`、`permissions=[]`。
5. 该接口为登录即可，不要求任何权限编码。
6. 兼容性：一期 `/users/me` 返回的用户字段保留；新增字段属于向后兼容扩展。

### 2.4 修改密码设计（FR-A4）

接口：`PUT /api/v1/users/me/password`，请求 `{old_password, new_password}`。

校验规则（按顺序）：

| 序号 | 校验 | 失败行为 |
|---|---|---|
| 1 | 必填校验 | 参数类业务错误，提示可读 |
| 2 | 旧密码与当前用户哈希校验一致 | 业务错误 `code=10003`，提示"原密码错误"或等价语义 |
| 3 | 新密码长度 6–32 位 | 参数类业务错误统一使用 `code=400`，提示"新密码长度需为 6–32 位" |
| 4 | 新密码不得与旧密码相同 | 参数类业务错误 `code=400`，提示"新密码不能与原密码相同" |
| 5 | 其他（如新密码为纯空白） | 参数类业务错误 `code=400`，提示可读 |

成功行为：

1. 使用 bcrypt 生成新密码哈希并更新 `hashed_password`。
2. 在同一事务内将 `users.token_version` 自增 1（与 auth-plan 校验字段一致）。
3. 提交事务；返回成功响应（`ResponseSchema` 数据可为布尔或空值，保持统一外层）。
4. 该用户此前签发的所有 token 立即失效（由 `get_current_user` 校验 JWT `tv == user.token_version` 实现，见 auth-plan 2.6；与时间精度无关，同秒场景确定生效）；旧密码不能再登录，新密码登录签发的新 token 携带自增后的 `token_version`，可正常访问。
5. 只能修改当前登录用户的密码，请求中不接受目标用户 ID。

### 2.5 删除用户保护设计（FR-B5）

`DELETE /users/{user_id}` 执行前置校验：

| 场景 | 处理 |
|---|---|
| 目标用户为当前登录用户本人 | 拒绝，业务错误提示"不能删除当前登录用户" |
| 目标用户是 `is_superuser=true` 且 `is_active=true`，且删除后不再存在其他启用中的超管（即它是最后一个启用超管） | 拒绝，业务错误提示"不能删除最后一个启用中的超级管理员" |
| 目标用户不存在 | 业务错误（资源不存在类，沿用一期约定） |
| 其他 | 删除用户，关联 `user_roles` 由外键级联解除 |

统计"启用中的超管数量"时建议在事务内查询并保持删除原子性，避免并发场景下删掉最后一个超管。

### 2.6 创建用户与角色分配（保持兼容 + 权限接入）

- 创建用户：请求 `{username, email, password}`；邮箱使用 `EmailStr` 校验；用户名/邮箱唯一性冲突返回可读业务错误；密码使用 bcrypt 哈希存储，响应不返回哈希；默认 `is_active=true`、`is_superuser=false`（是否允许创建超管不在 V2 新增范围）。
- 分配角色：请求 `{role_ids: [int]}`；校验角色存在；覆盖式更新用户角色关联；返回用户与角色信息；前端无 `user:assign` 时隐藏入口。
- 管理员调整用户角色后，该用户无需重新登录，下一次请求后端按最新权限判定（每次请求加载用户及角色权限）。

---

## 3. UI 设计（静态原型）

### 3.1 原型清单

| 原型文件 | 页面 | 状态 |
|---|---|---|
| `docs/ui/v9_system.html` | 系统管理（用户管理区块） | 在现有原型基础上补充：只读角色视角、分配角色弹窗、删除保护错误提示 |
| `docs/ui/v12_profile_password.html` | 个人中心/设置-修改密码 | 新增（与 frontend-shell-plan 共用） |
| 现有 `v1_dashboard.html` 等 | 用户信息展示处 | 侧边栏用户区显示 `/users/me` 的用户名/邮箱，不展示权限明细 |

### 3.2 用户管理页面（`/system/users`）

```text
┌─ 用户管理 ────────────────────────────────────────────────────────┐
│ 说明文字：管理平台用户账户与角色分配                                 │
│ [ 搜索用户名/邮箱...          ]                    [ + 添加用户 ]  │
│ ┌─────────────────────────────────────────────────────────────┐   │
│ │ 用户名     │ 邮箱            │ 状态   │ 操作               │   │
│ │ admin      │ admin@example…  │ 启用   │ [角色] [删除]      │   │
│ │ operator   │ operator@…      │ 启用   │ [角色] [删除]      │   │
│ └─────────────────────────────────────────────────────────────┘   │
│ 共 N 条                                       [上一页] 1 2 [下一页]│
└──────────────────────────────────────────────────────────────────┘
```

| 元素/交互 | 权限与规则 |
|---|---|
| 页面访问 | 路由需 `user:list`，无权限显示无权限访问页 |
| 搜索框 | 输入关键字分页查询（`/users/search`）；回车或防抖触发 |
| 添加用户按钮 | `user:create`；无权限不渲染；弹窗字段：用户名、邮箱、初始密码（必填）；校验邮箱格式、密码必填；提交中禁用；错误展示在弹窗内 |
| 分配角色按钮/弹窗 | `user:assign`；弹窗加载全部角色复选框（角色名 + 编码），回显用户当前角色；保存后刷新列表 |
| 删除按钮 | `user:delete`；无权限不渲染；确认弹窗说明不可恢复；删除自己或最后一个超管时展示后端业务错误提示 |
| 只读视角（`operator`） | 无 `user:create`/`user:assign`/`user:delete` → 上述按钮全部不渲染，仅可查看与搜索 |
| 加载/空态 | 表格加载骨架/加载文字；空列表展示"暂无用户"；请求失败展示错误提示与重试 |
| 分页 | 显示总条数、页码、翻页按钮；页码变化重新查询 |

### 3.3 分配角色弹窗

> 权限组合说明：弹窗加载全部角色依赖 `GET /roles/`（`role:list`）。按 platform-plan 2.5，建议 `user:assign` 配套授予 `role:list`；缺少 `role:list` 时弹窗展示明确提示（缺少 `role:list`，无法加载角色列表），不白屏、不跳登录页。

```text
┌─ 分配角色 ───────────────┐
│ ☑ 管理员 (admin)          │
│ ☐ 运营人员 (operator)     │
│ ☐ 自定义角色 (custom)     │
│          [取消]  [保存]   │
└──────────────────────────┘
```

- 可滚动列表；角色加载失败显示错误；保存中禁用；成功后关闭并刷新。

### 3.4 修改密码页面/区块

```text
┌─ 修改密码 ──────────────────────────────┐
│ 原密码      [ ********              ]   │
│ 新密码      [ ********              ]   │
│ 确认新密码  [ ********              ]   │
│ 提示：6–32 位，不能与原密码相同           │
│ [错误提示条（条件显示）]                  │
│                         [取消] [保存修改]│
└─────────────────────────────────────────┘
```

| 交互 | 设计 |
|---|---|
| 入口 | 个人中心（`/profile`）与个人设置（`/settings`）内提供修改密码区块/弹窗 |
| 前端校验 | 必填；新密码长度 6–32；两次输入一致；新密码不等于原密码；校验失败不提交 |
| 提交 | 调用 `PUT /users/me/password`；提交中禁用按钮并显示"保存中..." |
| 成功 | 清除本地 token 与用户缓存 → 跳转 `/login` → 提示重新登录 |
| 失败 | 展示后端返回的 `message`（如"原密码错误"） |
| 权限 | 登录即可，无权限编码控制 |

### 3.5 视觉与交互规范

- 沿用 `docs/ui/v9_system.html` 样式：表格固定表头、悬停高亮、状态徽标（启用/禁用）、操作按钮图标化。
- 仅 PC 布局，最小宽度 1280px。
- 弹窗统一遮罩、Esc/取消关闭（提交中禁止关闭）、错误文字红色紧邻表单。

---

## 4. 数据库设计

### 4.1 概念模型（类图）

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
      +roles() Role[]
      +permissionCodes() string[]
    }
    class Role {
      +int id
      +string code
      +string name
      +string description
      +permissions() Permission[]
    }
    class Permission {
      +int id
      +string code
      +string name
      +string description
    }
    class UserRole {
      +int user_id
      +int role_id
    }
    User "1" --> "*" UserRole : 关联
    Role "1" --> "*" UserRole : 关联
    Role "1" --> "*" Permission : role_permissions
    note "User.permissionCodes() = 所有角色权限编码并集去重；is_superuser 返回 permissions 表全部权限编码（种子基线 44 项）"
```

### 4.2 物理模型（ER 图）

```mermaid
erDiagram
    USERS ||--o{ USER_ROLES : "拥有"
    ROLES ||--o{ USER_ROLES : "被分配"
    ROLES ||--o{ ROLE_PERMISSIONS : "包含"
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : "被引用"

    USERS {
      bigint id PK "自增"
      varchar username UK "用户名，唯一索引"
      varchar email UK "邮箱，唯一索引"
      varchar hashed_password "bcrypt 哈希，不返回前端"
      boolean is_active "是否启用，默认 true"
      boolean is_superuser "是否超管，默认 false"
      datetime last_login "最后登录时间，可空"
      int token_version "V2新增：凭据版本，非空，默认 0"
      datetime created_at "创建时间"
      datetime updated_at "更新时间"
    }
    ROLES {
      bigint id PK
      varchar code UK "角色编码，创建后不可改"
      varchar name "角色名称"
      varchar description "描述，可空"
      datetime created_at
      datetime updated_at
    }
    PERMISSIONS {
      bigint id PK
      varchar code UK "权限编码，创建后不可改"
      varchar name "权限名称"
      varchar description "描述，可空"
      datetime created_at
      datetime updated_at
    }
    USER_ROLES {
      bigint user_id PK,FK "users.id ON DELETE CASCADE"
      bigint role_id PK,FK "roles.id ON DELETE CASCADE"
    }
    ROLE_PERMISSIONS {
      bigint role_id PK,FK "roles.id ON DELETE CASCADE"
      bigint permission_id PK,FK "permissions.id ON DELETE CASCADE"
    }
```

### 4.3 约束、索引与迁移要点

| 表/字段 | 约束/索引 | 说明 |
|---|---|---|
| `users.username` | UNIQUE + 索引 | 登录账号，唯一 |
| `users.email` | UNIQUE + 索引 | 邮箱唯一，`EmailStr` 校验 |
| `users.token_version` | Integer NOT NULL DEFAULT 0（V2 新增） | Alembic 迁移新增列；存量行默认 0；改密时在同一事务内 +1；JWT 载荷 `tv` 校验 |
| `users.is_superuser` / `is_active` | 默认值 false / true | 删除保护统计依赖这两列 |
| `user_roles` | 复合主键 `(user_id, role_id)` | 两外键 `ON DELETE CASCADE`，天然防重复 |
| `role_permissions` | 复合主键 `(role_id, permission_id)` | 两外键 `ON DELETE CASCADE` |
| 主键类型 | `BigInteger().with_variant(Integer, "sqlite")` | SQLite 自增兼容；MySQL 使用 BIGINT |

迁移与种子要求：

- 同一次 V2 Alembic 迁移中新增 `users.token_version` 列（可重复、存量数据安全，server_default 保证存量行回填为 0）并创建平台升级标记表 `system_meta`（详见 platform-plan 4.3/4.4）。
- 存量库升级保留全部用户（含 `zhangsan` 等）；`operator/123456` 演示账号由种子增量逻辑补充（若同名用户已存在则保留原账号，不重置密码）；`admin/123456` 保持不变。
- 不新增用户相关表。

---

## 5. 实施任务拆解

| 编号 | 任务 | 产出 | 依赖 |
|---|---|---|---|
| U-01 | Schema 扩展设计 | `/users/me` 响应模型（含 roles、permissions 字段与兼容说明）；`ChangePasswordRequest` 校验规则（6–32、新旧不同） | platform-plan P-04 |
| U-02 | 权限聚合服务设计 | 当前用户角色摘要、权限编码并集去重、超管返回 permissions 表全部权限编码（种子基线 44 项）的逻辑说明 | permission-plan, role-plan |
| U-03 | 改密接口设计 | `PUT /users/me/password` 校验顺序、错误码（旧密码 10003、参数错误 400）、更新哈希与 `token_version += 1`、事务与 token 失效协同 | auth-plan A-05 |
| U-04 | 删除保护设计 | 删除自己拦截、最后一个启用超管统计与并发原子性说明、可读错误提示 | platform-plan P-04 |
| U-05 | 路由权限接入清单 | `/users/search`、`/users`、`/users/{id}`、`/users/{id}/roles`、`POST /users`、`PUT /users/{id}/roles`、`DELETE /users/{id}` 逐一标注权限编码 | platform-plan P-03/P-05 |
| U-06 | 数据迁移与种子协同 | `token_version` 迁移清单；`operator` 账号与角色绑定升级清单（首次升级授予，不覆盖管理员调整） | platform-plan P-10/P-12 |
| U-07 | 用户管理页面原型修订 | `docs/ui/v9_system.html` 权限态与弹窗设计；确认仅 PC | 无 |
| U-08 | 修改密码原型设计 | `docs/ui/v12_profile_password.html` 静态原型（实现阶段交付） | frontend-shell-plan |
| U-09 | 用户管理前端权限接入清单 | 按钮-权限映射（create/assign/delete）、无权限隐藏、403 提示、角色弹窗交互 | frontend-shell-plan |
| U-10 | 用户模块测试方案 | AC-03/04/05/13 及专项用例（见第 6 章） | U-01~U-06 |
| U-11 | 分配角色弹窗权限组合 | 按 platform-plan 2.5：`user:assign` 建议配套 `role:list`；缺少时弹窗可读提示与测试用例 | U-09 |
| U-12 | 删除保护与错误码口径 | 参数校验错误统一 `code=400`；删除自己/最后一个启用超管可读业务错误提示与测试 | U-04 |

---

## 6. 测试与验收

| 验收编号 | 验证要点 |
|---|---|
| AC-03 | 登录后 `GET /users/me` 返回 `roles` 与 `permissions`；种子基线环境下 `admin` 返回全部 44 个权限编码且 `is_superuser=true`（若新增自定义权限，超管同步返回该自定义编码）；`operator` 返回 9 个只读权限编码；`permissions` 无重复 |
| AC-04 | `PUT /users/me/password`：原密码错误被拒绝（10003）；新密码少于 6 位、超过 32 位或与旧密码相同被拒绝；成功后新密码可登录、旧 token 立即失效（401）、旧密码不能登录 |
| AC-05 | `operator` 调用 `POST /users`、`DELETE /users/{id}`、`PUT /users/{id}/roles` 返回 403；调用 `GET /users` 等读接口正常 |
| AC-06 | `is_superuser=true` 用户即使角色无某权限编码仍可访问受保护接口 |
| AC-07 | 管理员调整某用户角色/角色权限后，该用户无需重新登录，下一次请求即按新权限判定 |
| AC-10 | 前端 `operator` 看不到用户管理新增/分配/删除按钮；缺少 `user:list` 看不到"用户管理"菜单，直接访问 `/system/users` 显示无权限页 |
| AC-13 | 删除内置 `admin` 角色被拒（见 role-plan）；删除当前登录用户自己被拒；删除最后一个 `is_superuser=true` 且启用中的用户被拒 |
| AC-14 | 一期用户 CRUD、角色分配、分页搜索回归通过 |

用户模块专项用例：

1. `/users/me`：普通用户无角色 → `roles=[]`、`permissions=[]`；多角色含重复权限 → 去重；超管 → permissions 表全部编码（种子基线恰为 44 项；新增自定义权限后超管返回数随之增加）。
2. 改密：边界长度 6 与 32 允许；5 与 33 拒绝；新旧相同拒绝；原密码为空/错误拒绝；同一秒内连续执行登录→改密→旧 token 请求 401→新密码登录成功并可用；旧密码登录 10003。
3. 删除保护：删除自己拒绝；仅剩一个启用超管时删除拒绝；存在另一个启用超管时允许删除其中一个；目标为禁用超管时的边界行为符合"最后一个启用中"口径。
4. 权限：匿名访问全部用户接口 401；`operator` 写接口 403；`admin` 全部成功。
5. 创建用户：重复用户名/邮箱、非法邮箱、缺失密码返回可读错误；密码不落明文、响应不含哈希。
6. 角色分配后权限实时生效（同一 token 下一次请求）。
7. 前端：`/system/users` 只读视角按钮隐藏、无权限页面、删除失败提示展示。
8. 前端权限组合：仅有 `user:assign` 无 `role:list` 时打开分配角色弹窗展示缺失权限提示（含 `role:list`），不白屏、不跳登录页。

---

## 7. 风险与注意事项

| 风险 | 缓解 |
|---|---|
| `/users/me` 新增字段影响一期前端类型 | 仅做向后兼容新增字段；前端类型同步更新（实现阶段） |
| 改密后旧 token 失效 | 采用 `token_version` 凭据版本机制（与时间无关）；测试覆盖同秒连续场景 |
| 仅有 `user:assign` 无 `role:list` 打不开分配弹窗 | 按 platform-plan 2.5 配套授予建议 + 前端可读降级提示 + 测试用例 |
| 删除最后一个超管并发竞争 | 事务内校验 + 原子删除；必要时行锁（MySQL）或串行事务（SQLite） |
| 泄漏密码哈希 | `UserRead` 不包含 `hashed_password`；仅内部 ORM 使用 |
| 漏加权限依赖导致越权 | 按权限矩阵逐接口标注；自动化路由矩阵测试兜底 |
| 新增密码字段迁移失败 | `bootstrap_db.py` 已有失败备份重建分支；迁移需可重复且先在存量库验证 |

---

## 8. 交付物清单

- 本次交付为计划文档，不包含实现代码或原型 HTML 文件
- 本文档：`docs/design/plans/user-plan.md`
- 关联文档：`auth-plan.md`、`role-plan.md`、`permission-plan.md`、`frontend-shell-plan.md`、`platform-plan.md`
- 实现阶段（非本次）：用户 Schema/Service/Repository/API 改造、迁移脚本、用户管理页面与修改密码原型/页面、用户模块自动化测试
