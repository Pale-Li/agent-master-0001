# 认证模块实施计划书（auth-plan）

> 文档版本：V1.0　编写日期：2026-12-17　依据：`docs/prd/PROJECT_SPEC_V2.md`（FR-A1、FR-A2、FR-A4、FR-A5、FR-A6、FR-B3、FR-B6）
> 对应代码模块：`src/modules/auth/`、`src/utils/jwt_utils.py`、`src/core/config.py`、`src/core/deps.py`（登录态校验部分）
> 模块定位：在沿用一期"验证码 + 用户名密码 + JWT"登录流程的前提下，完成认证补强：配置化 JWT、改密令牌失效、登录态校验加固、日志脱敏。密码修改接口本体归属 user 模块，本模块负责其认证语义支撑。

---

## 1. 模块定位与范围

### 1.1 目标

| 编号 | 目标 | 对应需求 |
|---|---|---|
| G-A1 | 登录流程与错误码保持一期行为不变 | FR-A1, AC-02 |
| G-A2 | JWT 密钥/算法/有效期配置化，源码无密钥字面量；生产环境禁用默认密钥 | FR-A2, AC-12 |
| G-A3 | 登录态校验覆盖 token 有效性、用户存在且启用、改密后旧 token 失效 | FR-A5, AC-04 |
| G-A4 | 登录日志与调试输出不出现明文 token、密码、验证码 | FR-A6, AC-12 |
| G-A5 | 统一未登录错误 `code=401`，与前端错误处理约定对齐 | FR-B6, AC-01/AC-11 |

### 1.2 范围

- `POST /api/v1/auth/login` 登录接口（公开）。
- JWT 工具：签发与校验（配置驱动）。
- `get_current_user` 公共依赖增强。
- 配置项 `JWT_SECRET_KEY`、`JWT_ALGORITHM`、`JWT_EXPIRE_MINUTES` 与 `.env` / `.env.example` 同步设计。
- 日志安全清理。
- 为 `PUT /users/me/password` 提供改密凭据版本（`token_version`）校验语义（接口实现与数据迁移主体在 user-plan，本计划明确协同契约）。

### 1.3 非范围

- 验证码生成与校验（见 captcha-plan）。
- 修改密码接口的路由与业务实现（见 user-plan）。
- 角色权限分配、`require_permission` 具体授权逻辑（见 platform-plan / role-plan / permission-plan）。
- 刷新令牌、服务端登出黑名单、强制下线、在线会话、SSO、MFA。

### 1.4 架构约束（已确定）

- 前后端分离：前端 React PC Web；后端 FastAPI + SQLAlchemy 2.0 async + Pydantic v2。
- 认证方式：JWT（HS256）置于 `Authorization: Bearer <token>`，由 `src/core/deps.py` 公共依赖校验。
- 响应外层保持 `{code, message, data}`，业务异常 `BizException` 返回 HTTP 200。
- 密码哈希使用 bcrypt（沿用一期）。

---

## 2. 架构设计

### 2.1 模块分层与依赖

| 层级 | 文件 | 职责 |
|---|---|---|
| API | `src/modules/auth/api.py` | `POST /auth/login`，组装 Service 依赖，包装统一响应 |
| Schema | `src/modules/auth/schema.py` | `LoginRequest`、`TokenResponse`（保持一期结构） |
| Service | `src/modules/auth/service.py` | 编排验证码校验 → 用户查询 → 启用状态 → 密码校验 → 更新 `last_login` → 签发 JWT |
| 工具 | `src/utils/jwt_utils.py` | JWT 加解码、OAuth2 Bearer 提取；改为读取配置，移除密钥/算法/时长硬编码 |
| 公共依赖 | `src/core/deps.py` | `get_current_user`：解码校验、用户查询、启用校验、`tv` 与 `token_version` 比较；`OAuth2PasswordBearer(auto_error=False)`，缺少 token 统一业务 401 |
| 配置 | `src/core/config.py` | JWT 配置项与生产默认密钥校验规则 |

依赖方向：auth → captcha（验证码校验）、user（用户仓储）、utils（password/jwt）、core（配置/异常/依赖）；被依赖方不反向引用 auth 具体实现。

### 2.2 登录时序（保持一期语义）

```text
客户端 POST /api/v1/auth/login {username, password, captcha_key, captcha_code}
  → AuthService.login
    1. CaptchaService.verify_captcha(key, code)
       - 不存在/过期：业务错误（沿用一期验证码错误码）
       - 不匹配：业务错误（沿用一期验证码错误码）
       - 匹配后删除验证码 key
    2. 按 username 查询用户 → 不存在：code=10002
    3. is_active 校验 → 禁用：code=10004
    4. bcrypt 校验密码 → 错误：code=10003
    5. 更新 last_login
    6. 签发 JWT：载荷含 sub(用户 ID 字符串)、username、email、tv(用户 token_version)、exp、iat
    7. 返回 {access_token, token_type: "bearer"}
```

### 2.3 接口与权限矩阵

| 方法 | 路径 | 访问要求 | 权限编码 |
|---|---|---|---|
| POST | `/api/v1/auth/login` | 公开 | 无（不携带 token） |
| GET | `/health` | 公开（main.py 直接注册，无 `/api/v1` 前缀） | 无 |

说明：登录接口不得增加登录态或权限依赖；错误码（验证码类、10002、10003、10004）保持一期不变。

### 2.4 配置化 JWT 设计

| 配置项 | 默认值（仅本地开发） | 读取来源 | 说明 |
|---|---|---|---|
| `JWT_SECRET_KEY` | 开发占位值（不得作为生产可用值；源码中不得出现真实密钥字面量） | `Settings` / `.env` | 生产环境必须由环境变量注入强密钥 |
| `JWT_ALGORITHM` | `HS256` | `Settings` | 解码时校验算法白名单（仅配置的算法） |
| `JWT_EXPIRE_MINUTES` | `30` | `Settings` | 签发时计算 `exp`；可配置生效并通过测试验证 |

生产环境拒绝启动规则：

- 生产环境判定：`APP_ENV` 去除首尾空格并转小写后属于 `{"prod", "production"}` 视为生产环境；`dev`/`development`/`local` 等其余值（现有 `.env.example` 使用 `APP_ENV=dev`）按非生产环境处理。
- 当判定为生产环境且 `JWT_SECRET_KEY` 为空、缺失或等于开发默认值（或 `.env.example` 占位值）时，应用启动阶段抛出明确配置错误并中止启动。
- 本地/开发环境允许使用配置默认值，但启动日志可给出提醒（不打印密钥本身）。
- `.env.example` 提供占位值并注释说明生产必须替换；`.env` 同步更新本地开发值；两者均不得包含真实生产密钥；`.env` 按仓库规则不入库。

### 2.5 JWT 载荷与校验规则

| 载荷/校验项 | 规则 |
|---|---|
| `sub` | 用户 ID 字符串（强制 str，沿用一期） |
| `username`、`email` | 展示用途，不含敏感信息 |
| `iat` | 签发时间（UTC，标准 JWT 声明） |
| `exp` | `iat + JWT_EXPIRE_MINUTES`，解码时由 JWT 库校验过期 |
| `tv` | 凭据版本整数（`user.token_version` 快照），用于改密失效判定 |
| 用户存在 | `sub` 对应数据库用户必须存在 |
| 用户启用 | `is_active = true` |
| 改密失效 | `payload.tv` 必须等于用户当前 `token_version`；不等即判定为旧 token，返回 `code=401`（机制与时间精度无关，详见 2.6） |
| token 缺失/为空 | `OAuth2PasswordBearer(auto_error=False)` 后由 `get_current_user` 统一抛出业务 401（HTTP 200 + `{code:401, message, data:null}`），不得返回 FastAPI 默认 HTTP 401 `{"detail":"Not authenticated"}` |
| 失败统一行为 | 以上任一失败统一抛出 `BizException(code=401, message="未登录或 token 已过期"或等价可读提示)` |

### 2.6 改密令牌失效协同契约（与 user-plan）

1. `users` 表新增 `token_version` 字段（整数，`NOT NULL DEFAULT 0`；与平台新增 `system_meta` 表在同一次 Alembic 迁移中创建，见 platform-plan P-12；符合 PRD 5.1 允许的"凭据版本"等价机制）。
2. 登录签发 JWT 时写入载荷 `tv = user.token_version`。
3. `PUT /api/v1/users/me/password` 成功更新密码哈希时，在同一事务内执行 `token_version = token_version + 1`。
4. `get_current_user` 校验 `payload.tv == user.token_version`；缺失 `tv` 或不等即为旧 token，返回 `code=401`。
5. 确定性：该机制不受时钟精度影响；同一秒内"登录获取旧 token → 改密 → 旧 token 请求"必返回 401，"改密后用新密码重新登录 → 新 token 请求"必通过（新 token 的 `tv` 等于自增后的版本）。旧 token 的失效不依赖 JWT 有效期长短。
6. 旧密码不可再登录；新密码可正常登录并签发有效 token。
7. 测试需显式覆盖同一秒边界（连续调用，不人为 sleep）。

### 2.7 日志脱敏设计

| 位置 | 一期问题 | V2 处理 |
|---|---|---|
| `jwt_utils.py` | 打印待编码 payload 与生成后的完整 token | 删除 token 与 payload 调试打印 |
| `auth/service.py` | `logger.info(f"生成token: {token}")` 输出明文 token | 移除明文 token 日志；可改为不含 token 的审计日志（用户 ID、登录成功） |
| `deps.py` | `print` 前端传递的 token、token 校验失败时回显 token 与异常明细 | 移除 token 输出；仅记录脱敏后的失败原因（如"token 过期/无效/用户不存在"） |
| `captcha/service.py` | 打印 `stored_code` 与 `captcha.code` 明文 | 删除或仅在显式调试开关下输出（建议直接删除） |
| 全局 | 异常日志可能包含请求体密码/token | 记录异常时不打印请求体中的密码、验证码、Authorization 头 |

验收：运行登录、鉴权失败、改密等流程后检查控制台与日志文件，不出现明文 token、密码、验证码。

### 2.8 前端交互（登录，由 frontend-shell-plan 承接）

- 登录页保持一期布局与验证码刷新流程；错误码按后端 `message` 展示。
- token 保存沿用现有本地存储；收到业务 `code=401` 时清除 token 并跳 `/login`。
- 登录成功后拉取 `GET /users/me` 获取角色与权限用于前端权限控制。

---

## 3. UI 设计（静态原型）

### 3.1 原型清单

| 原型文件 | 页面 | 本模块相关变更 |
|---|---|---|
| `docs/ui/v10_login.html` | 登录页 | 延续一期登录页布局；验证码区（图片/刷新/加载态）、错误提示条、登录按钮加载与禁用态 |
| 现有 `v1`–`v9` 原型 | 受保护页面 | 无本模块新增 UI；由 frontend-shell 负责 401 跳转与权限态 |

### 3.2 登录页面设计

```text
┌──────────────────────────────────────────────┐
│              [Logo] 辰光 Agent                │
│           企业级智能Agent管理平台               │
│  ┌────────────────────────────────────────┐  │
│  │ 登录                                    │  │
│  │ 用户名  [ 请输入用户名               ]  │  │
│  │ 密码    [ 请输入密码                 ]  │  │
│  │ 验证码  [ 请输入验证码       ][ 图片 ] [⟳]│  │
│  │          点击验证码图片可刷新            │  │
│  │ [错误提示条：如"密码错误"（条件显示）]    │  │
│  │ [              登 录               ]    │  │
│  └────────────────────────────────────────┘  │
└──────────────────────────────────────────────┘
```

| 状态/交互 | 设计 |
|---|---|
| 初始加载 | 自动请求验证码；验证码区加载中显示旋转图标 |
| 验证码失败 | 显示可点击刷新占位；点击刷新重新请求 |
| 提交校验 | 用户名/密码/验证码为空时前端提示，不发请求 |
| 登录中 | 输入框与按钮禁用，按钮文案"登录中..." |
| 登录失败 | 显示后端错误提示（验证码错误/过期、用户不存在、密码错误、账号已禁用等），并刷新验证码 |
| 登录成功 | 保存 token → 拉取 `/users/me` → 进入原目标页或工作台 |
| 已登录访问 `/login` | 直接跳转工作台（保持一期） |

### 3.3 交互与视觉规范

- 沿用原型体系：主色 `#2563EB`；错误提示 `#EF4444` 浅红底提示条；输入框左侧图标（用户、锁）；按钮禁用/加载态样式统一。
- 仅 PC 布局，最小宽度 1280px；表单居中卡片最大宽度约 448px。
- 可访问性：输入框与错误文字关联；对比度 ≥ 4.5:1；键盘可完成登录。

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
    }
    class Token {
      +string sub
      +string username
      +string email
      +int tv
      +datetime iat
      +datetime exp
      +encode() string
      +verify() bool
    }
    class LoginAudit {
      +int userId
      +datetime loginAt
      +bool success
      +string reason
    }
    User "1" --> "0..*" Token : 签发(改密后旧 token 失效)
    User "1" --> "0..*" LoginAudit : 登录尝试(仅日志，不建表)
    note "Token 为无状态 JWT，不落库；LoginAudit 仅日志输出，不新增表"
```

### 4.2 物理模型（ER 图）

```mermaid
erDiagram
    USERS {
      bigint id PK
      varchar username UK "用户名"
      varchar email UK "邮箱"
      varchar hashed_password "bcrypt 哈希"
      boolean is_active "是否启用"
      boolean is_superuser "是否超管"
      datetime last_login "最后登录时间(可空)"
      int token_version "V2新增：凭据版本，非空，默认 0"
      datetime created_at
      datetime updated_at
    }
```

说明：

- 认证模块不新建表、不新建关联表；JWT 为无状态令牌，不落库；验证码数据存 Redis（见 captcha-plan）。
- 本模块依赖的存量表 `users` 增加 `token_version` 字段（由 user 模块迁移统一维护，见 4.3）。

### 4.3 迁移与兼容性

| 项 | 要求 |
|---|---|
| 迁移内容 | 为 `users` 表新增 `token_version` 字段（Integer，NOT NULL，默认 0，server_default 便于存量行回填） |
| 存量数据 | 存量用户该字段由 server_default 回填为 0；旧 token 无 `tv` 字段或 `tv` 不等于用户当前 `token_version` 一律返回 `code=401`，要求重新登录（与 platform-plan P-06、2.5/2.6 的判定一致） |
| 回滚安全 | 迁移需可重复执行（Alembic 版本管理）、对已有数据安全，不重建表、不清空数据 |
| 种子数据 | 列定义为 `INTEGER NOT NULL DEFAULT 0`；`init_data.py` 创建演示账号时无需显式赋值，由 ORM/数据库默认值填充为 0；`operator` 账号创建见 platform-plan |

---

## 5. 实施任务拆解

| 编号 | 任务 | 产出 | 依赖 |
|---|---|---|---|
| A-01 | JWT 配置项与校验设计 | `Settings` 新增项、`.env.example` 占位与注释、生产默认密钥拒启规则、算法白名单 | platform-plan P-01/P-02 |
| A-02 | JWT 工具重构设计 | `jwt_utils.py` 读取配置、移除硬编码密钥/算法/时长、清理调试打印 | A-01 |
| A-03 | 登录服务梳理 | 登录流程与错误码保持不变；移除明文 token 日志；确认验证码流程调用不变 | captcha-plan |
| A-04 | 登录态校验增强设计 | `get_current_user`：用户存在/启用/`tv` 与 `token_version` 比较；`oauth2_scheme` 设 `auto_error=False` 且缺 token 统一业务 401；清理调试打印 | A-02, user-plan U-03 |
| A-05 | 改密失效协同 | 与 user-plan 确认 `token_version` 自增事务、JWT `tv` 载荷写入、同秒边界确定性测试点 | A-04 |
| A-06 | 日志脱敏清单落地 | 检查 auth/jwt/deps/captcha 全部明文输出点并列入实现清单；补充日志检查用例 | A-02, A-03 |
| A-07 | 登录页原型修订 | `docs/ui/v10_login.html` 静态原型（实现阶段交付） | 无 |
| A-08 | 认证测试方案 | 登录成功/失败各错误码、配置生效（有效期修改后过期）、生产拒启、改密后旧 token 401、日志脱敏测试 | A-01~A-06 |

---

## 6. 测试与验收

| 验收编号 | 验证要点 |
|---|---|
| AC-01 | 匿名 `POST /auth/login` 可访问并返回登录结果或业务错误；匿名访问受保护接口（无 Authorization 头/空 token/非法 token）均返回 HTTP 200 + 业务 `code=401` 统一外层 |
| AC-02 | 验证码错误/过期、用户不存在（10002）、密码错误（10003）、账号禁用（10004）按原错误码返回；正确凭据返回 `access_token` 且 `token_type="bearer"` |
| AC-04 | 改密成功后旧 token 立即返回 `code=401`（含同一秒内登录→改密→旧 token 请求的连续场景）；旧密码登录失败；新密码登录成功并能调用受保护接口 |
| AC-11 | 前端收到业务 401 清除 token 并跳转 `/login`（联调验证） |
| AC-12 | 源码无 JWT 密钥字面量；修改 `JWT_EXPIRE_MINUTES` 后签发 token 有效期随之变化；`APP_ENV=production` 且使用默认/空密钥时应用启动失败；日志/控制台无明文 token、密码、验证码 |

认证专项用例：

1. 连续多次错误密码与不存在用户：均返回既定错误码，验证码被消耗需重新获取。
2. token 过期：返回业务 401。
3. token 被篡改/签名错误/算法不匹配：返回业务 401。
4. 用户被禁用后使用既有 token：返回业务 401。
5. 用户不存在（数据库删除）后使用既有 token：返回业务 401。
6. 配置化验证：有效期内正常、过期后 401；`JWT_ALGORITHM` 配置读取生效。
7. 日志审计：抓取完整登录与鉴权失败日志，检索 token/密码/验证码明文均为 0 命中。
8. 匿名访问（不带 `Authorization` 头）受保护接口：HTTP 状态 200、响应体 `{code:401, message, data:null}`，不出现 `{"detail":"Not authenticated"}`。
9. 改密失效：同一秒内连续执行登录（token A）→ 改密 → 用 token A 请求返回 401 → 用新密码登录（token B）请求返回 200；再改密一次后 token B 失效。
10. 用户被禁用/不存在后 token 校验返回业务 401（HTTP 200 外层）。

---

## 7. 风险与注意事项

| 风险 | 缓解 |
|---|---|
| 配置项缺失导致既有环境启动失败 | 提供合理开发默认值；仅生产环境对默认密钥拒绝启动；`.env.example` 与文档同步说明 |
| 改密后旧 token 失效 | 采用 `token_version` 凭据版本机制，与时间精度无关；测试覆盖同秒连续场景 |
| 缺少 Authorization 头返回默认 HTTP 401 | `oauth2_scheme(auto_error=False)` + 统一业务 401 抛出；测试覆盖无头/空 token 场景 |
| 清理 `print` 时误删有用诊断信息 | 用脱敏后的结构化日志替代（用户 ID、结果、原因类别），不记录凭据 |
| 修改 JWT 载荷影响一期前端 | 保持 `sub` 为字符串及既有字段；新增逻辑不改变登录响应结构 |
| 验证码流程与登录强耦合 | 保持沿用 captcha 模块接口，仅移除明文日志，不改动错误码 |

---

## 8. 交付物清单

- 本次交付为计划文档，不包含实现代码或原型 HTML 文件
- 本文档：`docs/design/plans/auth-plan.md`
- 关联文档：`captcha-plan.md`、`user-plan.md`（改密接口与迁移）、`platform-plan.md`、`frontend-shell-plan.md`
- 实现阶段（非本次）：配置项、JWT 工具、登录态校验、日志脱敏、登录页静态原型修订、认证自动化测试
