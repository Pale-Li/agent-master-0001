# RBAC V2 接口说明与验收指引（API）

| 项目 | 内容 |
|---|---|
| 需求基线 | [`docs/prd/PROJECT_SPEC_V2.md`](../../prd/PROJECT_SPEC_V2.md)（FR-A / FR-B / FR-B3 / FR-B4 / FR-B5 / FR-B6 / AC-01~AC-14 后端部分） |
| 实现说明 | [`IMPLEMENTATION.md`](./IMPLEMENTATION.md) |
| 测试报告 | [`TEST_REPORT.md`](./TEST_REPORT.md)（485 passed, 5 skipped, 0 failed, 68.15s） |
| 接口范围 | 后端 78 条路由（`/api/v1` 下 77 条 + 根路径 `/health`）；前端 `app/` 属 FR-C，不在本文范围 |
| 说明 | 本文请求字段、校验规则、响应结构、错误码与消息均与当前 `src/` 实际代码一致；示例中的 ID、token、验证码为占位值 |

---

## 1. 通用约定

### 1.1 地址与统一响应外层

- 本地启动地址：`http://127.0.0.1:8080`；API 前缀：`/api/v1`（`/health` 例外，位于根路径）。
- 除 `/health` 外，所有接口响应体为统一外层：

```json
{
  "code": 200,
  "message": "success",
  "data": null
}
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `code` | int | 业务码；成功为 `200`，业务失败见 1.3 |
| `message` | str | 提示信息；成功默认 `"success"`（部分删除/改密接口返回中文成功提示） |
| `data` | any | 业务数据；错误响应恒为 `null` |

- **HTTP 状态码约定**：
  - `BizException`（业务错误，含 `400/401/403` 与各模块业务码）→ **HTTP 200** + 统一外层；
  - 请求参数校验失败（`RequestValidationError`）→ **HTTP 200** + `code=400` + 可读中文提示（**显式 V2 变更，2026-12-21 用户确认**：由一期 FastAPI 默认 HTTP 422 统一调整，覆盖全部接口）；
  - `StarletteHTTPException` 的 `401/403` → **HTTP 200** + `code=401/403`；
  - 未匹配路由 `404`、方法不允许 `405`、未处理异常 `500` → 保留对应 **HTTP 状态码**，响应体仍为统一外层 `{code: <状态码>, message, data: null}`；
  - `GET /health` 返回裸 JSON `{"status": "ok"}`（HTTP 200，不包统一外层）。
- 响应外层定义见 `src/core/base_schema.py:ResponseSchema`；分页外层 `PageResult` 字段：`items`（数组）、`total`（int）、`page`（int）、`page_size`（int）。

### 1.2 认证方式与 token

- 登录成功返回 `access_token`；后续受保护请求携带请求头：

```http
Authorization: Bearer <access_token>
```

- JWT 载荷声明：`sub`（用户 ID 字符串）、`username`、`email`、`tv`（凭据版本整数，等于登录时用户 `token_version`）、`exp`、`iat`；签名算法与有效期取自配置（默认 `HS256`、30 分钟）。
- 认证失败统一返回 HTTP 200 + `{"code": 401, "message": "未登录或 token 已过期", "data": null}`（缺失/格式错误/过期/签名错误/算法不符/用户不存在/用户被禁用/`tv` 缺失或类型非法/改密后旧 token）。
- 登录即可接口：`GET /users/me`、`PUT /users/me/password`；其余受保护接口要求对应权限编码（见各接口与第 5/7 章）。
- 授权判定顺序：先登录态（401）→ `is_superuser=true` 放行 → 角色权限编码并集精确匹配（403，`message="无操作权限"`）；权限调整下一次请求实时生效，无需重新登录。

### 1.3 错误码表（实际代码）

通用错误码（`src/core/exceptions.py`）：

| 业务码 | HTTP 状态 | 默认消息 | 出现场景 |
|---:|---:|---|---|
| 200 | 200 | `success` | 成功 |
| 400 | 200 | 参数/业务校验错误的具体中文消息 | 参数校验失败（`请求参数错误：...`）；业务校验失败（用户名/邮箱已存在、角色编码已存在、角色存在无效权限 ID、内置管理员角色不可删除、改密规则、不能删除当前登录用户/最后启用超管、权限编码格式非法等） |
| 401 | 200 | `未登录或 token 已过期` | 未登录、token 无效/过期、用户不存在或禁用、旧 token（`tv` 不匹配） |
| 403 | 200 | `无操作权限` | 已登录但角色权限并集不含接口所需权限编码 |
| 404 | 200（BizException）或 HTTP 404（未匹配路由） | `用户不存在` / `角色 {id} 不存在` / `资源不存在` | 用户/角色不存在；路由不存在 |
| 405 | HTTP 405 | `请求方法不允许` | 方法不允许 |
| 500 | HTTP 500 | `服务器内部错误` | 未处理异常 |

模块业务码（全部以 HTTP 200 + 统一外层返回）：

| 业务码 | 消息（原文模板） | 所属模块/场景 |
|---:|---|---|
| 10001 | `验证码不存在或已过期` | 验证码校验/登录 |
| 10002 | `验证码错误` | 验证码校验/登录 |
| 10002 | `用户不存在` | 登录（与验证码错误码复用） |
| 10003 | `密码错误` | 登录 |
| 10003 | `原密码错误` | 修改密码 |
| 10004 | `用户已被禁用` | 登录 |
| 30001 | `权限编码已存在` | 创建权限重复 |
| 30001 | `用户不存在` | 给用户分配角色时目标用户不存在 |
| 30002 | `有部分角色不存在` | 给用户分配角色时存在无效角色 ID |
| 40001 | `供应商 '{name}' 已存在` | 创建供应商重名 |
| 40002 | `供应商不存在` | 供应商详情/更新/删除/测试连接 |
| 40003 | `权限不存在` | 权限详情/更新/删除（`ERR_PERM_NOT_FOUND`） |
| 41001 | `模型 '{model_id}' 已存在` | 添加模型 `model_id` 重复 |
| 41002 | `供应商不存在` | 添加模型时 `provider_id` 不存在 |
| 41003 | `模型不存在` | 模型详情/更新/删除 |
| 42001 | `Prompt 不存在` | Prompt 详情/更新/删除/发布/回滚 |
| 42002 | `版本不存在` | Prompt 回滚目标版本不存在或不属于该 Prompt |
| 43001 | `知识库不存在` | 知识库详情/更新/配置/删除/上传文档 |
| 43002 | `不支持的文件类型: {file_type}` | 上传文档 MIME 不在白名单 |
| 43002 | `文档不存在` | 文档删除/重试 |
| 43003 | `分段不存在` | 分段更新/删除（或不属于路径知识库） |
| 43011 | `只有失败的文档才能重试` | 文档重试时状态不是 `failed` |
| 44001 | `工具 '{name}' 已存在` | 注册工具重名 |
| 44002 | `工具不存在` | 工具详情/更新/删除/启用/禁用/测试 |
| 45001 | `Agent 不存在` | Agent 详情/更新/删除/启动/停止/发布/回滚 |
| 45002 | `Agent 已在运行中` | 启动已 `active` 的 Agent |
| 45003 | `Agent 已停止` | 停止已 `inactive` 的 Agent |
| 45004 | `版本不存在` | Agent 回滚目标版本不存在或不属于该 Agent |

> 权限编码格式校验失败（`validate_permission_code`）以 `code=400` 返回具体中文原因，见 6.2（并非独立错误码）。

### 1.4 参数校验错误格式

请求体/查询参数/路径参数校验失败时，全局处理器返回：

```json
{
  "code": 400,
  "message": "请求参数错误：password 必须为字符串",
  "data": null
}
```

- 字段名取自校验错误的 `loc`（去掉 `body/query/path/header/cookie` 前缀后以 `.` 连接，空则用 `参数`）；
- 常见类型映射：`missing→不能为空`、`string_type→必须为字符串`、`int_parsing/int_type→必须为整数`、`list_type→必须为数组`、`dict_type→必须为对象`、`greater_than/greater_than_equal→小于允许的最小值`、`less_than/less_than_equal→大于允许的最大值`、`value_error→格式不正确` 等；
- 仅返回中文原因，**不回显请求中的字段值**（例如密码数字不会出现在 `message` 中）；
- 多个字段错误以 `；` 连接；无细节时 `message = "请求参数错误"`。
- 依赖解析先于请求体校验：匿名或缺少权限时，即使请求体不合法也优先返回 `401/403`。

### 1.5 分页与搜索参数

除 `GET /users`（使用 `offset/limit`）外，各列表/搜索接口使用 `PageParams` 查询参数：

| 参数 | 类型 | 默认 | 约束 | 说明 |
|---|---|---|---|---|
| `page` | int | 1 | `ge=1` | 页码，从 1 开始 |
| `page_size` | int | 10 | `ge=1, le=100` | 每页条数 |
| `keyword` | str | 无 | 可选 | 模糊搜索（`LIKE %keyword%`），各模块匹配字段见各接口 |

分页响应 `data` 为 `{"items": [...], "total": N, "page": P, "page_size": S}`。

---

## 2. 认证与验证码

### 2.1 `POST /api/v1/captcha`（公开）

校验验证码。请求体 `CaptchaVerifyRequest`：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `key` | str | 是 | `GET /captcha` 返回的验证码 key |
| `code` | str | 是 | 用户输入的验证码（忽略大小写比较） |

成功响应：

```json
{"code": 200, "message": "success", "data": true}
```

- 校验成功后会删除 Redis 中的 `captcha:{key}`（一次性消费），重复校验返回 10001。
- 错误：`10001`（`验证码不存在或已过期`，key 不存在/已过期/已消费）、`10002`（`验证码错误`，不删除 key）；缺字段/类型错误 → `code=400`。

```bash
curl -s -X POST http://127.0.0.1:8080/api/v1/captcha \
  -H "Content-Type: application/json" \
  -d '{"key":"<CAPTCHA_KEY>","code":"A1B2"}'
```

### 2.2 `GET /api/v1/captcha`（公开）

获取验证码。无参数、无鉴权。成功响应 `data: CaptchaRead`：

| 字段 | 类型 | 说明 |
|---|---|---|
| `key` | str | UUID；服务端 Redis 存储 `captcha:{key} = 4位验证码`，TTL 300 秒 |
| `image` | str | PNG 图片 data URL：`data:image/png;base64,...`（162×54） |

```bash
curl -s http://127.0.0.1:8080/api/v1/captcha
```

```json
{
  "code": 200,
  "message": "success",
  "data": {
    "key": "550e8400-e29b-41d4-a716-446655440000",
    "image": "data:image/png;base64,iVBORw0KGgo..."
  }
}
```

### 2.3 `POST /api/v1/auth/login`（公开）

用户登录。请求体 `LoginRequest`：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `username` | str | 是 | 用户名 |
| `password` | str | 是 | 明文密码（bcrypt 校验） |
| `captcha_key` | str | 是 | 验证码 key（来自 `GET /captcha`） |
| `captcha_code` | str | 是 | 验证码（忽略大小写） |

成功响应 `data: TokenResponse`：

| 字段 | 类型 | 说明 |
|---|---|---|
| `access_token` | str | JWT（HS256，载荷 `sub/username/email/tv/exp/iat`） |
| `token_type` | str | 固定 `"bearer"` |

处理顺序与错误：

1. 验证码：缺失/过期 `10001`；不匹配 `10002`（成功校验后验证码被消费，同一 key 不可复用）；
2. 用户不存在 `10002 "用户不存在"`；
3. 用户被禁用 `10004 "用户已被禁用"`；
4. 密码错误 `10003 "密码错误"`；
5. 成功更新 `last_login` 并签发 token；缺字段/类型错误 → `code=400`。

```bash
# 1) 获取验证码（需从返回的 image 中识别 4 位字符；image 为 base64 PNG）
curl -s http://127.0.0.1:8080/api/v1/captcha
# 2) 登录（替换 <CAPTCHA_KEY> 与 <CAPTCHA_CODE>）
curl -s -X POST http://127.0.0.1:8080/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"123456","captcha_key":"<CAPTCHA_KEY>","captcha_code":"<CAPTCHA_CODE>"}'
```

```json
{
  "code": 200,
  "message": "success",
  "data": {
    "access_token": "<ACCESS_TOKEN>",
    "token_type": "bearer"
  }
}
```

> 验证码图片为 base64 PNG，可在本地解码查看：`echo "<image 去掉 data:image/png;base64, 前缀>" | base64 -d > captcha.png`。

### 2.4 `GET /health`（公开，根路径）

无鉴权、无参数。返回裸 JSON（非统一外层）：

```json
{"status": "ok"}
```

---

## 3. 当前用户与改密

### 3.1 `GET /api/v1/users/me`（登录即可）

请求头：`Authorization: Bearer <token>`。成功响应 `data: UserMeRead`：

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | int | 用户 ID |
| `username` | str | 用户名 |
| `email` | str | 邮箱 |
| `is_active` | bool | 是否启用 |
| `is_superuser` | bool | 是否超级管理员 |
| `roles` | `[{id, code, name}]` | 角色摘要（按 `id` 升序，不含权限明细） |
| `permissions` | `string[]` | 去重并字典序排序的权限编码数组 |

计算规则：

- 普通用户：`roles` 各角色权限编码并集去重；无角色时 `roles=[]`、`permissions=[]`；角色无权限时 `permissions=[]`。
- `is_superuser=true`：`permissions` 返回 `permissions` 表全部权限编码（种子基线恰为 44 项；管理员新增自定义权限后包含自定义编码）。
- 每次请求实时计算；管理员调整角色/权限后，下一次调用即反映最新结果。
- 错误：`401`（未登录/无效 token）。

```bash
curl -s http://127.0.0.1:8080/api/v1/users/me \
  -H "Authorization: Bearer <OPERATOR_TOKEN>"
```

```json
{
  "code": 200,
  "message": "success",
  "data": {
    "id": 2,
    "username": "operator",
    "email": "operator@example.com",
    "is_active": true,
    "is_superuser": false,
    "roles": [{"id": 2, "code": "operator", "name": "运营人员"}],
    "permissions": [
      "agent:list", "knowledge:list", "model:list", "permission:list",
      "prompt:list", "provider:list", "role:list", "tool:list", "user:list"
    ]
  }
}
```

### 3.2 `PUT /api/v1/users/me/password`（登录即可）

修改当前登录用户自己的密码（不接受目标用户 ID）。请求体 `ChangePasswordRequest`：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `old_password` | str | 是 | 当前密码 |
| `new_password` | str | 是 | 新密码（6–32 位，UTF-8 不超过 72 字节，非纯空白，不能与原密码相同） |

校验顺序与错误：

| 顺序 | 条件 | 业务码 | 消息 |
|---:|---|---:|---|
| 0 | 缺少字段/类型错误 | 400 | `请求参数错误：...`（中文提示，不回显输入值） |
| 1 | 旧密码 bcrypt 校验失败（含超过 72 字节） | 10003 | `原密码错误` |
| 2 | 新密码长度不在 6–32（含 5 与 33） | 400 | `新密码长度需为 6–32 位` |
| 3 | 新密码为纯空白字符（如 6 个空格） | 400 | `新密码不能为纯空白字符` |
| 4 | 新密码 UTF-8 字节长度超过 72（如 25 个汉字 75 字节） | 400 | `新密码长度不能超过 72 个字节（约 24 个汉字）` |
| 5 | 新密码与原密码相同 | 400 | `新密码不能与原密码相同` |

成功响应：

```json
{"code": 200, "message": "密码修改成功", "data": true}
```

成功行为：更新 bcrypt 哈希并将 `users.token_version += 1`；该用户此前签发的所有 token 立即失效（后续请求返回 `code=401`），旧密码登录返回 `10003`，新密码可登录并签发新 token。

```bash
curl -s -X PUT http://127.0.0.1:8080/api/v1/users/me/password \
  -H "Authorization: Bearer <TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"old_password":"123456","new_password":"newpass123"}'
```

---

## 4. 用户管理接口

> 全部接口除匿名 401 外，还受下列权限编码控制。`GET /users`、`GET /users/{user_id}` 等响应中的 `UserRead` 字段为 `{id, username, email, is_active}`（不含 `is_superuser`、`hashed_password`、`token_version`）；`UserWithRolesRead` 额外包含 `roles: RoleRead[]`（`RoleRead` 含 `permissions: PermissionRead[]`）。

| 方法 | 路径 | 权限要求 | 请求 | 成功 `data` | 主要错误 |
|---|---|---|---|---|---|
| GET | `/users/search` | `user:list` | query `page`、`page_size`、`keyword` | `PageResult<UserRead>`（keyword 匹配 username/email） | 401/403/400 |
| GET | `/users` | `user:list` | query `offset`（默认 0）、`limit`（默认 100），均无范围约束 | `UserRead[]` | 401/403 |
| GET | `/users/{user_id}` | `user:list` | path `user_id: int` | `UserWithRolesRead` | 404 `用户不存在`；400 类型错误 |
| GET | `/users/{user_id}/roles` | `user:list` | path `user_id: int` | `RoleRead[]`（含各自 `permissions`） | 404 `用户不存在` |
| POST | `/users` | `user:create` | `UserCreate`（密码 UTF-8 不超过 72 字节） | `UserRead`（HTTP 200，`code=200`） | 400 `用户名已存在` / `邮箱已存在` / 密码超 72 字节 / 参数错误 |
| PUT | `/users/{user_id}/roles` | `user:assign` | `UserAssignRoles` | `UserWithRolesRead` | 30001 `用户不存在`；30002 `有部分角色不存在` |
| DELETE | `/users/{user_id}` | `user:delete` | path `user_id: int` | `null` | 404 `用户不存在`；400 `不能删除当前登录用户` / `不能删除最后一个启用中的超级管理员` |

### 4.1 `GET /api/v1/users/search`

- 可写权限：`user:list`。
- 查询参数：`page`（默认 1，`ge=1`）、`page_size`（默认 10，`ge=1, le=100`）、`keyword`（可选，匹配 `username` 或 `email`）。
- 响应 `data`：`PageResult<UserRead>`。

```bash
curl -s "http://127.0.0.1:8080/api/v1/users/search?page=1&page_size=10&keyword=admin" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

### 4.2 `GET /api/v1/users`

- 权限：`user:list`。
- 查询参数：`offset`（int，默认 0）、`limit`（int，默认 100）；返回普通数组（非分页外层）。

```bash
curl -s "http://127.0.0.1:8080/api/v1/users?offset=0&limit=100" \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

### 4.3 `GET /api/v1/users/{user_id}`

- 权限：`user:list`。
- 响应 `data: UserWithRolesRead`：`{id, username, email, is_active, roles: [{id, code, name, description, permissions: [{id, code, name, description}]}]}`。
- 错误：用户不存在 `404 "用户不存在"`；`user_id` 非整数 → `400 "user_id 必须为整数"`。

### 4.4 `GET /api/v1/users/{user_id}/roles`

- 权限：`user:list`。
- 响应 `data: RoleRead[]`；用户无角色时返回 `[]`；用户不存在 `404 "用户不存在"`。

### 4.5 `POST /api/v1/users`

- 权限：`user:create`。请求体 `UserCreate`：

| 字段 | 类型 | 必填 | 校验/说明 |
|---|---|---|---|
| `username` | str | 是 | 唯一，重复返回 `400 "用户名已存在"` |
| `email` | EmailStr | 是 | 唯一，重复返回 `400 "邮箱已存在"`；格式非法 → `code=400 "请求参数错误：email 格式不正确"` |
| `password` | str | 是 | 必填字符串；bcrypt 哈希存储，不返回 |

- 新用户默认 `is_active=true`、`is_superuser=false`、`token_version=0`。
- 响应 `data: UserRead`。

```bash
curl -s -X POST http://127.0.0.1:8080/api/v1/users \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"username":"zhangsan","email":"zhangsan@example.com","password":"123456"}'
```

### 4.6 `PUT /api/v1/users/{user_id}/roles`

- 权限：`user:assign`。请求体 `UserAssignRoles`：`{"role_ids": [int, ...]}`（必填数组，可为空数组表示清空角色）。
- 语义：先将 `role_ids` 去重；目标用户不存在 → `30001 "用户不存在"`；任一所传角色 ID 不存在 → `30002 "有部分角色不存在"`；校验通过后**覆盖式**替换用户角色关联（整体替换为传入角色集合）。
- 响应 `data: UserWithRolesRead`。调整后该用户已持有的 token 仍有效，下一次请求立即按新权限判定。

```bash
curl -s -X PUT http://127.0.0.1:8080/api/v1/users/3/roles \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"role_ids":[2]}'
```

### 4.7 `DELETE /api/v1/users/{user_id}`

- 权限：`user:delete`。
- 保护规则（按顺序执行）：
  1. 用户不存在 → `404 "用户不存在"`；
  2. 目标为当前登录用户 → `400 "不能删除当前登录用户"`；
  3. 目标为 `is_superuser=true` 且 `is_active=true`，且不存在其他启用中的超管 → `400 "不能删除最后一个启用中的超级管理员"`；
  4. 其余删除成功，`user_roles` 级联解除。
- 停用的超管可被删除；存在其他启用超管时可删除其中一个。
- 成功响应：`{"code": 200, "message": "success", "data": null}`（接口响应模型声明 `ResponseSchema[bool]`，实际返回 `data=null`）。

```bash
curl -s -X DELETE http://127.0.0.1:8080/api/v1/users/3 \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

---

## 5. 角色管理接口

`RoleRead` 字段：`{id, code, name, description, permissions: PermissionRead[]}`；`PermissionRead` 字段：`{id, code, name, description}`。

| 方法 | 路径 | 权限要求 | 请求 | 成功 `data` | 主要错误 |
|---|---|---|---|---|---|
| GET | `/roles/search` | `role:list` | query `page`、`page_size`、`keyword`（匹配 name/code） | `PageResult<RoleRead>` | 401/403/400 |
| GET | `/roles/` | `role:list` | 无（注意尾部斜杠） | `RoleRead[]` | 401/403 |
| GET | `/roles/{role_id}` | `role:list` | path `role_id: int` | `RoleRead`（含权限列表） | 404 `角色 {id} 不存在` |
| POST | `/roles` | `role:create` | `RoleCreate` | `RoleRead`（初始 `permissions=[]`） | 400 `角色编码 {code} 已存在`；参数错误 |
| PUT | `/roles/{role_id}` | `role:update` | `RoleUpdate` | `RoleRead` | 404 `角色 {id} 不存在` |
| DELETE | `/roles/{role_id}` | `role:delete` | path `role_id: int` | `null` | 400 `内置管理员角色不可删除`；404 |
| PUT | `/roles/{role_id}/permissions` | `role:assign` | `RoleAssignPermissions` | `RoleRead` | 404；400 `权限 ID 列表中包含无效 ID` |

### 5.1 `GET /api/v1/roles/search`

- 权限：`role:list`；`keyword` 模糊匹配 `name`、`code`。
- 响应：`PageResult<RoleRead>`（每项含 `permissions`）。

### 5.2 `GET /api/v1/roles/`

- 权限：`role:list`；返回全部角色 `RoleRead[]`（注意路径声明带尾部 `/`；`GET /roles` 会被框架重定向到 `/roles/`）。

```bash
curl -s http://127.0.0.1:8080/api/v1/roles/ \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

### 5.3 `GET /api/v1/roles/{role_id}`

- 权限：`role:list`；响应 `RoleRead`（含嵌套权限列表）；不存在 `404 "角色 {role_id} 不存在"`。

### 5.4 `POST /api/v1/roles`

- 权限：`role:create`。请求体 `RoleCreate`：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `code` | str | 是 | 角色编码，唯一；重复返回 `400 "角色编码 {code} 已存在"`；创建后不可修改 |
| `name` | str | 是 | 角色名称 |
| `description` | str \| null | 否 | 默认 `null` |

- 新建角色无权限（`permissions=[]`）；响应 `data: RoleRead`。

```bash
curl -s -X POST http://127.0.0.1:8080/api/v1/roles \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"code":"auditor","name":"审计员","description":"只读审计角色"}'
```

### 5.5 `PUT /api/v1/roles/{role_id}`

- 权限：`role:update`。请求体 `RoleUpdate`：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `name` | str \| null | 否 | 为 `null` 或未传时不覆盖原值 |
| `description` | str \| null | 否 | 为 `null` 或未传时不覆盖原值 |

- `code` 不在更新 Schema 中，请求体携带 `code` 会被忽略，无法修改角色编码（包括内置 `admin`）。
- 不存在 `404 "角色 {role_id} 不存在"`；响应 `data: RoleRead`。

```bash
curl -s -X PUT http://127.0.0.1:8080/api/v1/roles/3 \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"name":"审计员（新）"}'
```

### 5.6 `DELETE /api/v1/roles/{role_id}`

- 权限：`role:delete`。
- 目标 `code == "admin"` → `400 "内置管理员角色不可删除"`，角色保留；`operator` 与自定义角色允许删除。
- 不存在 → `404 "角色 {role_id} 不存在"`；删除成功时 `user_roles`、`role_permissions` 由外键级联解除。
- 成功响应 `data: null`（`ResponseSchema[None]`）。

### 5.7 `PUT /api/v1/roles/{role_id}/permissions`

- 权限：`role:assign`。请求体 `RoleAssignPermissions`：`{"permission_ids": [int, ...]}`（必填数组，可为空数组表示清空权限）。
- 语义：去重后校验全部权限 ID 存在（否则 `400 "权限 ID 列表中包含无效 ID"`）；**覆盖式**替换角色权限集合；角色不存在 `404 "角色 {role_id} 不存在"`。
- 响应 `data: RoleRead`（含新权限列表）；该角色下所有用户下一次请求实时按新权限判定。

```bash
curl -s -X PUT http://127.0.0.1:8080/api/v1/roles/3/permissions \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"permission_ids":[1,5,10]}'
```

---

## 6. 权限管理接口

`PermissionRead` 字段：`{id, code, name, description}`。

| 方法 | 路径 | 权限要求 | 请求 | 成功 `data` | 主要错误 |
|---|---|---|---|---|---|
| GET | `/permissions/` | `permission:list` | 无（注意尾部斜杠） | `PermissionRead[]` | 401/403 |
| GET | `/permissions/search` | `permission:list` | query `page`、`page_size`、`keyword`（匹配 code/name） | `PageResult<PermissionRead>` | 401/403/400 |
| GET | `/permissions/{permission_id}` | `permission:list` | path `permission_id: int` | `PermissionRead` | 40003 `权限不存在` |
| POST | `/permissions` | `permission:create` | `PermissionCreate` | `PermissionRead` | 400 编码不规范；30001 `权限编码已存在`；参数错误 |
| PUT | `/permissions/{permission_id}` | `permission:update` | `PermissionUpdate` | `PermissionRead` | 40003 `权限不存在` |
| DELETE | `/permissions/{permission_id}` | `permission:delete` | path `permission_id: int` | `null`（message `permission 删除成功`） | 40003 `权限不存在` |

### 6.1 查询类接口

- `GET /api/v1/permissions/`：权限全量列表（角色分配权限弹窗使用），`data: PermissionRead[]`。
- `GET /api/v1/permissions/search`：`keyword` 匹配 `code`、`name`，`data: PageResult<PermissionRead>`。
- `GET /api/v1/permissions/{permission_id}`：详情；不存在统一 `40003 "权限不存在"`（不是 HTTP 404）。

### 6.2 `POST /api/v1/permissions`

- 权限：`permission:create`。请求体 `PermissionCreate`：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `code` | str | 是 | 权限编码，需通过 `validate_permission_code`；全局唯一且创建后不可修改 |
| `name` | str | 是 | 权限名称 |
| `description` | str \| null | 否 | 默认 `null` |

编码校验规则与中文错误（`code=400`，按校验顺序）：

| 顺序 | 规则 | 错误消息（原文） |
|---:|---|---|
| 1 | 非空字符串 | `权限编码不能为空`（非字符串由 Pydantic 先返回参数校验错误） |
| 2 | 首尾无空白 | `权限编码首尾不能包含空白字符` |
| 3 | 不含 `*` | `权限编码不能包含通配符 *` |
| 4 | 恰好一个冒号 | `权限编码必须恰好包含一个冒号，格式应为 资源:操作` |
| 5 | 资源与操作均非空 | `权限编码的资源和操作部分均不能为空` |
| 6 | 资源匹配 `^[a-z][a-z0-9_]*$` | `权限编码资源部分格式不正确：必须以小写字母开头，仅包含小写字母、数字或下划线` |
| 7 | 操作属于 `list/create/update/delete/assign/publish/operate/upload/test` | `权限编码操作部分不合法：操作必须为 list/create/update/delete/assign/publish/operate/upload/test 之一` |

重复编码：`{"code": 30001, "message": "权限编码已存在", "data": null}`。

```bash
curl -s -X POST http://127.0.0.1:8080/api/v1/permissions \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"code":"report:list","name":"查看报表","description":"自定义只读权限"}'
```

非法编码示例（如 `code="report:view"`，`view` 不在统一动词集合）的实际响应：

```json
{
  "code": 400,
  "message": "权限编码操作部分不合法：操作必须为 list/create/update/delete/assign/publish/operate/upload/test 之一",
  "data": null
}
```

### 6.3 `PUT /api/v1/permissions/{permission_id}`

- 权限：`permission:update`。请求体 `PermissionUpdate`：`name`、`description` 均可选，为 `null` 或未传时不覆盖；`code` 不可修改（Schema 不含该字段，携带会被忽略）。
- 不存在 → `40003 "权限不存在"`；响应 `data: PermissionRead`。

### 6.4 `DELETE /api/v1/permissions/{permission_id}`

- 权限：`permission:delete`；不存在 → `40003 "权限不存在"`；删除后 `role_permissions` 关联由外键级联解除，持有该权限的用户下一次请求立即失权。
- 成功响应：`{"code": 200, "message": "permission 删除成功", "data": null}`。

```bash
curl -s -X DELETE http://127.0.0.1:8080/api/v1/permissions/45 \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

---

## 7. 业务模块接口权限与契约汇总

以下 6 个业务模块共 52 条路由（供应商 6、模型 5、Prompt 8、知识库 15、工具 8、Agent 10），全部通过 `Depends(require_permission(...))` 校验；匿名请求返回 `401`，缺权限返回 `403 "无操作权限"`。`operator` 默认拥有其中 6 个 `*:list` 只读权限；所有写/测试/发布/操作/上传接口对 `operator` 返回 403。

### 7.1 模型供应商 `/providers`（6 条）

| 方法 | 路径 | 权限 | 请求 | 成功 `data` | 主要错误 |
|---|---|---|---|---|---|
| GET | `/providers` | `provider:list` | query `page`、`page_size`、`keyword`（匹配 name/type） | `PageResult<ProviderRead>` | 401/403/400 |
| GET | `/providers/{provider_id}` | `provider:list` | path `provider_id` | `ProviderRead` | 40002 `供应商不存在` |
| POST | `/providers` | `provider:create` | `ProviderCreate` | `ProviderRead`（`status="disconnected"`） | 40001 `供应商 '{name}' 已存在` |
| PUT | `/providers/{provider_id}` | `provider:update` | `ProviderUpdate` | `ProviderRead` | 40002 |
| DELETE | `/providers/{provider_id}` | `provider:delete` | path `provider_id` | `null`（message `删除成功`） | 40002；级联删除其下模型 |
| POST | `/providers/{provider_id}/test` | `provider:test` | 无请求体 | `{success: bool, message: str, latency_ms: int}` | 40002 |

- `ProviderCreate`：`name: str`、`type: str`、`endpoint: str` 必填；`api_key: str | null`、`description: str | null` 可选。
- `ProviderUpdate`：`name`、`type`、`endpoint`、`api_key`、`description` 全部可选，仅非 `null` 字段更新。
- `ProviderRead`：`{id, name, type, status, endpoint, description, model_count}`；`model_count` 当前默认 0（Service 未计算）。
- 测试连接当前为模拟实现：返回 `{"success": true, "message": "连接成功", "latency_ms": 128}` 并把供应商 `status` 更新为 `"connected"`。
- 示例：

```bash
curl -s -X POST http://127.0.0.1:8080/api/v1/providers/1/test \
  -H "Authorization: Bearer <ADMIN_TOKEN>"
```

### 7.2 模型 `/models`（5 条）

| 方法 | 路径 | 权限 | 请求 | 成功 `data` | 主要错误 |
|---|---|---|---|---|---|
| GET | `/models` | `model:list` | query `page`、`page_size`、`keyword`（匹配 name/model_id）；可选 `provider_id: int` 按供应商筛选 | `PageResult<ModelRead>` | 401/403/400 |
| GET | `/models/{model_id}` | `model:list` | path `model_id` | `ModelRead` | 41003 `模型不存在` |
| POST | `/models` | `model:create` | `ModelCreate` | `ModelRead` | 41001 `模型 '{model_id}' 已存在`；41002 `供应商不存在` |
| PUT | `/models/{model_id}` | `model:update` | `ModelUpdate` | `ModelRead` | 41003 |
| DELETE | `/models/{model_id}` | `model:delete` | path `model_id` | `null`（message `删除成功`） | 41003；删除后引用该模型的 Agent `model_id` 置空（`SET NULL`） |

- `ModelCreate`：`name`、`model_id`、`provider_id` 必填；`capabilities: string[] = []`；`context_length: int = 4096`；`input_price: float = 0`；`output_price: float = 0`；`currency: str = "USD"`；`is_default: bool = false`；`description: str | null = null`。`is_default=true` 时会取消其他默认模型标记。
- `ModelUpdate`：`name`、`capabilities`、`context_length`、`status`、`input_price`、`output_price`、`currency`、`is_default`、`description` 全部可选；**不包含 `provider_id` 与 `model_id`**（不可修改）。
- `ModelRead`：`{id, name, model_id, provider_id, provider_name, capabilities: string[], context_length, status, input_price, output_price, currency, is_default, description}`。
- 带 `provider_id` 筛选时返回该供应商全部模型，`page=1`、`page_size=len(items)`、`total=len(items)`（忽略分页参数）。
- 示例：

```bash
curl -s -X POST http://127.0.0.1:8080/api/v1/models \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"name":"GPT-4o Mini Test","model_id":"gpt-4o-mini-test","provider_id":1,"capabilities":["streaming"]}'
```

### 7.3 Prompt `/prompts`（8 条）

| 方法 | 路径 | 权限 | 请求 | 成功 `data` | 主要错误 |
|---|---|---|---|---|---|
| GET | `/prompts` | `prompt:list` | query `page`、`page_size`、`keyword`（匹配 name/category） | `PageResult<PromptRead>` | 401/403/400 |
| GET | `/prompts/{prompt_id}` | `prompt:list` | path `prompt_id` | `PromptRead` | 42001 `Prompt 不存在` |
| GET | `/prompts/{prompt_id}/versions` | `prompt:list` | path `prompt_id` | `PromptVersionRead[]` | 401/403（未找到时返回空数组） |
| POST | `/prompts` | `prompt:create` | `PromptCreate` | `PromptRead`（`version="v0.1"`、`status="draft"`） | 参数错误 |
| PUT | `/prompts/{prompt_id}` | `prompt:update` | `PromptUpdate` | `PromptRead` | 42001 |
| DELETE | `/prompts/{prompt_id}` | `prompt:delete` | path `prompt_id` | `null`（message `删除成功`） | 42001；级联删除 `prompt_versions` |
| POST | `/prompts/{prompt_id}/publish` | `prompt:publish` | `PublishRequest` | `PromptRead`（版本号 minor +1、`status="published"`，生成新 `PromptVersion` 且 `is_current=true`） | 42001 |
| POST | `/prompts/{prompt_id}/rollback` | `prompt:publish` | `RollbackRequest` | `PromptRead`（内容与版本号回退到目标版本） | 42001；42002 `版本不存在` |

- `PromptCreate`：`name`、`content` 必填；`description: str | null`；`category: str = "general"`；`tags: string[] = []`；`variables: PromptVariableSchema[] = []`。
- `PromptVariableSchema`：`name`（必填）、`type: str = "string"`、`description: str = ""`、`default_value: str | null = null`、`required: bool = true`。
- `PromptUpdate`：`name`、`description`、`category`、`tags`、`content`、`variables` 均可选，仅非 `null` 更新。
- `PromptRead`：`{id, name, description, category, tags, content, variables, version, status, created_by}`。
- `PromptVersionRead`：`{id, prompt_id, version, content, changelog, is_current, published_by, published_at}`。
- `PublishRequest`：`{"changelog": ""}`（`changelog` 可选字符串，默认空）；`RollbackRequest`：`{"version_id": int}`（必填）。
- 示例：

```bash
curl -s -X POST http://127.0.0.1:8080/api/v1/prompts/1/publish \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"changelog":"调整系统提示词"}'
```

### 7.4 知识库 `/knowledge-bases`（15 条）

| 方法 | 路径 | 权限 | 请求 | 成功 `data` | 主要错误 |
|---|---|---|---|---|---|
| GET | `/knowledge-bases` | `knowledge:list` | query `page`、`page_size`、`keyword`（匹配 name/description） | `PageResult<KnowledgeBaseRead>` | 401/403/400 |
| GET | `/knowledge-bases/{kb_id}` | `knowledge:list` | path `kb_id` | `KnowledgeBaseRead` | 43001 `知识库不存在` |
| GET | `/knowledge-bases/{kb_id}/documents` | `knowledge:list` | path `kb_id`；query `page`、`page_size`、`keyword`（匹配 file_name） | `PageResult<DocumentRead>` | 401/403/400 |
| GET | `/knowledge-bases/{kb_id}/documents/{doc_id}/segments` | `knowledge:list` | path `kb_id`、`doc_id`；query `page`、`page_size` | `PageResult<SegmentRead>` | 401/403/400 |
| GET | `/knowledge-bases/{kb_id}/segments` | `knowledge:list` | path `kb_id`；query `page`、`page_size` | `PageResult<SegmentRead>` | 401/403/400 |
| POST | `/knowledge-bases` | `knowledge:create` | `KnowledgeBaseCreate` | `KnowledgeBaseRead` | 参数错误 |
| PUT | `/knowledge-bases/{kb_id}` | `knowledge:update` | `KnowledgeBaseUpdate` | `KnowledgeBaseRead` | 43001 |
| PUT | `/knowledge-bases/{kb_id}/config` | `knowledge:update` | `KnowledgeBaseConfigUpdate` | `KnowledgeBaseRead` | 43001；参数边界错误 |
| PUT | `/knowledge-bases/{kb_id}/segments/{seg_id}` | `knowledge:update` | `SegmentUpdate` | `SegmentRead` | 43003 `分段不存在` |
| DELETE | `/knowledge-bases/{kb_id}` | `knowledge:delete` | path `kb_id` | `null`（message `删除成功`） | 43001；级联删除文档/分段 |
| DELETE | `/knowledge-bases/{kb_id}/documents/{doc_id}` | `knowledge:delete` | path `kb_id`、`doc_id` | `null`（message `删除成功`） | 43002 `文档不存在`；级联删除分段 |
| DELETE | `/knowledge-bases/{kb_id}/segments/{seg_id}` | `knowledge:delete` | path `kb_id`、`seg_id` | `null`（message `删除成功`） | 43003 `分段不存在` |
| POST | `/knowledge-bases/{kb_id}/documents` | `knowledge:upload` | multipart/form-data：`file: UploadFile` | `DocumentRead`（`status="pending"`） | 43001；43002 `不支持的文件类型: {file_type}`；缺文件 → `code=400` |
| POST | `/knowledge-bases/{kb_id}/documents/{doc_id}/retry` | `knowledge:upload` | path `kb_id`、`doc_id` | `DocumentRead`（重置为 `pending`） | 43002；43011 `只有失败的文档才能重试` |
| POST | `/knowledge-bases/{kb_id}/retrieval-test` | `knowledge:test` | `RetrievalTestRequest` | 当前实现返回 `null`（见下） | 参数错误 |

字段与行为说明：

- `KnowledgeBaseCreate`：`name` 必填；`description: str | null`；`embedding_model: str = "text-embedding-ada-002"`；`chunk_method: str = "fixed"`；`chunk_size: int = 500`（100–2000）；`chunk_overlap: int = 50`（0–500）；`retrieval_strategy: str = "hybrid"`；`top_k: int = 5`（1–20）；`similarity_threshold: float = 0.7`（0.0–1.0）。
- `KnowledgeBaseUpdate`：`name`、`description`、`embedding_model` 可选。
- `KnowledgeBaseConfigUpdate`：`embedding_model`、`chunk_method`、`chunk_size`（100–2000）、`chunk_overlap`（0–500）、`retrieval_strategy`、`top_k`（1–20）、`similarity_threshold`（0.0–1.0）全部可选。
- `KnowledgeBaseRead`：`{id, name, description, status, document_count, segment_count, embedding_model, chunk_method, chunk_size, chunk_overlap, retrieval_strategy, top_k, similarity_threshold, created_by, created_at, updated_at}`。
- `DocumentRead`：`{id, knowledge_base_id, file_name, file_type, file_size, minio_path, status, segment_count, word_count, error_message, uploaded_by, uploaded_at, processed_at}`（`uploaded_at` 来自 ORM `created_at`）。
- `SegmentRead`：`{id, knowledge_base_id, document_id, position, content, word_count, token_count, hit_count, created_at, updated_at}`；`SegmentUpdate`：`{"content": str | null}`（更新时 `word_count`/`token_count` 置为 `len(content)`）。
- 上传文档：
  - 权限依赖返回当前用户，`uploaded_by = str(user.id)`；
  - 按上传文件的 `content_type`（MIME）白名单校验：`application/pdf`、`application/msword`、`application/vnd.openxmlformats-officedocument.wordprocessingml.document`、`text/plain`、`text/markdown`、`text/html`、`text/csv`、`application/vnd.ms-excel`、`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`；不在白名单返回 `43002 "不支持的文件类型: {file_type}"`；
  - 文件上传至 MinIO（对象路径 `kb/{kb_id}/{uuid}.{ext}`），写 `documents` 表并 `knowledge_bases.document_count += 1`；MinIO 不可用时上传会抛出未处理异常（HTTP 500）；本地未启动 MinIO 时请先启动服务或跳过上传验证。
- 重试文档仅允许 `status == "failed"`；成功时清理旧分段、状态重置 `pending`、`error_message=null`、`segment_count=0`。
- 检索测试：`RetrievalTestRequest` 为 `{query: str（必填）, strategy: str = "hybrid", top_k: int = 5（1–20）, similarity_threshold: float = 0.7（0.0–1.0）}`；响应模型声明 `RetrievalTestResult[]`，字段为 `{segment_id, document_id, document_name, content, score, position}`。一期 `KnowledgeService.retrieval_test` 为 TODO 占位，直接返回 `None`，故实际响应为 `{"code": 200, "message": "success", "data": null}`（V2 仅接入 `knowledge:test` 权限校验与参数校验）。
- 示例：

```bash
curl -s -X POST http://127.0.0.1:8080/api/v1/knowledge-bases \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"name":"产品手册","description":"产品使用说明","chunk_method":"fixed","top_k":5}'

# 上传文档（需要 MinIO 可用）
curl -s -X POST http://127.0.0.1:8080/api/v1/knowledge-bases/1/documents \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -F "file=@./README.md;type=text/markdown"
```

### 7.5 工具 `/tools`（8 条）

| 方法 | 路径 | 权限 | 请求 | 成功 `data` | 主要错误 |
|---|---|---|---|---|---|
| GET | `/tools` | `tool:list` | query `page`、`page_size`、`keyword`（匹配 name/description） | `PageResult<ToolRead>` | 401/403/400 |
| GET | `/tools/{tool_id}` | `tool:list` | path `tool_id` | `ToolRead` | 44002 `工具不存在` |
| POST | `/tools` | `tool:create` | `ToolCreate` | `ToolRead`（`status="disabled"`） | 44001 `工具 '{name}' 已存在`；参数错误 |
| PUT | `/tools/{tool_id}` | `tool:update` | `ToolUpdate` | `ToolRead` | 44002 |
| POST | `/tools/{tool_id}/enable` | `tool:update` | 无请求体 | `ToolRead`（`status="enabled"`） | 44002 |
| POST | `/tools/{tool_id}/disable` | `tool:update` | 无请求体 | `ToolRead`（`status="disabled"`） | 44002 |
| DELETE | `/tools/{tool_id}` | `tool:delete` | path `tool_id` | `null`（message `删除成功`） | 44002 |
| POST | `/tools/{tool_id}/test` | `tool:test` | `ToolTestRequest` | `ToolTestResponse` | 44002；参数错误 |

- `ToolCreate`：`name`、`type` 必填；`description: str | null`；`config: dict | null`；`function_definition: {name: str, description: str, parameters: dict} | null`。
- `ToolUpdate`：`name`、`description`、`config`、`function_definition` 可选（不含 `type`）。
- `ToolRead`：`{id, name, description, type, status, config, function_definition, call_count_7d, success_rate, avg_latency, created_by}`。
- `ToolTestRequest`：`{"input": {...}}`（`input` 为必填对象）；`ToolTestResponse`：`{success: bool, output: dict | null, error: str | null, latency_ms: int}`；当前 `test_tool` 为模拟实现，返回 `success=true`、`output={"message": "测试成功", "input": <入参>}`、`latency_ms`。
- 启用/禁用对已处于目标状态的工具幂等，不报错。
- 示例：

```bash
curl -s -X POST http://127.0.0.1:8080/api/v1/tools/1/test \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"input":{"city":"北京"}}'
```

### 7.6 Agent `/agents`（10 条）

| 方法 | 路径 | 权限 | 请求 | 成功 `data` | 主要错误 |
|---|---|---|---|---|---|
| GET | `/agents` | `agent:list` | query `page`、`page_size`、`keyword`（匹配 name/description） | `PageResult<AgentRead>` | 401/403/400 |
| GET | `/agents/{agent_id}` | `agent:list` | path `agent_id` | `AgentRead` | 45001 `Agent 不存在` |
| GET | `/agents/{agent_id}/versions` | `agent:list` | path `agent_id` | `AgentVersionRead[]` | 401/403（未找到时返回空数组） |
| POST | `/agents` | `agent:create` | `AgentCreate` | `AgentRead`（`status="draft"`、`version="v0.1"`） | 参数错误 |
| PUT | `/agents/{agent_id}` | `agent:update` | `AgentUpdate` | `AgentRead` | 45001 |
| DELETE | `/agents/{agent_id}` | `agent:delete` | path `agent_id` | `null`（message `删除成功`） | 45001；级联删除 `agent_versions` |
| POST | `/agents/{agent_id}/publish` | `agent:publish` | `PublishRequest` | `AgentRead`（版本号 minor +1、`status="inactive"`，生成 `AgentVersion`） | 45001 |
| POST | `/agents/{agent_id}/rollback` | `agent:publish` | `RollbackRequest` | `AgentRead`（`config`/`version` 回退到目标版本） | 45001；45004 `版本不存在` |
| POST | `/agents/{agent_id}/start` | `agent:operate` | 无请求体 | `AgentRead`（`status="active"`） | 45001；45002 `Agent 已在运行中` |
| POST | `/agents/{agent_id}/stop` | `agent:operate` | 无请求体 | `AgentRead`（`status="inactive"`） | 45001；45003 `Agent 已停止` |

- `AgentCreate`：`name`、`type` 必填；`description: str | null`；`model_id: int | null`；`config: AgentConfigSchema | null`，其中 `AgentConfigSchema` 各字段（`model`、`prompt`、`rag`、`tools`、`advanced`）均为可选对象（`dict | null`）。
- `AgentUpdate`：`name`、`description`、`type`、`model_id`、`config` 均可选，仅非 `null` 更新。
- `AgentRead`：`{id, name, description, type, status, model_id, config, success_rate, call_count_7d, version, created_by, created_at, updated_at}`。
- `AgentVersionRead`：`{id, agent_id, version, config, changelog, is_current, published_by, published_at}`。
- `PublishRequest`：`{"changelog": ""}`；`RollbackRequest`：`{"version_id": int}`。
- 状态机：创建 `draft`；发布后重置为 `inactive`（需手动启动）；`start` 在 `active` 时返回 45002；`stop` 在 `inactive` 时返回 45003。
- 示例：

```bash
curl -s -X POST http://127.0.0.1:8080/api/v1/agents \
  -H "Authorization: Bearer <ADMIN_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{"name":"测试助手","type":"conversation","model_id":1,"config":{"model":{"temperature":0.7}}}'
```

---

## 8. 运行与验收步骤

### 8.1 环境准备

- 工作目录：仓库根目录（`d:/测试1`）。
- Python 虚拟环境：`d:/测试1/.venv`（测试环境为 Python 3.14.7、pytest 9.0.2、FastAPI 0.135.1、SQLAlchemy 2.0.48、Alembic 1.18.4、httpx 0.28.1、fakeredis 2.39.0，详见 `TEST_REPORT.md` 2.1）。
- 依赖安装（如需重建环境）：`requirements.txt`。
- 配置：确认根目录存在 `.env`（可从 `.env.example` 复制）；本地开发可使用示例占位 `JWT_SECRET_KEY` 与 `APP_ENV=dev`。
- 数据库：本地为 SQLite 文件 `./chenguang.db`（`Settings.DATABASE_URL` 固定返回 `sqlite+aiosqlite:///./chenguang.db`）；缓存使用进程内 fakeredis；MinIO 可选（未启动不影响应用启动，但文档上传不可用）。

### 8.2 本地启动

```bash
# 方式一：一键启动（调用 bootstrap_db.py 引导数据库，后台启动 8080 后端与 5173 前端）
start.bat

# 方式二：手动启动后端（在仓库根目录，使用项目虚拟环境）
d:/测试1/.venv/Scripts/python.exe -m uvicorn src.main:app --host 127.0.0.1 --port 8080 --reload
```

- 健康检查：`curl -s http://127.0.0.1:8080/health` → `{"status":"ok"}`。
- 非生产环境接口文档：`http://127.0.0.1:8080/docs`。
- 前端（`app/`，5173）不在本次后端交付范围；联调时由前端按其独立任务启动。

### 8.3 数据库初始化与存量库升级

以下命令均在仓库根目录使用虚拟环境解释器执行（`PY=.venv/Scripts/python.exe`）：

| 场景 | 命令 | 预期 |
|---|---|---|
| 一键引导（推荐，等价于 start.bat 中的步骤） | `.venv/Scripts/python.exe bootstrap_db.py` | 按「无库 / 缺 alembic_version / 正常升级 / 迁移失败」四路径自动处理（详见 IMPLEMENTATION 9.5） |
| 全新空库手工初始化 | `.venv/Scripts/python.exe init_data.py` 后 `.venv/Scripts/python.exe -m alembic stamp head` | 44 项权限、`admin`/`operator` 角色与账号、演示业务数据、`rbac_seed_version="2"`；`alembic_version=e1f2a3b4c5d6` |
| 存量库（已有 `alembic_version`，如位于 `d858feccac09`） | `.venv/Scripts/python.exe -m alembic upgrade head` 后 `.venv/Scripts/python.exe init_data.py --rbac-upgrade` | 应用 `e1f2a3b4c5d6` 迁移（`users.token_version`、`system_meta`）；执行一次性 RBAC 升级；再次执行输出 `[init] RBAC 已为 V2 版本，跳过升级` |
| 存量库（无 `alembic_version` 表，旧 `create_all` 建库） | `.venv/Scripts/python.exe -m alembic stamp d858feccac09` → `.venv/Scripts/python.exe -m alembic upgrade head` → `.venv/Scripts/python.exe init_data.py --rbac-upgrade`（或直接 `bootstrap_db.py` 自动完成） | 不直接 `stamp head`；先对齐 V1 末端再应用 V2 迁移，最后升级 RBAC 数据；存量用户/业务数据保留，自定义权限保留，6 项废弃编码被清理 |
| 仅检查/重复执行升级 | `.venv/Scripts/python.exe init_data.py --rbac-upgrade` | 首次（标记缺失）升级并写入 `"2"`；之后输出跳过，无重复数据、不复活已删除角色/账号、不恢复管理员移除的权限 |
| 结构未迁移直接升级 | 未执行迁移时运行 `--rbac-upgrade` | stderr 输出 `[错误] 数据库表结构未升级：...请先执行 alembic upgrade head`，退出码 1，不破坏已有数据 |

> **遗留说明**：本次测试隔离要求下，仓库根目录开发库 `chenguang.db` 未被测试修改（`TEST_REPORT.md` 第 6 节：114688 字节、mtime 未变化）。本地旧库需在启动前执行一次 `bootstrap_db.py`（或 `start.bat`）自动升级；有效存量库（含缺少 `alembic_version` 但结构与 V1 末端一致且存在业务数据的库）会原地迁移升级，成功后**不会**自动生成备份，建议升级前手工备份 `chenguang.db`；仅当缺少迁移版本表且无业务数据触发重建、或 `stamp`/`upgrade` 失败触发 `rebuild_from_backup()` 时，脚本才会把旧库备份为 `chenguang.db.bak_YYYYmmdd_HHMMSS`。

### 8.4 演示账号

| 账号 | 密码 | 属性 | 默认角色 | 默认权限 |
|---|---|---|---|---|
| `admin` | `123456` | `is_superuser=true`、启用、绑定 `admin` 角色 | `admin`（内置，不可删除） | 44 项全部权限（且超管特判放行） |
| `operator` | `123456` | `is_superuser=false`、启用、绑定 `operator` 角色 | `operator`（可编辑/删除） | 9 项只读权限（`user:list`、`role:list`、`permission:list`、`provider:list`、`model:list`、`prompt:list`、`knowledge:list`、`tool:list`、`agent:list`） |

### 8.5 pytest 运行与预期

```bash
cd d:/测试1
d:/测试1/.venv/Scripts/python.exe -m pytest
```

预期真实结果（来自 `TEST_REPORT.md`）：

```text
collected 490 items
================== 485 passed, 5 skipped in 68.15s (0:01:08) ==================
PYTEST_EXIT=0
```

跳过说明（非失败）：

1. `test_rbac_route_matrix.py::test_operator_behavior_per_route` 中 4 条公开路由（`GET /health`、`GET /captcha`、`POST /captcha`、`POST /auth/login`）按设计跳过（公开路由不涉及 operator 权限判定）；
2. `test_file_uploader.py::test_upload` 因未配置 MinIO 测试环境变量（`MINIO_TEST_ACCESS_KEY`、`MINIO_TEST_SECRET_KEY`、`MINIO_TEST_SOURCE_FILE` 等）或服务不可用而 `pytest.skip`。

单测示例：

```bash
d:/测试1/.venv/Scripts/python.exe -m pytest test/test_rbac_route_matrix.py
d:/测试1/.venv/Scripts/python.exe -m pytest test/test_rbac_auth.py::test_login_success_returns_bearer_token_with_full_payload
```

### 8.6 手工验收走查（AC-01~AC-14 后端部分）

以下步骤在已启动服务并完成数据库初始化/升级后执行；`<CAPTCHA_KEY>`/`<CAPTCHA_CODE>` 需通过 `GET /api/v1/captcha` 获取并识别图片。

| 验收项 | 操作 | 预期结果 |
|---|---|---|
| AC-01 | 匿名 `GET /health`、`GET /api/v1/captcha`、`POST /api/v1/captcha`、`POST /api/v1/auth/login`；匿名 `GET /api/v1/users`、`GET /api/v1/agents` 等 | 公开接口可访问（不返回 401）；其余接口 HTTP 200 + `code=401` |
| AC-02 | 分别用错误/过期验证码、不存在用户、错误密码、禁用用户、正确凭据登录 | 依次返回 `10001/10002`、`10002`、`10003`、`10004`；成功后返回 `access_token` 与 `token_type="bearer"` |
| AC-03 | `admin` 登录调用 `GET /users/me`；`operator` 登录调用 `GET /users/me` | `admin`：`is_superuser=true`、`permissions` 含全部 44 项；`operator`：9 项只读、无重复；无角色用户返回空数组 |
| AC-04 | `admin` 先用原密码改密（如 `123456` → `newpass123`），再用旧 token 请求 `/users/me`、旧密码登录、新密码登录 | 原密码错误返回 10003；新密码长度 5/33、相同、纯空白返回 400；改密成功 `data=true`；旧 token 立即 `code=401`；旧密码 10003；新密码登录成功 |
| AC-05 | `operator` 调用 `GET /agents`、`GET /users`；调用 `POST /users`、`DELETE /roles/{id}`、`POST /agents` 等写接口 | 读接口正常返回业务数据（或资源不存在类业务码，非 401/403）；写接口全部 `code=403`、`message="无操作权限"` |
| AC-06 | 使用 `is_superuser=true` 且角色无任何权限的用户（或从 admin 角色移除某项权限）访问受保护接口 | 超管仍放行；`/users/me` 返回权限表全部编码 |
| AC-07 | `admin` 通过 `PUT /users/{id}/roles` 或 `PUT /roles/{id}/permissions` 调整 `operator` 权限，`operator` 不重新登录直接再次请求 | 下一次请求立即按新权限判定（如临时授予 `user:create` 后可创建用户；移除 `user:list` 后立即 403） |
| AC-08 | 运行 `pytest test/test_rbac_route_matrix.py` 或对照本文第 5/7 章与 PRD 4.2.3 | 78 条路由全部归类为公开 4 / 登录即可 2 / 权限编码 72；无未归类路由；权限编码无通配/废弃 |
| AC-09 | 空库执行 `init_data.py` 或 `bootstrap_db.py`；存量库执行 `init_data.py --rbac-upgrade` 两次 | 44 项权限（无通配）；`admin` 44 项、`operator` 9 项；`operator/123456` 可登录；仅清理 6 项废弃编码、保留自定义权限；第二次执行无变化 |
| AC-10/AC-11 | 前端范围 | 本次后端测试与本文不覆盖，由前端按 FR-C 验收 |
| AC-12 | 检查 `src/` 无 `print`、`jwt_utils.py` 无密钥字面量；修改 `JWT_EXPIRE_MINUTES` 观察 token `exp`；设置 `APP_ENV=production` 且使用默认/空 `JWT_SECRET_KEY` 启动；生产环境中检查 `/docs`；检查运行日志 | 源码合规；有效期配置生效；生产默认/空密钥启动抛出 `ValueError`；生产 `/docs`、`/redoc`、`/openapi.json` 404；日志中无明文 token、密码、验证码 |
| AC-13 | `admin` 删除内置 `admin` 角色；删除自己；仅剩一个启用超管时删除该超管 | 均返回业务错误（400）且目标数据保留；存在其他启用超管时可删除其中一个 |
| AC-14（后端） | 运行全量 `pytest` | 485 passed，5 skipped，0 failed；原有 `test_jwt.py`、`test_password.py`、`test_async_sample.py` 等回归通过 |

> 前端 `npm run build` 与主要页面行为回归属 AC-14 前端部分，不在本次后端交付与测试范围。

### 8.7 前端与遗留说明

- **前端范围**：FR-C（权限上下文 `hasPermission`、菜单/路由/按钮权限、无权限访问页、业务 `code=401` 清 token 跳登录、`code=403` 仅提示）由 `app/` 前端实现与验收；后端已提供 `GET /users/me` 的 `is_superuser`、`roles`、`permissions` 与统一响应外层作为契约。
- **开发库升级**：`chenguang.db` 未在本次修改，需通过 `bootstrap_db.py` / `start.bat`（或 8.3 手工命令）升级；测试已确保不触碰开发库。
- **一期占位能力**：知识库检索测试、供应商连接测试、工具测试当前为占位/模拟实现；V2 只负责权限接入与错误响应统一，不改变其一期业务语义。
