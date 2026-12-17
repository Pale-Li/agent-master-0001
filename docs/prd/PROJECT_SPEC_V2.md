# 辰光Agent平台 — 产品需求文档 V2（PROJECT_SPEC_V2）

| 项 | 内容 |
|---|---|
| 文档版本 | V2.0 |
| 文档状态 | 评审通过（生效） |
| 编写日期 | 2026-12-17 |
| 前序文档 | `docs/PROJECT_SPEC.md`（一期，V1） |
| 适用仓库 | chenguang-agent-platform（`src/` 后端 FastAPI，`app/` 前端 React） |
| 本期主题 | RBAC 模块补强（认证 + 功能权限授权）；智能助手（三期预留） |

> 本文档是平台 V2 的完整需求入口：整合一期已验收的基线能力与二期新增需求。
> 经评审通过后，本文档取代 `docs/PROJECT_SPEC.md` 作为后续开发与验收的依据；历史变更记录仍可回查旧文档。

---

## 1. 背景与目标

### 1.1 背景

一期已完成并通过测试的能力：

- 后端：用户、角色、权限、认证、验证码模块；Agent、供应商、模型、Prompt、知识库、工具等业务模块（FastAPI + SQLAlchemy 异步 + SQLite/MySQL + Redis/fakeredis）。
- 前端：登录页、路由守卫（`AuthGuard`）、API 客户端（自动注入 token）、各业务模块页面与系统管理（用户/角色/权限）页面。
- 数据模型：`users ──M:N──> roles ──M:N──> permissions` 已建表。

一期留下的缺口（本期要解决）：

1. **认证不完整**：JWT 密钥硬编码在 `src/utils/jwt_utils.py`；有效期固定 30 分钟不可配置；登录日志/标准输出会打印明文 token；没有修改密码功能；`GET /users/me` 不返回角色与权限，前端无法做权限控制。
2. **授权完全缺失**：除了 `GET /users/me` 与一个知识库上传接口外，所有业务接口都未校验登录；没有任何接口校验权限编码；`is_superuser` 字段只是存着没被使用。现状等同于"登录后人人全权限"。
3. **权限编码过粗**：种子数据只有 12 个权限，业务模块使用 `agent:*`、`model:*` 这类通配编码，无法区分只读与可写操作。
4. **前后端错误处理约定不一致**：后端业务异常以 HTTP 200 + `code` 字段返回，而前端 `apiClient` 仅在 HTTP 状态码为 401 时跳转登录，业务 `code=401` 不会触发跳转。

### 1.2 本期目标

| 编号 | 目标 |
|---|---|
| G1 | 认证补强：在沿用现有"验证码 + 用户名密码 + JWT"登录流程的前提下，补齐配置化密钥/有效期、修改密码、当前用户权限信息、日志脱敏。 |
| G2 | 授权落地：建立"用户 → 角色 → 权限编码"的功能权限校验，覆盖所有模块接口，未授权访问一律拒绝。 |
| G3 | 前端权限感知：登录后获取权限编码集合，按权限控制菜单、路由与操作按钮的可见性。 |
| G4 | 为三期"智能助手"预留文档占位，本期不实现。 |

### 1.3 成功标准

- 匿名访问受保护接口返回未登录错误；已登录但无权限返回无权限错误；有权限正常访问。
- 后端每个接口都有明确的访问分类（公开 / 登录即可 / 权限编码），权限矩阵与实现一致并有自动化测试保障。
- 前端菜单与操作按钮随角色权限变化；直接输入无权限地址被拦截。
- 一期已验收功能零回退。

---

## 2. 范围

### 2.1 本期范围（In Scope）

1. RBAC 认证补强：配置化 JWT、`/users/me` 返回角色与权限、修改密码、401 处理、日志脱敏。
2. RBAC 授权：细粒度权限编码体系、全模块接口权限校验、默认角色权限、RBAC 自身管理保护、统一 401/403 响应。
3. 前端权限控制：权限上下文、菜单/路由/按钮级权限、无权访问页面、403 提示。
4. 种子数据与升级脚本：V2 权限清单与默认角色权限的初始化/幂等升级。
5. 智能助手：仅在文档中预留章节（三期实现）。

### 2.2 非目标（Out of Scope）

- 数据权限 / 行级权限（如"只能看自己创建的数据"）。
- 单点登录、第三方登录（OAuth/微信等）、多因素认证。
- 刷新令牌（refresh token）、服务端登出黑名单、强制下线、在线会话管理。
- 用户资料的编辑接口（修改邮箱、启用/禁用用户界面等）——不在本期新增。
- 对话日志、数据统计、API 密钥、审计日志、告警规则、系统配置等**尚无后端模块**的页面的权限接入（本期仅要求登录）。
- 前端 Mock 模式（`VITE_USE_MOCK=true`）下的权限控制；V2 前端权限控制只针对真实后端模式（`VITE_USE_MOCK=false`）实现与验收，Mock 模式保持现状。
- 智能助手的功能、接口、页面与数据模型定义。

### 2.3 反目标（出现即视为失败）

- 存在未声明权限、任意登录用户即可调用的业务接口（"漏网接口"）。
- 权限校验只在前端做、后端不校验（可被直接调用接口绕过）。
- 为了加权限而改变一期已验收接口的路径、请求结构或响应外层格式，导致已有功能失败。
- 密钥、明文 token、密码出现在源码或日志中。

---

## 3. 角色、术语与默认角色权限

### 3.1 术语

| 术语 | 说明 |
|---|---|
| 认证（Authentication） | 确认用户身份的过程，即登录：验证码 → 用户名/密码 → 签发 JWT。 |
| 授权（Authorization） | 判断已登录用户是否有权对某资源执行某操作。 |
| 权限编码 | 形如 `资源:操作` 的字符串（如 `agent:create`），是授权判定的最小单位。 |
| 功能权限 | 只控制"能不能调用某接口 / 看到某菜单按钮"，不区分数据归属。本期只做功能权限。 |
| 公开接口 | 允许匿名访问，无需携带 token。 |
| 登录即可接口 | 必须携带有效 token，但不要求任何权限编码（如查看/修改自己的信息）。 |
| 特判放行 | `is_superuser = true` 的用户跳过权限编码校验，可访问所有受保护接口。 |
| 默认拒绝 | 接口必须在权限矩阵中被显式归类；未归类视为缺陷，不得默认放行。 |

### 3.2 默认角色

| 角色 code | 名称 | 默认权限 | 约束 |
|---|---|---|---|
| `admin` | 管理员 | 全部 44 个权限编码（见 4.2.4） | 内置角色，不可删除、`code` 不可修改 |
| `operator` | 运营人员 | 9 个只读权限：`user:list`、`role:list`、`permission:list`、`provider:list`、`model:list`、`prompt:list`、`knowledge:list`、`tool:list`、`agent:list` | 可编辑权限分配 |
| 自定义角色 | 由管理员创建 | 创建时无权限，由管理员分配 | 可增删改、可分配权限 |

> 演示账号 `admin / 123456` 保持 `is_superuser = true` 且绑定 `admin` 角色；种子数据另提供非超管演示账号 `operator / 123456`（绑定 `operator` 角色），用于验收与测试。

---

## 4. 功能需求

### 4.1 FR-A 认证（认证补强）

#### FR-A1 登录（沿用一期实现）

- 接口：`POST /api/v1/auth/login`，请求体 `{username, password, captcha_key, captcha_code}`，响应 `{access_token, token_type: "bearer"}`。
- 流程保持不变：验证码校验（Redis，5 分钟过期）→ 用户存在 → `is_active` → bcrypt 校验密码 → 更新 `last_login` → 签发 JWT（HS256，载荷含 `sub`(用户 ID 字符串)、`username`、`email`、`exp`、`iat`）。
- 既有错误码保持不变（验证码相关错误、`10002` 用户不存在、`10003` 密码错误、`10004` 用户已禁用）。
- **要求**：登录日志、调试输出中不得出现明文 token、密码（见 FR-A6）。

#### FR-A2 认证凭据配置化

- JWT 密钥、算法、有效期必须从配置（`src/core/config.py` + `.env` / `.env.example`）读取，源码中不得出现密钥字面量。
- 建议配置项：`JWT_SECRET_KEY`、`JWT_ALGORITHM`（默认 `HS256`）、`JWT_EXPIRE_MINUTES`（默认 `30`）。
- 默认值仅允许用于本地开发；当 `APP_ENV` 为生产环境且 `JWT_SECRET_KEY` 仍为默认值或为空时，应用启动必须失败并给出明确提示。
- `.env.example` 提供占位值；`.env` 同步更新（不提交真实生产密钥）。

#### FR-A3 当前用户信息与权限集合

- 接口：`GET /api/v1/users/me`，**登录即可**（无需权限编码）。
- 响应 `data` 包含：`id`、`username`、`email`、`is_active`、`is_superuser`、`roles`（`[{id, code, name}]`，不含权限明细）、`permissions`（该用户通过所有角色获得的**去重权限编码数组**，如 `["user:list", "agent:list"]`）。
- `is_superuser = true` 时 `permissions` 返回权限表中的全部权限编码；前端判断"是否拥有某权限"的口径为：`is_superuser || permissions.includes(code)`。
- 该接口新增字段属于向后兼容扩展，原有字段保持不变。

#### FR-A4 修改密码

- 接口：`PUT /api/v1/users/me/password`，**登录即可**（只能修改当前登录用户自己的密码）。
- 请求体：`{old_password, new_password}`。
- 校验规则：
  1. 旧密码必须正确，否则返回业务错误（沿用密码错误码 `10003`，提示"原密码错误"或等价语义）。
  2. 新密码长度 6–32 位；新密码不得与旧密码相同；否则返回参数类业务错误并给出可读提示。
- 成功行为：更新密码哈希；**该用户此前签发的所有 token 立即失效**（再次使用返回未登录 `code=401`）；返回成功响应。
- 前端需在"个人中心/个人设置"提供修改密码入口；修改成功后清除本地 token 并跳转登录页。

#### FR-A5 登录态校验与失效处理

- `get_current_user` 校验项：token 存在且可解码、未过期、`sub` 对应用户存在且 `is_active = true`、token 签发时间不早于该用户最近一次修改密码的时间（支撑 FR-A4）。
- 任何一项失败统一返回业务错误 `code = 401`（HTTP 状态码与响应外层格式沿用现有约定，见 4.2.6），前端收到 `code = 401` 时：清除本地 token → 跳转 `/login`。
- 退出登录保持现状：前端清除本地 token（不提供、不要求服务端登出接口）。

#### FR-A6 公开接口与日志安全

- 匿名可访问的接口**仅限**：`GET /health`、`GET /api/v1/captcha`、`POST /api/v1/captcha`、`POST /api/v1/auth/login`；非生产环境额外允许 `/docs`、`/redoc`、`/openapi.json`。
- 后端日志/标准输出中不得打印明文 token、密码；验证码明文日志应移除或仅限调试开关。现有 `print` 调试输出应清理。

---

### 4.2 FR-B 授权（功能权限）

#### FR-B1 权限编码规范

- 格式：`资源:操作`，资源为模块名小写单数；操作使用下列统一动词：

| 操作 | 含义 |
|---|---|
| `list` | 列表、搜索、详情、版本列表等查看类操作 |
| `create` | 新增 |
| `update` | 编辑、配置变更、启用/禁用等修改类操作 |
| `delete` | 删除（含删除知识库/文档/分段等子资源） |
| `assign` | 分配关系：给用户分配角色（`user:assign`）、给角色分配权限（`role:assign`） |
| `publish` | 发布与回滚（Agent / Prompt） |
| `operate` | 运行态操作：启动 / 停止 Agent |
| `upload` | 上传文档、重试文档处理（知识库） |
| `test` | 连接测试 / 工具测试 / 检索测试 |

- 编码全局唯一、创建后不可修改（沿用一期规则）。
- **不做通配符匹配**：除 `is_superuser` 特判外，权限校验按完整编码精确匹配；一期遗留的通配编码（`agent:*`、`model:*`、`prompt:*`、`knowledge:*`、`tool:*`）在 V2 中废弃并按 5.2 升级清理。权限管理页可按编码前缀（冒号前）展示模块分类（前端已有此呈现方式）。

#### FR-B2 授权判定规则

每次受保护请求按以下顺序判定：

1. 未登录 / token 无效 / 用户被禁用 / 改密后旧 token → `code = 401`。
2. `is_superuser = true` → 放行。
3. 取用户所有角色的权限编码**并集**，包含该接口声明的权限编码 → 放行。
4. 否则 → `code = 403`，`message = "无操作权限"`（提示可细化为"无操作权限：`<权限编码>`"，但不得泄露内部实现细节）。

- **实时生效**：角色权限调整、用户角色调整后无需重新登录，下一次请求即按最新权限判定（沿用每次请求从数据库加载用户及角色权限的方式）。
- **实现方案（已对齐）**：显式依赖注入。仿照 `get_current_user`，提供 `require_permission("<权限编码>")` 依赖，在每个路由声明中显式引用；接口未声明且不属于"公开/登录即可"分类的，视为缺陷。

#### FR-B3 接口权限矩阵

下表覆盖后端全部现有接口。除 `/health` 外，路径均省略公共前缀 `/api/v1`。"登录即可"表示只需有效登录态；"公开"表示匿名可访问。

**认证 / 验证码 / 用户（`/auth`、`/captcha`、`/users`）**

| 方法 | 路径 | 访问要求 |
|---|---|---|
| POST | `/auth/login` | 公开 |
| GET | `/captcha` | 公开 |
| POST | `/captcha` | 公开 |
| GET | `/users/me` | 登录即可 |
| PUT | `/users/me/password`（本期新增） | 登录即可 |
| GET | `/users/search` | `user:list` |
| GET | `/users` | `user:list` |
| GET | `/users/{user_id}` | `user:list` |
| GET | `/users/{user_id}/roles` | `user:list` |
| POST | `/users` | `user:create` |
| PUT | `/users/{user_id}/roles` | `user:assign` |
| DELETE | `/users/{user_id}` | `user:delete` |

**角色（`/roles`）**

| 方法 | 路径 | 访问要求 |
|---|---|---|
| GET | `/roles/search` | `role:list` |
| GET | `/roles/` | `role:list` |
| GET | `/roles/{role_id}` | `role:list` |
| POST | `/roles` | `role:create` |
| PUT | `/roles/{role_id}` | `role:update` |
| DELETE | `/roles/{role_id}` | `role:delete` |
| PUT | `/roles/{role_id}/permissions` | `role:assign` |

**权限（`/permissions`）**

| 方法 | 路径 | 访问要求 |
|---|---|---|
| GET | `/permissions/` | `permission:list` |
| GET | `/permissions/search` | `permission:list` |
| GET | `/permissions/{permission_id}` | `permission:list` |
| POST | `/permissions` | `permission:create` |
| PUT | `/permissions/{permission_id}` | `permission:update` |
| DELETE | `/permissions/{permission_id}` | `permission:delete` |

**模型供应商（`/providers`）**

| 方法 | 路径 | 访问要求 |
|---|---|---|
| GET | `/providers` | `provider:list` |
| GET | `/providers/{provider_id}` | `provider:list` |
| POST | `/providers` | `provider:create` |
| PUT | `/providers/{provider_id}` | `provider:update` |
| DELETE | `/providers/{provider_id}` | `provider:delete` |
| POST | `/providers/{provider_id}/test` | `provider:test` |

**模型（`/models`）**

| 方法 | 路径 | 访问要求 |
|---|---|---|
| GET | `/models` | `model:list` |
| GET | `/models/{model_id}` | `model:list` |
| POST | `/models` | `model:create` |
| PUT | `/models/{model_id}` | `model:update` |
| DELETE | `/models/{model_id}` | `model:delete` |

**Prompt（`/prompts`）**

| 方法 | 路径 | 访问要求 |
|---|---|---|
| GET | `/prompts` | `prompt:list` |
| GET | `/prompts/{prompt_id}` | `prompt:list` |
| GET | `/prompts/{prompt_id}/versions` | `prompt:list` |
| POST | `/prompts` | `prompt:create` |
| PUT | `/prompts/{prompt_id}` | `prompt:update` |
| DELETE | `/prompts/{prompt_id}` | `prompt:delete` |
| POST | `/prompts/{prompt_id}/publish` | `prompt:publish` |
| POST | `/prompts/{prompt_id}/rollback` | `prompt:publish` |

**知识库（`/knowledge-bases`）**

| 方法 | 路径 | 访问要求 |
|---|---|---|
| GET | `/knowledge-bases` | `knowledge:list` |
| GET | `/knowledge-bases/{kb_id}` | `knowledge:list` |
| GET | `/knowledge-bases/{kb_id}/documents` | `knowledge:list` |
| GET | `/knowledge-bases/{kb_id}/documents/{doc_id}/segments` | `knowledge:list` |
| GET | `/knowledge-bases/{kb_id}/segments` | `knowledge:list` |
| POST | `/knowledge-bases` | `knowledge:create` |
| PUT | `/knowledge-bases/{kb_id}` | `knowledge:update` |
| PUT | `/knowledge-bases/{kb_id}/config` | `knowledge:update` |
| PUT | `/knowledge-bases/{kb_id}/segments/{seg_id}` | `knowledge:update` |
| DELETE | `/knowledge-bases/{kb_id}` | `knowledge:delete` |
| DELETE | `/knowledge-bases/{kb_id}/documents/{doc_id}` | `knowledge:delete` |
| DELETE | `/knowledge-bases/{kb_id}/segments/{seg_id}` | `knowledge:delete` |
| POST | `/knowledge-bases/{kb_id}/documents` | `knowledge:upload` |
| POST | `/knowledge-bases/{kb_id}/documents/{doc_id}/retry` | `knowledge:upload` |
| POST | `/knowledge-bases/{kb_id}/retrieval-test` | `knowledge:test` |

**工具（`/tools`）**

| 方法 | 路径 | 访问要求 |
|---|---|---|
| GET | `/tools` | `tool:list` |
| GET | `/tools/{tool_id}` | `tool:list` |
| POST | `/tools` | `tool:create` |
| PUT | `/tools/{tool_id}` | `tool:update` |
| POST | `/tools/{tool_id}/enable` | `tool:update` |
| POST | `/tools/{tool_id}/disable` | `tool:update` |
| DELETE | `/tools/{tool_id}` | `tool:delete` |
| POST | `/tools/{tool_id}/test` | `tool:test` |

**Agent（`/agents`）**

| 方法 | 路径 | 访问要求 |
|---|---|---|
| GET | `/agents` | `agent:list` |
| GET | `/agents/{agent_id}` | `agent:list` |
| GET | `/agents/{agent_id}/versions` | `agent:list` |
| POST | `/agents` | `agent:create` |
| PUT | `/agents/{agent_id}` | `agent:update` |
| DELETE | `/agents/{agent_id}` | `agent:delete` |
| POST | `/agents/{agent_id}/publish` | `agent:publish` |
| POST | `/agents/{agent_id}/rollback` | `agent:publish` |
| POST | `/agents/{agent_id}/start` | `agent:operate` |
| POST | `/agents/{agent_id}/stop` | `agent:operate` |

**其他**

| 方法 | 路径 | 访问要求 |
|---|---|---|
| GET | `/health` | 公开 |

> 说明：`GET/POST /captcha` 为登录前置流程，必须公开。知识库文档上传接口一期已带 `get_current_user`，V2 改为 `knowledge:upload` 权限校验，行为向后兼容（有权限的用户不受影响）。

#### FR-B4 权限清单（共 44 项）

| 模块 | 权限编码 | 名称 |
|---|---|---|
| 用户 | `user:list` | 查看用户 |
| 用户 | `user:create` | 创建用户 |
| 用户 | `user:assign` | 分配用户角色 |
| 用户 | `user:delete` | 删除用户 |
| 角色 | `role:list` | 查看角色 |
| 角色 | `role:create` | 创建角色 |
| 角色 | `role:update` | 修改角色 |
| 角色 | `role:delete` | 删除角色 |
| 角色 | `role:assign` | 分配角色权限 |
| 权限 | `permission:list` | 查看权限 |
| 权限 | `permission:create` | 创建权限 |
| 权限 | `permission:update` | 修改权限 |
| 权限 | `permission:delete` | 删除权限 |
| 供应商 | `provider:list` | 查看供应商 |
| 供应商 | `provider:create` | 创建供应商 |
| 供应商 | `provider:update` | 修改供应商 |
| 供应商 | `provider:delete` | 删除供应商 |
| 供应商 | `provider:test` | 测试供应商连接 |
| 模型 | `model:list` | 查看模型 |
| 模型 | `model:create` | 添加模型 |
| 模型 | `model:update` | 修改模型 |
| 模型 | `model:delete` | 删除模型 |
| Prompt | `prompt:list` | 查看 Prompt |
| Prompt | `prompt:create` | 创建 Prompt |
| Prompt | `prompt:update` | 修改 Prompt |
| Prompt | `prompt:delete` | 删除 Prompt |
| Prompt | `prompt:publish` | 发布/回滚 Prompt 版本 |
| 知识库 | `knowledge:list` | 查看知识库/文档/分段 |
| 知识库 | `knowledge:create` | 创建知识库 |
| 知识库 | `knowledge:update` | 修改知识库/配置/分段 |
| 知识库 | `knowledge:delete` | 删除知识库/文档/分段 |
| 知识库 | `knowledge:upload` | 上传文档/重试处理 |
| 知识库 | `knowledge:test` | 检索测试 |
| 工具 | `tool:list` | 查看工具 |
| 工具 | `tool:create` | 注册工具 |
| 工具 | `tool:update` | 修改/启用/禁用工具 |
| 工具 | `tool:delete` | 删除工具 |
| 工具 | `tool:test` | 测试工具 |
| Agent | `agent:list` | 查看 Agent |
| Agent | `agent:create` | 创建 Agent |
| Agent | `agent:update` | 修改 Agent |
| Agent | `agent:delete` | 删除 Agent |
| Agent | `agent:publish` | 发布/回滚 Agent 版本 |
| Agent | `agent:operate` | 启动/停止 Agent |

#### FR-B5 RBAC 自身管理保护

- 内置 `admin` 角色：禁止删除（返回业务错误）；禁止修改 `code`（沿用"角色 code 不可改"约束，更新接口只允许改 name/description）。
- 删除用户时：不能删除当前登录用户本人；不能删除"最后一个 `is_superuser = true` 且 `is_active = true` 的用户"。违反时返回可读的业务错误。
- 权限编码创建后不可修改（沿用一期）；被角色引用中的权限删除时，关联自动解除（数据库外键级联，沿用一期）。
- 角色/用户被删除后，其关联关系自动解除（沿用一期级联）。

#### FR-B6 统一错误响应约定

- 保持一期外层格式与 HTTP 200 业务异常约定：`{"code": <业务码>, "message": <提示>, "data": null}`。
- 未登录/登录失效：`code = 401`；无权限：`code = 403`。
- **前端必须按业务 `code` 处理**：
  - `code = 401`：清除本地 token 并跳转 `/login`（同时保留对 HTTP 401 的处理）。
  - `code = 403`：提示 `message`（如 toast/顶部提示），**不**清除 token、**不**跳转登录页。
- 现有 `BizException` 返回 HTTP 200，本期不改为 HTTP 401/403，以保持与一期前端及既有接口约定兼容。

---

### 4.3 FR-C 前端权限控制

#### FR-C1 权限上下文

- 登录成功后以及受保护页面首次加载/刷新时，调用 `GET /users/me` 获取当前用户信息与权限编码集合，存入全局权限上下文（Context + Hook），供菜单、路由、按钮读取；同时保留用户信息展示（侧边栏头像/用户名等）。
- 提供统一判断函数 `hasPermission(code)`：`is_superuser || permissions.includes(code)`。
- 权限数据获取失败或返回 `code = 401` 时按 FR-A5 处理（跳登录页）；加载中显示占位，不得先渲染无权限菜单再闪烁切换（首屏等待权限加载完成）。
- 角色或权限被管理员调整后，用户刷新页面或重新登录后生效（后端无需重新登录即生效；前端以下一次拉取 `/users/me` 为准）。

#### FR-C2 菜单可见性

菜单项与权限编码映射如下；**无对应权限时隐藏该菜单项**。

| 菜单 | 路径 | 所需权限 |
|---|---|---|
| Agent管理 | `/agents` | `agent:list` |
| 模型管理（含"供应商管理"子页） | `/models` | 菜单显示条件：拥有 `model:list` 或 `provider:list`；`/models` 页面需 `model:list`，`/models/providers` 页面需 `provider:list` |
| Prompt管理 | `/prompts` | `prompt:list` |
| 知识库 | `/knowledge` | `knowledge:list` |
| 工具管理 | `/tools` | `tool:list` |
| 用户管理 | `/system/users` | `user:list` |
| 角色管理 | `/system/roles` | `role:list` |
| 权限管理 | `/system/permissions` | `permission:list` |
| 工作台、个人中心、个人设置 | `/`、`/profile`、`/settings` | 登录即可（始终显示） |
| 对话日志、数据统计、API密钥、审计日志、告警规则、系统配置 | 对应路径 | 登录即可（本期不控权限，见 2.2） |

> "系统管理"分组因包含本期不控权限的菜单项（API密钥、审计日志、告警规则、系统配置，登录即可访问），对已登录用户始终显示；其中用户管理、角色管理、权限管理 3 项按上表权限隐藏。

#### FR-C3 路由守卫

- 未登录访问任何受保护路由 → 跳转 `/login`（沿用 `AuthGuard`）。
- 已登录但缺少该页面所需权限（含直接输入 URL）→ 停留在应用布局内，显示"无权限访问"提示页（说明缺少的权限，提供"返回工作台"按钮），不跳转登录页。
- 各路由所需权限如下（未列出的公开页：`/login` 无需登录；无权限要求的路由仅需登录）：

| 路由 | 所需权限 |
|---|---|
| `/`、`/profile`、`/settings` | 登录即可 |
| `/agents`、`/agents/:id`、`/agents/:id/versions`、`/agents/:id/monitor`、`/agents/:id/test` | `agent:list` |
| `/agents/create` | `agent:create` |
| `/agents/:id/edit` | `agent:update` |
| `/models`、`/models/:id/test` | `model:list` |
| `/models/providers` | `provider:list` |
| `/models/create` | `model:create` |
| `/models/:id/edit` | `model:update` |
| `/prompts`、`/prompts/:id/versions` | `prompt:list` |
| `/prompts/create` | `prompt:create` |
| `/prompts/:id/edit` | `prompt:update` |
| `/knowledge`、`/knowledge/:id`、`/knowledge/:id/documents`、`/knowledge/:id/segments` | `knowledge:list` |
| `/knowledge/create` | `knowledge:create` |
| `/knowledge/:id/test` | `knowledge:test` |
| `/tools`、`/tools/:id` | `tool:list` |
| `/tools/create` | `tool:create` |
| `/system/users` | `user:list` |
| `/system/roles` | `role:list` |
| `/system/permissions` | `permission:list` |
| 对话日志、数据统计、API密钥、审计日志、告警规则、系统配置、工作台等其余路由 | 登录即可（本期不控权限） |

#### FR-C4 操作按钮与交互

- 页面上的写操作入口按对应接口的权限编码控制：**无权限时不显示**（如"新建/编辑/删除/分配角色/分配权限/发布/回滚/启动/停止/测试连接/测试工具/上传文档/重试/编辑分段/检索测试"等）。按钮与权限编码的对应关系与 4.2.3 接口权限矩阵一致。
- 后端返回 `code = 403` 时（例如权限刚被收回），页面给出明确错误提示，不登出、不白屏。
- 登录页、验证码加载流程保持不变；`apiClient` 增加对业务 `code = 401 / 403` 的统一分支处理。

---

### 4.4 FR-D 智能助手（三期预留，本期不实现）

- 定位：平台三期规划的新增模块"智能助手"。
- 本期（V2）只做文档占位并预留模块接入位置，**不定义**其功能、交互、接口、数据模型和权限编码，**不纳入** V2 的开发与验收范围。
- 三期启动时，需求将单独对齐并在本文档基础上增补：模块功能需求、权限编码（应遵循 FR-B1 的 `资源:操作` 规范）、前端菜单/页面与权限接入。

---

## 5. 数据与初始化要求

### 5.1 数据模型

- 沿用现有表：`users`、`roles`、`permissions`、`user_roles`、`role_permissions`，关系为 `User M:N Role M:N Permission`。
- 为满足 FR-A4（修改密码后旧 token 失效），可在 `users` 表增加"最近改密时间/凭据版本"类字段或采用等价机制，具体字段名由实现者决定；须保证迁移可重复、对已有数据安全。
- 若新增字段，同步更新 Alembic 迁移、ORM 模型及 `alembic/env.py` 导入（沿用一期流程）。

### 5.2 种子数据与存量库升级

- 更新 `init_data.py`（及引导脚本）中的权限定义与角色权限分配为 4.2.4 / 3.2 的 V2 清单。
- 清理一期遗留的**内置**废弃权限编码（仅此 6 项）：`user:update`、`agent:*`、`model:*`、`prompt:*`、`knowledge:*`、`tool:*`，并解除其角色关联。通过权限管理页创建、不在 4.2.4 清单内的**自定义权限不得删除**。
- 种子数据新增一个非超管演示账号：`operator / 123456`（绑定 `operator` 角色），用于验收与测试；`admin / 123456` 保持不变。
- 升级交付方式：升级逻辑必须是项目现有引导流程的一部分并在存量库上自动生效（可更新 `init_data.py` 的幂等种子逻辑并由 `bootstrap_db.py` / `start.bat` 触发，或采用等效的数据迁移方式，由实现者决定），不得要求用户手工清库重建。注意现状 `init_data.py` 在 `users` 表非空时会直接跳过，必须改造为可增量升级。
- 升级行为要求：
  1. 幂等：可重复执行不产生重复数据、不报错。
  2. 保留已有用户（含存量库中已有的 `zhangsan` 等用户）与全部业务数据，不得清空数据库。
  3. `admin` 角色升级后拥有全部 44 项权限；`operator` 角色升级后拥有 3.2 所列 9 项只读权限。
  4. 对升级前已存在的自定义角色：保留原有角色记录及其仍有效的权限；其引用的已废弃通配/旧内置编码被清除后不再生效，需管理员按新清单重新分配（文档/升级提示中说明）。
- 验收环境（`chenguang.db`）升级后，`admin` 可直接登录并访问所有功能；`operator` 登录后仅见只读能力（菜单可见、写操作入口隐藏、直接调写接口返回 403）。

---

## 6. 非功能需求

| 类别 | 要求 |
|---|---|
| 安全 | 密码保持 bcrypt 哈希存储；密钥配置化且生产环境禁用默认密钥；日志/控制台不输出明文 token、密码；后端强制执行授权，不依赖前端隐藏；无权访问与未登录的错误区分明确。 |
| 兼容性 | 一期已验收接口的路径、请求结构、响应外层结构 `{code, message, data}` 保持不变；新增仅为向后兼容的字段扩展与新接口 `PUT /users/me/password`。 |
| 性能 | 沿用现有"每次请求加载用户及角色权限"的查询方式，不引入额外的多次往返查询；权限校验不得造成明显可感知的接口变慢。 |
| 可维护性 | 权限编码集中定义（如常量/枚举或独立模块），接口权限声明与权限清单保持单一事实来源，避免散落魔法字符串。 |
| 可测试性 | 提供路由权限矩阵自动化测试（见 AC-08）与认证/授权接口测试。 |
| 可用性 | 前端无权限时界面不出现死链或可点击却报错的入口；无权限提示清晰。 |

---

## 7. 验收标准

> 以下每条均为可执行的验收条件（Given / When / Then 语义）。

| 编号 | 验收条件 |
|---|---|
| AC-01 | 匿名请求 `GET /health`、`GET /captcha`、`POST /captcha`、`POST /auth/login` 正常；匿名请求任意其他接口返回业务 `code = 401`。 |
| AC-02 | 登录流程与一期一致：验证码错误/过期、用户不存在（10002）、密码错误（10003）、账号禁用（10004）均按原错误码返回；正确凭据返回 `access_token`。 |
| AC-03 | 登录后调用 `GET /users/me` 返回 `roles` 与 `permissions`；`admin` 返回全部 44 个权限编码且 `is_superuser = true`；`operator` 返回 9 个只读权限编码；`permissions` 无重复。 |
| AC-04 | `PUT /users/me/password`：原密码错误被拒绝；新密码少于 6 位或与旧密码相同被拒绝；成功后可用新密码登录，且旧 token 立即失效（返回 `code = 401`）、旧密码不能再登录。 |
| AC-05 | 以 `operator` 身份调用任一写接口（如 `POST /users`、`DELETE /roles/{id}`、`POST /agents`）返回 `code = 403`；调用读接口（如 `GET /agents`）正常返回数据。 |
| AC-06 | `is_superuser = true` 的用户即使没有某权限编码（或权限编码从角色中被移除），仍可访问受保护接口。 |
| AC-07 | 管理员调整某用户的角色/角色权限后，该用户无需重新登录，下一次请求即按新权限判定。 |
| AC-08 | 自动化测试遍历应用全部业务路由（排除 FastAPI 内置文档路由）：每个接口都被明确归类为"公开 / 登录即可 / 权限编码"之一，且与 4.2.3 权限矩阵一致；不存在未归类的接口，也不存在声明了权限矩阵中不存在的权限编码。 |
| AC-09 | 种子/升级数据符合规范：种子定义的权限恰为 4.2.4 的 44 项且不含通配编码；升级仅清理 6 项废弃内置编码、不删除用户自定义权限；`admin` 拥有全部 44 项、`operator` 拥有 9 项只读；存在可登录的非超管演示账号 `operator / 123456`；重复执行升级脚本结果不变。 |
| AC-10 | 前端：`operator` 登录后可见各模块菜单与系统管理只读菜单，但看不到新建/编辑/删除/分配/发布/启动/测试等操作入口；缺少 `user:list` 的用户看不到"用户管理"菜单；直接访问 `/system/users` 显示无权限提示页。 |
| AC-11 | 前端：token 过期/失效收到业务 `code = 401` 后清除 token 并跳转 `/login`；收到业务 `code = 403` 时仅提示错误，不跳转登录页。 |
| AC-12 | 源码中无 JWT 密钥字面量；配置 `JWT_SECRET_KEY` 与 `JWT_EXPIRE_MINUTES` 生效（修改有效期签发后可验证）；生产环境使用默认密钥时应用拒绝启动；运行日志中不出现明文 token 与密码。 |
| AC-13 | 删除内置 `admin` 角色被拒绝；删除当前登录用户自己被拒绝；删除最后一个 `is_superuser = true` 且启用中的用户被拒绝。 |
| AC-14 | 一期已验收功能回归通过：后端 `pytest` 通过，前端 `npm run build` 通过，主要页面功能（登录、用户/角色/权限管理、Agent/模型/Prompt/知识库/工具列表与增删改）行为不回退。 |
| AC-15 | `PROJECT_SPEC_V2.md` 包含智能助手占位章节，且智能助手不在本期验收范围内。 |

---

## 8. 已对齐的决策记录

| 编号 | 决策点 | 结论 | 原因 |
|---|---|---|---|
| D1 | 一期 RBAC 实现的定位 | 作为二期底座沿用并补强，不推倒重来 | 登录、用户/角色/权限表与 CRUD 已验收，避免重复建设 |
| D2 | 授权粒度 | 仅功能权限（接口级 + 菜单/按钮级），不做数据权限 | 与现有表结构匹配，范围可控 |
| D3 | 授权覆盖范围 | 除公开/登录即可接口外，全模块接口均校验；RBAC 自身管理接口同样纳入 | 防止普通用户越权提权，形成统一底座 |
| D4 | 认证补强范围 | 沿用现有登录流程，只补缺口：配置化密钥/有效期、修改密码、`/users/me` 返回权限、401 处理、日志脱敏；不做刷新令牌/服务端登出黑名单 | 聚焦授权，改动面小 |
| D5 | 权限编码粒度 | 细化到 `资源:操作`（44 项），废弃通配编码 | 能区分只读与可写，满足精细授权 |
| D6 | 后端校验实现 | 显式依赖注入 `require_permission(code)`（方案一） | 贴合 FastAPI/一期 `Depends` 风格，接口声明自解释，便于测试 |
| D7 | 错误响应约定 | 保持 HTTP 200 + 业务 `code`（401/403），由前端按 `code` 分流处理 | 兼容一期外层响应格式与前端约定 |
| D8 | 智能助手 | 仅文档占位，三期再对齐 | 需求未定，避免拖累本期验收 |
| D9 | V2 文档定位 | 完整 V2 PRD（一期基线 + 二期增量），取代 V1 作为需求入口 | 用户指定"重新创建需求文档" |

---

## 9. 遗留事项与待定

1. 智能助手（三期）的功能需求、权限编码与页面设计待后续对齐。
2. 对话日志、数据统计、API 密钥、审计日志、告警规则、系统配置等页面待后端模块实现时，按 FR-B1/FR-B3 纳入权限体系（届时需扩展权限矩阵和默认角色权限）。
3. 前端权限上下文的实现形式（React Context + Hook，或引入轻量状态库）由实现者决定，满足 FR-C 即可。
4. `operator` 默认权限如需放开部分写操作，由管理员在权限管理页调整，不修改默认种子定义。

---

## 10. 文档审核记录

| 轮次 | 审核人 | 日期 | 结论 | 说明 |
|---|---|---|---|---|
| 1 | 编写者自审 + 独立 builder-check | 2026-12-17 | 通过（修订后） | 共发现并修订 8 处问题，详见下方自审记录 |
| 2 | 用户审查 | 2026-12-17 | 通过 | 用户审查通过；本文档作为 V2 需求入口生效，随后提交并推送 |

### 自审记录

**核对方式**：① 脚本比对 `src/modules/*/api.py` 全部路由与 4.2.3 权限矩阵、4.2.4 权限清单；② 独立审查者（builder-check）对照 `src/`、`app/`、`init_data.py`、`bootstrap_db.py`、`alembic/`、`.env`、`chenguang.db` 通读文档，提出实现前必须回答的问题；③ 编写者逐项修正。

**核对结果**：后端现有 76 个业务路由 + `/health` + 新增 `PUT /users/me/password` 共 78 个接口全部在权限矩阵中归类，无遗漏；权限清单 44 项唯一，矩阵引用的权限编码与清单一一对应（无多余、无缺失）。

**自审发现与修订**：

| # | 问题 | 处理 |
|---|---|---|
| 1 | 系统管理分组"无任何子菜单权限则隐藏"与"API密钥等菜单登录即可"相矛盾 | 修订 FR-C2：系统管理分组始终显示，仅用户/角色/权限管理 3 项按权限隐藏 |
| 2 | 模型管理菜单可见条件未考虑仅有 `provider:list` 的用户 | 修订 FR-C2：菜单在拥有 `model:list` 或 `provider:list` 时显示，子页分别校验 |
| 3 | 废弃权限清理范围与"权限清单恰为 44 项"冲突，可能误删自定义权限 | 明确仅清理 6 项废弃内置编码（`user:update` + 5 个通配），保留自定义权限；修订 AC-09 |
| 4 | 存量库升级交付方式不明确（`init_data.py` 在 `users` 非空时直接跳过） | 补充 5.2：升级必须随引导流程自动生效、幂等可增量升级，不得要求手工清库 |
| 5 | 缺少可登录的非超管验收账号（种子仅有 admin） | 补充 5.2/3.2/AC-09：种子新增 `operator / 123456`，存量库已有用户保留 |
| 6 | 前端 Mock 模式是否在范围内未说明 | 补充 2.2：Mock 模式不纳入本期，V2 前端权限控制针对真实后端模式实现与验收 |
| 7 | FR-C3 未给出完整路由权限映射（详情页、测试页、监控页等） | 新增 FR-C3 路由权限表，覆盖全部已注册页面路由 |
| 8 | 文档引用/表述细节（权限数量交叉引用、路径前缀说明、AC-08 排除内置文档路由） | 已修正 |

---

## 11. 变更记录

| 版本 | 日期 | 变更说明 |
|---|---|---|
| V2.0 | 2026-12-17 | 基于 `docs/PROJECT_SPEC.md`（V1）与二期需求对齐结论创建：新增认证补强（FR-A）、功能权限授权（FR-B）、前端权限控制（FR-C）、智能助手占位（FR-D）、V2 权限清单与升级要求、验收标准；整合一期基线。 |
