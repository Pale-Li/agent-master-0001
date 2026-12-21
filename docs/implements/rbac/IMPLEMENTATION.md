# RBAC V2 后端实现说明（IMPLEMENTATION）

| 项目 | 内容 |
|---|---|
| 需求基线 | [`docs/prd/PROJECT_SPEC_V2.md`](../../prd/PROJECT_SPEC_V2.md) |
| 设计依据 | [`platform-plan.md`](../../design/plans/platform-plan.md)、[`auth-plan.md`](../../design/plans/auth-plan.md)、[`user-plan.md`](../../design/plans/user-plan.md)、[`role-plan.md`](../../design/plans/role-plan.md)、[`permission-plan.md`](../../design/plans/permission-plan.md)、[`DATABASE_DESIGN.md`](../../design/db/DATABASE_DESIGN.md) |
| 代码基线 | 仓库当前 `src/`、`init_data.py`、`bootstrap_db.py`、`alembic/`、`.env.example`、`test/`（本文所有接口、字段、错误码、配置均以实际代码为准） |
| 测试结果 | [`TEST_REPORT.md`](./TEST_REPORT.md)：485 passed, 5 skipped, 0 failed, 68.15s |
| 相关文档 | [`README.md`](./README.md)（索引与概览）、[`API.md`](./API.md)（接口与验收指引） |

---

## 1. 总体说明

V2 RBAC 后端围绕两条主线实现：

1. **认证补强**：JWT 配置化与生产环境安全校验、登录态实时查库与凭据版本（`tv` / `token_version`）、`/users/me` 角色权限信息、修改密码后旧 token 立即失效、日志脱敏、统一错误响应。
2. **功能权限授权**：44 项 `资源:操作` 权限编码集中定义（单一事实来源），通过 `require_permission(code)` 显式依赖注入覆盖全部受保护接口；`is_superuser` 特判放行；普通用户按角色权限并集精确匹配；权限变更实时生效；RBAC 自身管理保护；种子与存量库一次性幂等升级。

实现严格保持一期接口路径、请求结构与响应外层 `{code, message, data}` 兼容；新增仅限 `PUT /api/v1/users/me/password` 与 `/users/me` 向后兼容字段扩展，以及依赖注入层面的权限声明。

---

## 2. 架构分层与模块职责

### 2.1 目录与职责

| 层次 | 文件/目录 | 职责 | V2 要点 |
|---|---|---|---|
| 应用入口 | `src/main.py` | `create_app()` 工厂、`lifespan`、CORS、路由注册、异常处理器注册、模块级 `app` 与 `/health` | 启动校验 JWT 配置；生产环境关闭文档路由；注册 11 个模块路由器到 `/api/v1` 与根路径 `/health` |
| 配置 | `src/core/config.py` | `Settings`（pydantic-settings）+ `get_settings()`（`lru_cache` 单例） | 新增 `JWT_SECRET_KEY` / `JWT_ALGORITHM` / `JWT_EXPIRE_MINUTES`；`is_production`、`validate_jwt_settings()` |
| 权限常量 | `src/core/permissions.py` | `PermissionCode`、`PermissionDef`、`PERMISSION_CATALOG`、`ALL_PERMISSION_CODES`、`OPERATOR_PERMISSION_CODES`、`DEPRECATED_PERMISSION_CODES`、`ALLOWED_PERMISSION_ACTIONS`、`ROLE_CODE_ADMIN`、`ROLE_CODE_OPERATOR`、`validate_permission_code()`、`collect_permission_codes()` | V2 新增，权限定义单一事实来源 |
| 公共依赖 | `src/core/deps.py` | `get_current_user`、`require_permission` 依赖工厂、`PageParams` | 登录态校验链与权限判定核心；`__permission_code__` 内省属性 |
| 异常与处理器 | `src/core/exceptions.py` | `BizException`、错误码常量、`register_exception_handlers()` | 统一 HTTP 200 + `{code, message, data}`；参数校验中文格式化；Starlette 401/403 兜底 |
| 基础封装 | `src/core/base_schema.py`、`base_model.py`、`base_repository.py` | `ResponseSchema[T]`、`PageResult[T]`、ORM 基类与分页查询 | 保持一期约定 |
| 日志 | `src/core/logger.py`、`src/middlewares/logging.py` | loguru 配置、请求耗时日志中间件 | 只记录方法/路径/状态/耗时，不打印头与请求体 |
| JWT 工具 | `src/utils/jwt_utils.py` | `oauth2_scheme`、`encode_jwt`、`verify_jwt`、`JwtVerifyError` | 密钥/算法/有效期全部来自配置；不输出 token/payload |
| 密码工具 | `src/utils/password_utils.py` | bcrypt `hash_password` / `verify_password`、`MAX_PASSWORD_BYTES`、`is_password_too_long` | V2 新增 bcrypt 72 字节与不可 UTF-8 编码字符边界保护：哈希超限/非法字符抛可读 `ValueError`，校验超限/异常安全返回 `False` |
| 数据库基础设施 | `src/infra/database.py` | 异步引擎、会话工厂、`get_db`、SQLite 外键连接事件 | 新增 `enable_sqlite_foreign_keys()`，SQLite 每连接执行 `PRAGMA foreign_keys=ON` |
| 缓存/对象存储 | `src/infra/redis_cache.py`、`minio_client.py` | fakeredis（`get_redis_client`）、MinIO 客户端 | 验证码存 `captcha:{uuid}`，TTL 300 秒；MinIO 启动失败不阻塞 |
| 系统元数据 | `src/modules/system_meta/model.py` | `SystemMeta` ORM（`key` 主键、`value`、时间戳） | V2 新增，存 `rbac_seed_version` |
| 认证模块 | `src/modules/auth/{api,schema,service}.py` | `POST /auth/login` | 登录载荷新增 `tv`；移除明文 token 日志 |
| 验证码模块 | `src/modules/captcha/{api,schema,service}.py` | `GET/POST /captcha` | 保持公开；移除明文验证码调试输出 |
| 用户模块 | `src/modules/user/{api,schema,service,repository,model}.py` | 当前用户、改密、用户 CRUD、角色分配、删除保护 | `/users/me` 聚合权限；`/users/me/password` 新增；`users.token_version`；权限依赖接入 |
| 角色模块 | `src/modules/role/{api,schema,service,repository,model}.py` | 角色 CRUD、权限分配 | 权限依赖接入；`admin` 不可删；更新接口仅允许 name/description |
| 权限模块 | `src/modules/permission/{api,schema,service,repository,model}.py` | 权限 CRUD | 权限依赖接入；创建时编码规范校验（`code=400`） |
| 业务模块 | `src/modules/{provider,model,prompt,knowledge,tool,agent}/` | 六类业务接口 | 全部路由接入 `require_permission`；业务逻辑保持一期行为 |
| 引导与种子 | `init_data.py`、`bootstrap_db.py`、`alembic/` | 初始化、存量升级、结构迁移、本地引导 | V2 权限/角色/账号种子、闸门升级、四路径引导 |

### 2.2 分层约定与请求链路

```text
HTTP 请求
  → CORSMiddleware → LoggingMiddleware（仅记录 method/path/status/耗时）
  → FastAPI 路由（/api/v1 前缀；/health 除外）
      → 依赖解析（先于请求体校验执行）：
          Depends(get_db)                    —— 每请求一个 AsyncSession，响应后 commit / 异常 rollback
          Depends(require_permission(CODE))  —— 内部依赖 get_current_user
              → oauth2_scheme(auto_error=False) 提取 Bearer token
              → verify_jwt（配置密钥与算法）
              → 查库 User + selectinload(Role) + selectinload(Permission)
              → 校验存在、is_active、tv == token_version
              → is_superuser 放行，否则角色权限并集精确匹配 CODE
      → api 函数：调用 service，包装 ResponseSchema / PageResult
      → service：业务规则，失败抛 BizException(code, message)
      → repository：SQLAlchemy 查询/分页/批量查询
      → ORM model / 数据库（SQLite + aiosqlite；外键级联已启用）
  → 异常由全局处理器转为统一外层：
      BizException                → HTTP 200 + {code, message, data: null}
      RequestValidationError      → HTTP 200 + {code: 400, message: 中文提示, data: null}
      Starlette HTTPException     → 401/403 → HTTP 200 + code 401/403；其余保持原 HTTP 状态码 + 统一外层
      Exception                   → HTTP 500 + {code: 500, message: "服务器内部错误", data: null}
```

模块职责分工：

- **api**：声明路径、请求/响应 Schema、权限依赖；不写业务规则。
- **service**：业务校验与编排，抛出 `BizException`；权限查询、删除保护、改密、权限分配覆盖语义在此层。
- **repository**：数据访问与分页搜索；`UserRepository.count_active_superusers` 用于删除超管保护。
- **model**：SQLAlchemy 2.0 类型化 ORM；`User.token_version`、`SystemMeta` 为 V2 新增。
- **schema**：Pydantic v2 请求/响应模型与响应外层；`RoleUpdate` / `PermissionUpdate` 不含 `code`。
- **公共能力下沉 `core/`**：权限编码常量与校验、登录用户与权限依赖、统一异常与响应外层的格式化逻辑集中在 `src/core/`，业务模块只引用 `PermissionCode` 常量，不在路由中散落魔法字符串。

### 2.3 应用工厂与启动行为（`src/main.py`）

- `create_app()`：
  - 读取 `get_settings()` 并调用 `settings.validate_jwt_settings()`（生产环境密钥不合格时抛出 `ValueError`，拒绝启动）；
  - 生产环境（`is_production`）将 `docs_url`、`redoc_url`、`openapi_url` 全部置为 `None`；非生产环境保持 `/docs`、`/redoc`、`/openapi.json`；
  - 注册 `LoggingMiddleware`、`CORSMiddleware`（`allow_origins=["http://localhost:3000","http://localhost:5173"]`，`allow_credentials=True`，方法与头全部允许）；
  - 注册 `register_exception_handlers(app)`；
  - 依次注册 `user`、`captcha`、`auth`、`permission`、`role`、`provider`、`model`、`prompt`、`knowledge`、`tool`、`agent` 共 11 个路由器，统一前缀 `/api/v1`；
  - 在工厂内部注册根路径 `GET /health`，返回裸 JSON `{"status": "ok"}`。
- `lifespan`：`setup_logger()` → `settings.validate_jwt_settings()` → 记录启动日志（APP_NAME、APP_ENV，不输出密钥）→ 尝试 `ensure_bucket_exists()`（失败仅记录错误日志，不阻塞启动）→ 关闭时 `engine.dispose()`。
- 模块级 `app = create_app()`；`/health` 定义在 `create_app()` 内部，因此单独调用 `create_app()` 得到的实例与模块级 `src.main:app` 均包含 `GET /health`。

---

## 3. 权限常量与编码规范

### 3.1 权限枚举 `PermissionCode` 与 `PERMISSION_CATALOG`（44 项）

`src/core/permissions.py` 定义 `PermissionCode(StrEnum)` 与 `PermissionDef`（`code: PermissionCode`、`name: str`、`description: str = ""`，只读属性 `resource`（冒号前）、`action`（冒号后））。`PERMISSION_CATALOG: tuple[PermissionDef, ...]` 按 PRD FR-B4 顺序列出 44 项：

| # | 模块 | 权限编码 | 枚举成员 | 名称 | 描述 |
|---:|---|---|---|---|---|
| 1 | 用户 | `user:list` | `USER_LIST` | 查看用户 | 查看用户列表与详情 |
| 2 | 用户 | `user:create` | `USER_CREATE` | 创建用户 | 创建平台用户 |
| 3 | 用户 | `user:assign` | `USER_ASSIGN` | 分配用户角色 | 为用户分配或调整角色 |
| 4 | 用户 | `user:delete` | `USER_DELETE` | 删除用户 | 删除平台用户 |
| 5 | 角色 | `role:list` | `ROLE_LIST` | 查看角色 | 查看角色列表与详情 |
| 6 | 角色 | `role:create` | `ROLE_CREATE` | 创建角色 | 创建自定义角色 |
| 7 | 角色 | `role:update` | `ROLE_UPDATE` | 修改角色 | 修改角色名称与描述 |
| 8 | 角色 | `role:delete` | `ROLE_DELETE` | 删除角色 | 删除非内置角色 |
| 9 | 角色 | `role:assign` | `ROLE_ASSIGN` | 分配角色权限 | 为角色分配权限 |
| 10 | 权限 | `permission:list` | `PERMISSION_LIST` | 查看权限 | 查看权限列表与详情 |
| 11 | 权限 | `permission:create` | `PERMISSION_CREATE` | 创建权限 | 创建权限项 |
| 12 | 权限 | `permission:update` | `PERMISSION_UPDATE` | 修改权限 | 修改权限名称与描述 |
| 13 | 权限 | `permission:delete` | `PERMISSION_DELETE` | 删除权限 | 删除权限项 |
| 14 | 供应商 | `provider:list` | `PROVIDER_LIST` | 查看供应商 | 查看模型供应商列表与详情 |
| 15 | 供应商 | `provider:create` | `PROVIDER_CREATE` | 创建供应商 | 接入模型供应商 |
| 16 | 供应商 | `provider:update` | `PROVIDER_UPDATE` | 修改供应商 | 修改供应商配置 |
| 17 | 供应商 | `provider:delete` | `PROVIDER_DELETE` | 删除供应商 | 删除模型供应商 |
| 18 | 供应商 | `provider:test` | `PROVIDER_TEST` | 测试供应商连接 | 测试供应商连接可用性 |
| 19 | 模型 | `model:list` | `MODEL_LIST` | 查看模型 | 查看模型列表与详情 |
| 20 | 模型 | `model:create` | `MODEL_CREATE` | 添加模型 | 添加模型 |
| 21 | 模型 | `model:update` | `MODEL_UPDATE` | 修改模型 | 修改模型配置 |
| 22 | 模型 | `model:delete` | `MODEL_DELETE` | 删除模型 | 删除模型 |
| 23 | Prompt | `prompt:list` | `PROMPT_LIST` | 查看 Prompt | 查看 Prompt 列表、详情与版本 |
| 24 | Prompt | `prompt:create` | `PROMPT_CREATE` | 创建 Prompt | 创建 Prompt |
| 25 | Prompt | `prompt:update` | `PROMPT_UPDATE` | 修改 Prompt | 修改 Prompt |
| 26 | Prompt | `prompt:delete` | `PROMPT_DELETE` | 删除 Prompt | 删除 Prompt |
| 27 | Prompt | `prompt:publish` | `PROMPT_PUBLISH` | 发布/回滚 Prompt 版本 | 发布或回滚 Prompt 版本 |
| 28 | 知识库 | `knowledge:list` | `KNOWLEDGE_LIST` | 查看知识库/文档/分段 | 查看知识库、文档与分段 |
| 29 | 知识库 | `knowledge:create` | `KNOWLEDGE_CREATE` | 创建知识库 | 创建知识库 |
| 30 | 知识库 | `knowledge:update` | `KNOWLEDGE_UPDATE` | 修改知识库/配置/分段 | 修改知识库、配置或分段 |
| 31 | 知识库 | `knowledge:delete` | `KNOWLEDGE_DELETE` | 删除知识库/文档/分段 | 删除知识库、文档或分段 |
| 32 | 知识库 | `knowledge:upload` | `KNOWLEDGE_UPLOAD` | 上传文档/重试处理 | 上传文档或重试文档处理 |
| 33 | 知识库 | `knowledge:test` | `KNOWLEDGE_TEST` | 检索测试 | 执行知识库检索测试 |
| 34 | 工具 | `tool:list` | `TOOL_LIST` | 查看工具 | 查看工具列表与详情 |
| 35 | 工具 | `tool:create` | `TOOL_CREATE` | 注册工具 | 注册工具 |
| 36 | 工具 | `tool:update` | `TOOL_UPDATE` | 修改/启用/禁用工具 | 修改、启用或禁用工具 |
| 37 | 工具 | `tool:delete` | `TOOL_DELETE` | 删除工具 | 删除工具 |
| 38 | 工具 | `tool:test` | `TOOL_TEST` | 测试工具 | 测试工具执行 |
| 39 | Agent | `agent:list` | `AGENT_LIST` | 查看 Agent | 查看 Agent 列表、详情与版本 |
| 40 | Agent | `agent:create` | `AGENT_CREATE` | 创建 Agent | 创建 Agent |
| 41 | Agent | `agent:update` | `AGENT_UPDATE` | 修改 Agent | 修改 Agent |
| 42 | Agent | `agent:delete` | `AGENT_DELETE` | 删除 Agent | 删除 Agent |
| 43 | Agent | `agent:publish` | `AGENT_PUBLISH` | 发布/回滚 Agent 版本 | 发布或回滚 Agent 版本 |
| 44 | Agent | `agent:operate` | `AGENT_OPERATE` | 启动/停止 Agent | 启动或停止 Agent |

### 3.2 集合常量与默认角色

| 常量 | 类型 | 内容 | 用途 |
|---|---|---|---|
| `ALL_PERMISSION_CODES` | `frozenset[PermissionCode]` | `PERMISSION_CATALOG` 中全部 44 项 | 清单校验、测试比对 |
| `OPERATOR_PERMISSION_CODES` | `frozenset[PermissionCode]` | 9 项只读：`user:list`、`role:list`、`permission:list`、`provider:list`、`model:list`、`prompt:list`、`knowledge:list`、`tool:list`、`agent:list` | `operator` 默认权限（种子/升级） |
| `DEPRECATED_PERMISSION_CODES` | `frozenset[str]` | 仅 6 项：`user:update`、`agent:*`、`model:*`、`prompt:*`、`knowledge:*`、`tool:*` | V2 升级清理白名单（绝不按“不在清单内”删除） |
| `ALLOWED_PERMISSION_ACTIONS` | `frozenset[str]` | `list`、`create`、`update`、`delete`、`assign`、`publish`、`operate`、`upload`、`test` | 编码操作动词校验 |
| `ROLE_CODE_ADMIN` | `str` | `"admin"` | 内置管理员角色编码（删除保护） |
| `ROLE_CODE_OPERATOR` | `str` | `"operator"` | 默认运营角色编码（种子/升级） |

默认角色（与 PRD 3.2 一致）：`admin` 初始拥有 44 项权限且不可删除；`operator` 初始拥有 9 项只读权限，可由管理员调整或删除（不被服务层保护）；自定义角色创建时无权限。

### 3.3 `validate_permission_code(code)` 规则与中文错误

校验按以下顺序执行，失败抛出 `ValueError`（`PermissionService.create_permission` 捕获后转为 `BizException(code=400, message=str(exc))`；`require_permission` 在构造依赖时先调用 `validate_permission_code` 校验格式，再校验编码必须属于 `ALL_PERMISSION_CODES` 44 项清单，格式合法但清单外的编码会立即抛出 `ValueError`）：

| 顺序 | 规则 | 失败消息（原文） |
|---:|---|---|
| 1 | 必须是 `str` | `权限编码必须为字符串` |
| 2 | 不能为空字符串 | `权限编码不能为空` |
| 3 | 首尾不能含空白（`code == code.strip()`） | `权限编码首尾不能包含空白字符` |
| 4 | 禁止 `*` 通配符 | `权限编码不能包含通配符 *` |
| 5 | 恰好包含一个冒号（`code.count(":") == 1`） | `权限编码必须恰好包含一个冒号，格式应为 资源:操作` |
| 6 | 冒号前后资源与操作均非空 | `权限编码的资源和操作部分均不能为空` |
| 7 | 资源匹配 `^[a-z][a-z0-9_]*$`（小写字母开头，仅小写字母/数字/下划线） | `权限编码资源部分格式不正确：必须以小写字母开头，仅包含小写字母、数字或下划线` |
| 8 | 操作属于 9 个统一动词 | `权限编码操作部分不合法：操作必须为 list/create/update/delete/assign/publish/operate/upload/test 之一` |

说明：第 3 条先于冒号检查，因此带首尾空格的编码返回“首尾不能包含空白字符”；多冒号返回“恰好包含一个冒号”；`:list` 或 `user:` 返回“资源和操作部分均不能为空”。权限编码全局唯一（`permissions.code` 唯一约束 + 服务层重复检查 `code=30001`），创建后不可修改（`PermissionUpdate` 仅含 `name`、`description`）。

### 3.4 `collect_permission_codes(roles)` 并集纯函数

- 签名：`collect_permission_codes(roles: Iterable[Any]) -> list[str]`。
- 输入兼容：
  - ORM `Role` 对象序列（读取 `role.permissions`，再读取每个权限的 `code` 或 `permission` 本身）；
  - 直接传入权限编码字符串/`StrEnum` 的可迭代对象（当元素无 `permissions` 属性时视为单个编码）。
- 处理：`StrEnum` 取 `.value`，其他转 `str`；跳过 `None` 与空串；使用集合去重；返回 `sorted(codes)`（字典序稳定输出）。
- 复用点：
  - `require_permission` 的判定：`set(collect_permission_codes(current_user.roles))` 后精确匹配；
  - `UserService.get_me`：普通用户返回 `collect_permission_codes(user.roles or [])`；`is_superuser=true` 时改为查询 `permissions.code` 全表并排序去重（种子基线恰为 44 项，管理员新增自定义权限后随之增加）。

### 3.5 单一事实来源

| 消费方 | 引用方式 |
|---|---|
| 全部受保护路由 | `Depends(require_permission(PermissionCode.XXX))`，不写裸字符串 |
| `init_data.py` | 从 `src.core.permissions` 导入 `PERMISSION_CATALOG`、`OPERATOR_PERMISSION_CODES`、`DEPRECATED_PERMISSION_CODES`、`ROLE_CODE_ADMIN`、`ROLE_CODE_OPERATOR` |
| `/users/me` 与授权判定 | 共用 `collect_permission_codes` |
| 自动化测试 | `test/rbac_constants.py` 独立维护 PRD 基线副本（不引用业务常量，避免“自己验证自己”），由 `test_rbac_route_matrix.py` 与代码/数据库逐项比对 |

---

## 4. 授权判定流程

### 4.1 `get_current_user`（`src/core/deps.py`）

依赖签名：`get_current_user(token: str | None = Depends(oauth2_scheme), db: AsyncSession = Depends(get_db)) -> User`。

`src/utils/jwt_utils.py` 中的 `oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login", auto_error=False)`：缺少 `Authorization` 头、非 Bearer 格式或空 token 时不抛 FastAPI 默认 HTTP 401，而是得到 `None`（或由框架按头格式处理为空），统一交给 `get_current_user` 抛出业务 401。

校验链（任一失败均抛出 `BizException(code=401, message="未登录或 token 已过期")`）：

1. `token` 为空或去除空白后为空 → 401。
2. `verify_jwt(token.strip())`：
   - 仅使用 `settings.JWT_ALGORITHM` 单算法解码，密钥为 `settings.JWT_SECRET_KEY`；
   - `ExpiredSignatureError` → `JwtVerifyError("token 已过期")`；`InvalidAlgorithmError` → `JwtVerifyError("token 算法不合法")`；`InvalidTokenError` → `JwtVerifyError("非法 token")`；其他异常 → `JwtVerifyError("token 校验失败")`；
   - 该层异常被捕获后统一转为 401，日志仅记录 `token 校验失败：<异常类名>`（如 `ExpiredSignatureError`），不输出 token 或载荷。
3. 载荷解析：`sub` 必须存在且可转为 `int`；`tv = payload.get("tv")`；缺失/非法 `sub` 同样归入 401。
4. 实时查库：
   ```python
   select(User)
     .options(selectinload(User.roles).selectinload(Role.permissions))
     .where(User.id == user_id)
   ```
   - 用户不存在或 `is_active` 为假 → 401（因此禁用/删除用户后旧 token 立即失效）。
5. 凭据版本校验：`tv` 必须是 `int` 且不能是 `bool`（`isinstance(tv, int) and not isinstance(tv, bool)`），并且等于 `user.token_version`；`tv` 缺失、字符串/浮点/布尔、或版本不一致一律视为旧 token → 401。
6. 返回 `User` 对象（已预加载 `roles` 与每个角色的 `permissions`）。

`tv` / `token_version` 机制与时间精度无关：改密时版本号自增，旧 token 的 `tv` 必不相等，即使在同一秒内签发也确定失效。

### 4.2 `require_permission` 依赖工厂

```python
def require_permission(code: str | PermissionCode) -> Callable[..., Any]:
    permission_code = str(code.value) if isinstance(code, PermissionCode) else str(code)
    validate_permission_code(permission_code)          # 构造期即校验格式，非法声明在导入/注册路由时报错
    catalog_codes = {str(code_item.value) for code_item in ALL_PERMISSION_CODES}
    if permission_code not in catalog_codes:           # 编码必须属于 44 项权限清单（V2 单一事实来源）
        raise ValueError(f"权限编码不在 V2 权限清单中：{permission_code}")

    async def permission_checker(current_user: User = Depends(get_current_user)) -> User:
        if current_user.is_superuser:
            return current_user
        user_codes = set(collect_permission_codes(current_user.roles))
        if permission_code not in user_codes:
            raise BizException(code=403, message="无操作权限")
        return current_user

    setattr(permission_checker, "__permission_code__", permission_code)
    return permission_checker
```

判定规则（与 PRD FR-B2 一致）：

| 顺序 | 条件 | 结果 |
|---:|---|---|
| 1 | 未登录 / token 无效 / 过期 / 用户不存在或禁用 / 旧 token（`tv` 不一致或类型非法） | `code=401`，`message="未登录或 token 已过期"` |
| 2 | `is_superuser == True` | 放行（不要求拥有任何权限编码） |
| 3 | 用户所有角色权限编码并集（去重）包含该接口声明的权限编码（完整编码精确匹配，不做通配） | 放行 |
| 4 | 其他 | `code=403`，`message="无操作权限"` |

关键性质：

- **显式依赖注入**：每个受保护路由声明 `current_user: User = Depends(require_permission(PermissionCode.XXX))`；依赖返回值即当前 `User`，可同时用于业务（如知识库上传的 `uploaded_by = str(user.id)`）。
- **同一请求依赖缓存**：若路由同时依赖 `get_current_user` 与 `require_permission`，FastAPI 依赖缓存保证 `get_current_user` 只执行一次。
- **实时生效**：`get_current_user` 每次请求都从数据库加载用户、角色与权限，不做进程内缓存；管理员调整用户角色或角色权限后，该用户已签发的 token 在下一次请求即按最新权限判定，无需重新登录（AC-07）。
- **内省标记**：返回函数带 `__permission_code__` 字符串属性，供 `test/test_rbac_route_matrix.py` 递归遍历 `route.dependant` 校验接口权限矩阵（AC-08）。
- **异常隔离**：`require_permission` 内部只抛 `BizException`，由全局处理器转为 HTTP 200 + `{code: 401/403, message, data: null}`。
- **默认拒绝治理**：所有路由必须在权限矩阵中显式归类（公开 / 登录即可 / 权限编码）；路由矩阵测试遍历 `app.routes` 强制检查未归类路由与声明了清单外编码的路由。

---

## 5. 接口权限矩阵

### 5.1 总览

全部 78 条路由（含 `/health`，不含 FastAPI 内置文档路由 `/docs`、`/redoc`、`/openapi.json`，对应 `test/rbac_constants.py:ROUTE_MATRIX` 的 78 项）分类统计：

| 分类 | 数量 | 说明 |
|---|---:|---|
| 公开 | 4 | `GET /health`、`GET /api/v1/captcha`、`POST /api/v1/captcha`、`POST /api/v1/auth/login`；无鉴权依赖 |
| 登录即可 | 2 | `GET /api/v1/users/me`、`PUT /api/v1/users/me/password`；仅 `Depends(get_current_user)` |
| 权限编码 | 72 | `Depends(require_permission(PermissionCode.XXX))` |
| **合计** | **78** | 72 条权限路由覆盖全部 44 项权限编码 |

> 表中除 `/health` 外均省略前缀 `/api/v1`；“实现方式”列给出所在文件、路由函数与声明的权限依赖常量。

### 5.2 认证 / 验证码 / 用户（13 条，含 `/health`）

| 方法 | 路径 | 访问要求 | 实现方式 |
|---|---|---|---|
| POST | `/auth/login` | 公开 | `auth/api.py:login`（无鉴权依赖） |
| GET | `/captcha` | 公开 | `captcha/api.py:get_captcha`（无鉴权依赖） |
| POST | `/captcha` | 公开 | `captcha/api.py:verify_captcha`（无鉴权依赖） |
| GET | `/health` | 公开 | `main.py:health_check`（无鉴权依赖，返回裸 JSON） |
| GET | `/users/me` | 登录即可 | `user/api.py:read_current_user` → `Depends(get_current_user)` |
| PUT | `/users/me/password` | 登录即可 | `user/api.py:change_current_user_password` → `Depends(get_current_user)` |
| GET | `/users/search` | `user:list` | `user/api.py:list_search_results` → `require_permission(PermissionCode.USER_LIST)` |
| GET | `/users` | `user:list` | `user/api.py:list_users` → `require_permission(PermissionCode.USER_LIST)` |
| GET | `/users/{user_id}` | `user:list` | `user/api.py:get_user` → `require_permission(PermissionCode.USER_LIST)` |
| GET | `/users/{user_id}/roles` | `user:list` | `user/api.py:get_user_roles_list` → `require_permission(PermissionCode.USER_LIST)` |
| POST | `/users` | `user:create` | `user/api.py:create_user` → `require_permission(PermissionCode.USER_CREATE)` |
| PUT | `/users/{user_id}/roles` | `user:assign` | `user/api.py:user_assign_roles` → `require_permission(PermissionCode.USER_ASSIGN)` |
| DELETE | `/users/{user_id}` | `user:delete` | `user/api.py:delete_user` → `require_permission(PermissionCode.USER_DELETE)` |

### 5.3 角色（7 条）

| 方法 | 路径 | 访问要求 | 实现方式 |
|---|---|---|---|
| GET | `/roles/search` | `role:list` | `role/api.py:list_search_results` → `require_permission(PermissionCode.ROLE_LIST)` |
| GET | `/roles/` | `role:list` | `role/api.py:get_roles` → `require_permission(PermissionCode.ROLE_LIST)` |
| GET | `/roles/{role_id}` | `role:list` | `role/api.py:get_role` → `require_permission(PermissionCode.ROLE_LIST)` |
| POST | `/roles` | `role:create` | `role/api.py:create_role` → `require_permission(PermissionCode.ROLE_CREATE)` |
| PUT | `/roles/{role_id}` | `role:update` | `role/api.py:update_role` → `require_permission(PermissionCode.ROLE_UPDATE)` |
| DELETE | `/roles/{role_id}` | `role:delete` | `role/api.py:delete_role` → `require_permission(PermissionCode.ROLE_DELETE)` |
| PUT | `/roles/{role_id}/permissions` | `role:assign` | `role/api.py:update_role_permissions` → `require_permission(PermissionCode.ROLE_ASSIGN)` |

### 5.4 权限（6 条）

| 方法 | 路径 | 访问要求 | 实现方式 |
|---|---|---|---|
| GET | `/permissions/` | `permission:list` | `permission/api.py:list_permissions` → `require_permission(PermissionCode.PERMISSION_LIST)` |
| GET | `/permissions/search` | `permission:list` | `permission/api.py:list_search_results` → `require_permission(PermissionCode.PERMISSION_LIST)` |
| GET | `/permissions/{permission_id}` | `permission:list` | `permission/api.py:get_permission` → `require_permission(PermissionCode.PERMISSION_LIST)` |
| POST | `/permissions` | `permission:create` | `permission/api.py:create_permission` → `require_permission(PermissionCode.PERMISSION_CREATE)` |
| PUT | `/permissions/{permission_id}` | `permission:update` | `permission/api.py:update_permission` → `require_permission(PermissionCode.PERMISSION_UPDATE)` |
| DELETE | `/permissions/{permission_id}` | `permission:delete` | `permission/api.py:delete_permission` → `require_permission(PermissionCode.PERMISSION_DELETE)` |

### 5.5 模型供应商（6 条）

| 方法 | 路径 | 访问要求 | 实现方式 |
|---|---|---|---|
| GET | `/providers` | `provider:list` | `provider/api.py:list_providers` → `require_permission(PermissionCode.PROVIDER_LIST)` |
| GET | `/providers/{provider_id}` | `provider:list` | `provider/api.py:get_provider` → `require_permission(PermissionCode.PROVIDER_LIST)` |
| POST | `/providers` | `provider:create` | `provider/api.py:create_provider` → `require_permission(PermissionCode.PROVIDER_CREATE)` |
| PUT | `/providers/{provider_id}` | `provider:update` | `provider/api.py:update_provider` → `require_permission(PermissionCode.PROVIDER_UPDATE)` |
| DELETE | `/providers/{provider_id}` | `provider:delete` | `provider/api.py:delete_provider` → `require_permission(PermissionCode.PROVIDER_DELETE)` |
| POST | `/providers/{provider_id}/test` | `provider:test` | `provider/api.py:test_connection` → `require_permission(PermissionCode.PROVIDER_TEST)` |

### 5.6 模型（5 条）

| 方法 | 路径 | 访问要求 | 实现方式 |
|---|---|---|---|
| GET | `/models` | `model:list` | `model/api.py:list_models` → `require_permission(PermissionCode.MODEL_LIST)` |
| GET | `/models/{model_id}` | `model:list` | `model/api.py:get_model` → `require_permission(PermissionCode.MODEL_LIST)` |
| POST | `/models` | `model:create` | `model/api.py:create_model` → `require_permission(PermissionCode.MODEL_CREATE)` |
| PUT | `/models/{model_id}` | `model:update` | `model/api.py:update_model` → `require_permission(PermissionCode.MODEL_UPDATE)` |
| DELETE | `/models/{model_id}` | `model:delete` | `model/api.py:delete_model` → `require_permission(PermissionCode.MODEL_DELETE)` |

### 5.7 Prompt（8 条）

| 方法 | 路径 | 访问要求 | 实现方式 |
|---|---|---|---|
| GET | `/prompts` | `prompt:list` | `prompt/api.py:list_prompts` → `require_permission(PermissionCode.PROMPT_LIST)` |
| GET | `/prompts/{prompt_id}` | `prompt:list` | `prompt/api.py:get_prompt` → `require_permission(PermissionCode.PROMPT_LIST)` |
| GET | `/prompts/{prompt_id}/versions` | `prompt:list` | `prompt/api.py:get_versions` → `require_permission(PermissionCode.PROMPT_LIST)` |
| POST | `/prompts` | `prompt:create` | `prompt/api.py:create_prompt` → `require_permission(PermissionCode.PROMPT_CREATE)` |
| PUT | `/prompts/{prompt_id}` | `prompt:update` | `prompt/api.py:update_prompt` → `require_permission(PermissionCode.PROMPT_UPDATE)` |
| DELETE | `/prompts/{prompt_id}` | `prompt:delete` | `prompt/api.py:delete_prompt` → `require_permission(PermissionCode.PROMPT_DELETE)` |
| POST | `/prompts/{prompt_id}/publish` | `prompt:publish` | `prompt/api.py:publish_prompt` → `require_permission(PermissionCode.PROMPT_PUBLISH)` |
| POST | `/prompts/{prompt_id}/rollback` | `prompt:publish` | `prompt/api.py:rollback_prompt` → `require_permission(PermissionCode.PROMPT_PUBLISH)` |

### 5.8 知识库（15 条）

| 方法 | 路径 | 访问要求 | 实现方式 |
|---|---|---|---|
| GET | `/knowledge-bases` | `knowledge:list` | `knowledge/api.py:list_kbs` → `require_permission(PermissionCode.KNOWLEDGE_LIST)` |
| GET | `/knowledge-bases/{kb_id}` | `knowledge:list` | `knowledge/api.py:get_kb` → `require_permission(PermissionCode.KNOWLEDGE_LIST)` |
| GET | `/knowledge-bases/{kb_id}/documents` | `knowledge:list` | `knowledge/api.py:list_documents` → `require_permission(PermissionCode.KNOWLEDGE_LIST)` |
| GET | `/knowledge-bases/{kb_id}/documents/{doc_id}/segments` | `knowledge:list` | `knowledge/api.py:list_document_segments` → `require_permission(PermissionCode.KNOWLEDGE_LIST)` |
| GET | `/knowledge-bases/{kb_id}/segments` | `knowledge:list` | `knowledge/api.py:list_segments` → `require_permission(PermissionCode.KNOWLEDGE_LIST)` |
| POST | `/knowledge-bases` | `knowledge:create` | `knowledge/api.py:create_kb` → `require_permission(PermissionCode.KNOWLEDGE_CREATE)` |
| PUT | `/knowledge-bases/{kb_id}` | `knowledge:update` | `knowledge/api.py:update_kb` → `require_permission(PermissionCode.KNOWLEDGE_UPDATE)` |
| PUT | `/knowledge-bases/{kb_id}/config` | `knowledge:update` | `knowledge/api.py:update_kb_config` → `require_permission(PermissionCode.KNOWLEDGE_UPDATE)` |
| PUT | `/knowledge-bases/{kb_id}/segments/{seg_id}` | `knowledge:update` | `knowledge/api.py:update_segment` → `require_permission(PermissionCode.KNOWLEDGE_UPDATE)` |
| DELETE | `/knowledge-bases/{kb_id}` | `knowledge:delete` | `knowledge/api.py:delete_kb` → `require_permission(PermissionCode.KNOWLEDGE_DELETE)` |
| DELETE | `/knowledge-bases/{kb_id}/documents/{doc_id}` | `knowledge:delete` | `knowledge/api.py:delete_document` → `require_permission(PermissionCode.KNOWLEDGE_DELETE)` |
| DELETE | `/knowledge-bases/{kb_id}/segments/{seg_id}` | `knowledge:delete` | `knowledge/api.py:delete_segment` → `require_permission(PermissionCode.KNOWLEDGE_DELETE)` |
| POST | `/knowledge-bases/{kb_id}/documents` | `knowledge:upload` | `knowledge/api.py:upload_document` → `require_permission(PermissionCode.KNOWLEDGE_UPLOAD)`（返回当前用户，`uploaded_by=str(user.id)`） |
| POST | `/knowledge-bases/{kb_id}/documents/{doc_id}/retry` | `knowledge:upload` | `knowledge/api.py:retry_document` → `require_permission(PermissionCode.KNOWLEDGE_UPLOAD)` |
| POST | `/knowledge-bases/{kb_id}/retrieval-test` | `knowledge:test` | `knowledge/api.py:retrieval_test` → `require_permission(PermissionCode.KNOWLEDGE_TEST)` |

### 5.9 工具（8 条）

| 方法 | 路径 | 访问要求 | 实现方式 |
|---|---|---|---|
| GET | `/tools` | `tool:list` | `tool/api.py:list_tools` → `require_permission(PermissionCode.TOOL_LIST)` |
| GET | `/tools/{tool_id}` | `tool:list` | `tool/api.py:get_tool` → `require_permission(PermissionCode.TOOL_LIST)` |
| POST | `/tools` | `tool:create` | `tool/api.py:create_tool` → `require_permission(PermissionCode.TOOL_CREATE)` |
| PUT | `/tools/{tool_id}` | `tool:update` | `tool/api.py:update_tool` → `require_permission(PermissionCode.TOOL_UPDATE)` |
| POST | `/tools/{tool_id}/enable` | `tool:update` | `tool/api.py:enable_tool` → `require_permission(PermissionCode.TOOL_UPDATE)` |
| POST | `/tools/{tool_id}/disable` | `tool:update` | `tool/api.py:disable_tool` → `require_permission(PermissionCode.TOOL_UPDATE)` |
| DELETE | `/tools/{tool_id}` | `tool:delete` | `tool/api.py:delete_tool` → `require_permission(PermissionCode.TOOL_DELETE)` |
| POST | `/tools/{tool_id}/test` | `tool:test` | `tool/api.py:test_tool` → `require_permission(PermissionCode.TOOL_TEST)` |

### 5.10 Agent（10 条）

| 方法 | 路径 | 访问要求 | 实现方式 |
|---|---|---|---|
| GET | `/agents` | `agent:list` | `agent/api.py:list_agents` → `require_permission(PermissionCode.AGENT_LIST)` |
| GET | `/agents/{agent_id}` | `agent:list` | `agent/api.py:get_agent` → `require_permission(PermissionCode.AGENT_LIST)` |
| GET | `/agents/{agent_id}/versions` | `agent:list` | `agent/api.py:get_versions` → `require_permission(PermissionCode.AGENT_LIST)` |
| POST | `/agents` | `agent:create` | `agent/api.py:create_agent` → `require_permission(PermissionCode.AGENT_CREATE)` |
| PUT | `/agents/{agent_id}` | `agent:update` | `agent/api.py:update_agent` → `require_permission(PermissionCode.AGENT_UPDATE)` |
| DELETE | `/agents/{agent_id}` | `agent:delete` | `agent/api.py:delete_agent` → `require_permission(PermissionCode.AGENT_DELETE)` |
| POST | `/agents/{agent_id}/publish` | `agent:publish` | `agent/api.py:publish_agent` → `require_permission(PermissionCode.AGENT_PUBLISH)` |
| POST | `/agents/{agent_id}/rollback` | `agent:publish` | `agent/api.py:rollback_agent` → `require_permission(PermissionCode.AGENT_PUBLISH)` |
| POST | `/agents/{agent_id}/start` | `agent:operate` | `agent/api.py:start_agent` → `require_permission(PermissionCode.AGENT_OPERATE)` |
| POST | `/agents/{agent_id}/stop` | `agent:operate` | `agent/api.py:stop_agent` → `require_permission(PermissionCode.AGENT_OPERATE)` |

---

## 6. 认证增强

### 6.1 JWT 配置项（`src/core/config.py`、`.env.example`）

| 配置项 | `Settings` 默认值 | `.env.example` 值 | 说明 |
|---|---|---|---|
| `JWT_SECRET_KEY` | `DEV_JWT_SECRET_KEY = "dev-insecure-jwt-secret-please-change"`（仅本地开发占位） | `replace-with-your-own-jwt-secret` | 生产环境必须注入高强度随机密钥 |
| `JWT_ALGORITHM` | `"HS256"` | `HS256` | 签发与校验共用；校验时仅允许该算法 |
| `JWT_EXPIRE_MINUTES` | `30` | `30` | 签发时 `exp = now(UTC) + JWT_EXPIRE_MINUTES` |

相关常量：`EXAMPLE_JWT_SECRET_KEY = "replace-with-your-own-jwt-secret"`；`INSECURE_JWT_SECRET_KEYS = {DEV_JWT_SECRET_KEY, EXAMPLE_JWT_SECRET_KEY}`；`PRODUCTION_APP_ENVS = {"prod", "production"}`。

`Settings.is_production`：`(APP_ENV or "").strip().lower() in {"prod", "production"}`（`prod`、`PROD`、`Production` 均视为生产）。

### 6.2 生产环境拒绝启动与文档路由关闭

`Settings.validate_jwt_settings()`（模块级入口 `validate_jwt_settings(settings=None)`）：

- 非生产环境直接返回（开发/测试允许默认占位值）；
- 生产环境依次校验：
  1. `JWT_SECRET_KEY` 去除空白后为空，或属于 `INSECURE_JWT_SECRET_KEYS` → 抛出
     `ValueError("生产环境必须配置安全的 JWT_SECRET_KEY：当前密钥为空或仍为开发/示例占位值，请通过环境变量注入高强度随机密钥后再启动应用")`；
  2. `JWT_ALGORITHM` 去除空白后为空 → `ValueError("JWT_ALGORITHM 不能为空")`；
  3. `JWT_EXPIRE_MINUTES <= 0` → `ValueError("JWT_EXPIRE_MINUTES 必须为正整数")`。

调用点：

- `create_app()`：应用工厂创建时立即校验（生产环境不合格时 `create_app()` 抛错，模块导入即失败）；
- `lifespan`：启动阶段再次校验；
- `src/main.py` 中 `docs_url` / `redoc_url` / `openapi_url`：生产环境全部为 `None`（`/docs`、`/redoc`、`/openapi.json` 返回 404，且响应为统一外层而非 `detail`）；非生产环境保持开启。

### 6.3 JWT 签发与校验（`src/utils/jwt_utils.py`）

- `oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login", auto_error=False)`。
- `encode_jwt(payload)`：复制入参，写入 `exp = now(UTC) + timedelta(minutes=settings.JWT_EXPIRE_MINUTES)` 与 `iat = now(UTC)`，用 `settings.JWT_SECRET_KEY` 与 `settings.JWT_ALGORITHM` 调用 `jwt.encode`。
- `verify_jwt(token)`：用配置密钥与 `algorithms=[settings.JWT_ALGORITHM]` 解码；异常映射为 `JwtVerifyError` 中文消息（见 4.1），不输出 token/payload。
- 源码中无密钥字面量（`jwt_utils.py` 只引用 `settings.JWT_SECRET_KEY`；`DEV_JWT_SECRET_KEY` / `EXAMPLE_JWT_SECRET_KEY` 是 `config.py` 中显式命名的开发/示例占位常量，生产环境被拒绝）。

### 6.4 登录流程与 JWT 载荷（`src/modules/auth/service.py`）

`POST /api/v1/auth/login`（公开）按以下顺序执行：

1. 校验请求体验证码字段并调用 `CaptchaService.verify_captcha({key: captcha_key, code: captcha_code})`：
   - Redis 中无 `captcha:{key}` → `BizException(10001, "验证码不存在或已过期")`；
   - 忽略大小写比较不一致 → `BizException(10002, "验证码错误")`（不删除该 key）；
   - 匹配后删除 key（一次性消费）。
2. 按 `username` 查询用户：不存在 → `BizException(10002, "用户不存在")`。
3. `is_active` 为假 → `BizException(10004, "用户已被禁用")`。
4. bcrypt `verify_password` 失败 → `BizException(10003, "密码错误")`。
5. 更新 `user.last_login = datetime.now()` 并 `flush`。
6. 构造载荷并签发：
   ```python
   payload = {
       "sub": str(user.id),      # 用户 ID 字符串（PyJWT 要求 sub 为字符串）
       "username": user.username,
       "email": user.email,
       "tv": user.token_version, # 凭据版本快照
   }
   token = encode_jwt(payload)   # 自动补充 exp / iat
   ```
7. 记录审计日志：`logger.info(f"用户登录成功: id={user.id}, username={user.username}")`（不含 token、密码、验证码）。
8. 返回 `{"access_token": token, "token_type": "bearer"}`（包装在 `ResponseSchema.data` 中）。

错误码复用说明：`10002` 同时用于“验证码错误”和“用户不存在”（沿用一期）；`10003` 同时用于“登录密码错误”和“修改密码原密码错误”。

### 6.5 登录态校验与失效场景

| 场景 | 结果 |
|---|---|
| 无 `Authorization` 头 / 空 token / 非 Bearer 格式 / 非法 token 格式 | 401（业务 401，HTTP 200） |
| token 过期（超过 `JWT_EXPIRE_MINUTES`） | 401 |
| token 签名错误、被篡改、算法不在配置白名单 | 401 |
| `sub` 缺失或非数字 | 401 |
| `sub` 对应用户不存在（被删除） | 401 |
| 用户 `is_active=false`（被禁用） | 401 |
| 载荷 `tv` 缺失、为布尔/字符串等非 int 类型、或与 `user.token_version` 不等 | 401 |
| 管理员调整用户角色/角色权限 | token 仍有效；下一次请求按最新权限判定（AC-07） |

### 6.6 修改密码流程（`PUT /api/v1/users/me/password`）

接口为“登录即可”（`Depends(get_current_user)`），只能修改当前登录用户自己的密码。`UserService.change_password` 校验顺序如下：

| 顺序 | 校验 | 失败结果 | 说明 |
|---:|---|---|---|
| 0 | 请求体 `{old_password, new_password}` 必填且为字符串 | `code=400`（全局参数校验中文提示，不回显输入值） | 例如 `old_password 不能为空`、`new_password 必须为字符串` |
| 1 | `verify_password(old_password, user.hashed_password)` | `code=10003`，`message="原密码错误"` | 优先于新密码长度/空白/相同校验；原密码超过 bcrypt 72 字节时 `verify_password` 安全返回 False，同样返回 10003 而非 500 |
| 2 | `len(new_password) < 6 or len(new_password) > 32` | `code=400`，`message="新密码长度需为 6–32 位"` | 5 位与 33 位拒绝，6 与 32 允许 |
| 3 | `not new_password.strip()` | `code=400`，`message="新密码不能为纯空白字符"` | 例如 6 个空格会先通过长度校验后在此被拒 |
| 4 | `len(new_password.encode("utf-8")) > 72` | `code=400`，`message="新密码长度不能超过 72 个字节（约 24 个汉字）"` | bcrypt 5.x 上限；例如 25 个汉字为 75 字节，字符数 ≤32 仍拒绝，避免未处理 500 |
| 5 | `new_password == old_password` | `code=400`，`message="新密码不能与原密码相同"` | — |

> 密码工具 `src/utils/password_utils.py`：`hash_password` 对 >72 字节输入抛出可读 `ValueError`；`verify_password` 对 >72 字节或格式异常输入安全返回 `False`（不抛异常）；`UserService.create_user` 对 `password` 同样执行 72 字节上限校验并返回 `code=400`（`密码长度不能超过 72 个字节（约 24 个汉字）`），登录接口对超长密码经 `verify_password` 返回 10003。

成功行为：

1. `user.hashed_password = hash_password(new_password)`（bcrypt 新盐）；
2. `user.token_version = (user.token_version or 0) + 1`；
3. `UserRepository.update(user)` 执行 `flush + refresh`，事务由 `get_db` 在响应后提交（异常回滚）；
4. 返回 `{"code": 200, "message": "密码修改成功", "data": true}`；
5. 该用户此前签发的所有 token（含同一秒内签发）因 `tv` 与新的 `token_version` 不匹配立即返回 401；旧密码登录返回 10003；新密码登录签发的新 token 携带新 `tv`，可正常访问。

### 6.7 日志脱敏

| 位置 | V2 行为 |
|---|---|
| `src/utils/jwt_utils.py` | 无 `print` / `logger`；不输出 payload、token 或密钥 |
| `src/modules/auth/service.py` | 移除明文 token 日志；仅记录 `用户登录成功: id=<id>, username=<username>` |
| `src/core/deps.py` | token 校验失败仅记录异常类名 `token 校验失败：<ExceptionType>`，不记录 token 与异常明细 |
| `src/modules/captcha/service.py` | 无验证码明文打印（生成/校验均无日志） |
| `src/middlewares/logging.py` | 仅记录请求方法、路径、响应状态与耗时，不记录请求头/请求体 |
| 全局 `src/core/exceptions.py` | 未处理异常记录 `logger.exception("Unhandled exception: ...")`；参数校验错误消息不回显字段输入值（如密码数字不会出现在 message 中） |
| `src/` 整体 | 无 `print(` 语句（`test_src_has_no_print_statements` 断言；`init_data.py` / `bootstrap_db.py` 的 CLI 进度输出位于 `src/` 之外） |

### 6.8 统一错误响应

`src/core/exceptions.py` 定义错误码常量：`ERROR_CODE_400=400`（`请求参数错误`）、`401`（`未登录或 token 已过期`）、`403`（`无操作权限`）、`404`（`资源不存在`）、`500`（`服务器内部错误`）、`ERR_PERM_NOT_FOUND=40003`（`权限不存在`），以及 `BizException(code=400, message="业务异常")`。

`register_exception_handlers(app)` 注册四类处理器：

1. **`BizException`** → HTTP 200，`{"code": exc.code, "message": exc.message, "data": null}`。
2. **`RequestValidationError`** → HTTP 200，`code=400`，`data=null`，`message` 由 `_format_validation_message` 生成：
   - 从 `error["loc"]` 去掉 `body/query/path/header/cookie` 前缀后以 `.` 拼接字段名（为空时用 `参数`）；
   - 按 `type` 映射中文：`missing→不能为空`、`string_type→必须为字符串`、`string_too_short→长度过短`、`string_too_long→长度过长`、`int_parsing/int_type→必须为整数`、`float_parsing/float_type→必须为数字`、`bool_parsing/bool_type→必须为布尔值`、`list_type→必须为数组`、`dict_type→必须为对象`、`value_error→格式不正确`、`greater_than/greater_than_equal→小于允许的最小值`、`less_than/less_than_equal→大于允许的最大值`；
   - 未映射类型：原始 `msg` 含中文则使用，否则用 `参数不合法`；
   - 拼接为 `请求参数错误：<field> <原因>；...`；无细节时为 `请求参数错误`；不回显输入值。
3. **`StarletteHTTPException`**：
   - `401` → HTTP 200，`code=401`；`detail` 为空或为 `"Not authenticated"` / `"Unauthorized"` 时替换为 `未登录或 token 已过期`，自定义 detail 保留；
   - `403` → HTTP 200，`code=403`；`detail` 为空或为 `"Not authenticated"` / `"Forbidden"` 时替换为 `无操作权限`，自定义 detail 保留；
   - 其他状态码保持原 HTTP 状态码，外层 `code=status_code`；空 detail 或 `"Not Found"` → `404` 时 `资源不存在`，否则 `请求失败`；`"Method Not Allowed"` → `请求方法不允许`；`data=null`。
4. **`Exception`** → HTTP 500，`{"code": 500, "message": "服务器内部错误", "data": null}`，并记录异常日志。

说明：FastAPI 的依赖解析先于请求体校验执行，因此匿名或缺少权限的请求即便请求体不合法，也会优先返回业务 `401` / `403`（`test_rbac_route_matrix.py` 以空 JSON 请求全部路由验证了这一点）。`/health` 为公开裸 JSON，不经过统一外层。

> **显式 V2 变更（用户已确认，2026-12-21）**：全局参数校验错误由一期 FastAPI 默认 HTTP 422 统一改为 HTTP 200 + `code=400` 可读中文提示，覆盖全部接口（含知识库上传、工具注册等原计划书列明“保持 422”的场景）；`knowledge-plan.md`、`tool-plan.md` 已同步更新为统一口径。

---

## 7. RBAC 自身管理保护与级联

### 7.1 角色保护

| 规则 | 实现位置 | 行为 |
|---|---|---|
| 内置 `admin` 角色不可删除 | `RoleService.delete_role`：先 `get_role`（不存在 `404 "角色 {id} 不存在"`），再判断 `role.code == ROLE_CODE_ADMIN` | 抛出 `BizException(code=400, message="内置管理员角色不可删除")`，不执行删除 |
| 角色 `code` 创建后不可修改 | `RoleUpdate` 仅含 `name: str | None`、`description: str | None`；`RoleService.update_role` 只对非 `None` 的 `name`/`description` 赋值 | 请求中携带的 `code` 被 Pydantic 默认忽略；`name=None` 或 `description=None` 不覆盖原值 |
| 内置 `admin` 角色权限 | 仅在空库全量初始化或 V2 首次升级时补齐 44 项 | 之后管理员可调整（V2 不禁止），后续启动/重复升级不恢复已移除权限 |
| `operator` 角色 | 服务层不保护，可编辑/删除/调整权限（PRD 第 9 章第 4 条） | 删除后因闸门不再复活 |
| 删除角色级联 | `user_roles.role_id`、`role_permissions.role_id` 外键 `ON DELETE CASCADE` | 关联行自动删除，角色下用户下一次请求立即失去对应权限 |

### 7.2 权限保护

- `permission:list/create/update/delete` 路由全部接入对应权限编码。
- 创建权限时调用 `validate_permission_code`，非法编码 `code=400` 并返回具体中文原因；重复编码 `code=30001 "权限编码已存在"`。
- 更新权限仅允许 `name`/`description`（`PermissionUpdate` 不含 `code`）；`code` 不可修改。
- 权限不存在统一 `code=40003 "权限不存在"`（`ERR_PERM_NOT_FOUND` / `ERR_PERM_NOT_FOUND_MSG`）。
- 删除权限时 `role_permissions.permission_id` 外键 `ON DELETE CASCADE` 自动解除角色关联；被删权限立即从授权判定并集中消失，相关用户下一次请求失权。
- 自定义权限与 `PermissionCode` 清单共存：创建接口不强制编码必须属于 44 项清单（只校验格式），删除/升级逻辑不会误删清单外自定义权限。

### 7.3 用户删除保护（`UserService.delete_user`）

按以下顺序校验：

1. 目标用户不存在 → `BizException(code=404, message="用户不存在")`；
2. 目标是当前登录用户（`target.id == current_user.id`）→ `BizException(code=400, message="不能删除当前登录用户")`；
3. 目标是 `is_superuser=True` 且 `is_active=True` 时，调用 `UserRepository.count_active_superusers(exclude_user_id=target.id)` 统计其他启用超管数量；为 0 → `BizException(code=400, message="不能删除最后一个启用中的超级管理员")`；该查询在 MySQL 下使用 `SELECT ... FOR UPDATE` 锁定命中的启用超管行，与删除处于同一事务时避免并发删除导致最后一个启用超管保护失效（SQLite 写事务串行且忽略行锁语法）；
4. 否则删除用户。`user_roles.user_id` 外键 `ON DELETE CASCADE` 自动解除角色关联。

边界行为（与测试一致）：存在另一个启用中的超管时可删除其中一个；停用的超管可删除（不触发最后启用超管统计，因为目标 `is_active=False`）；被删除用户已签发的 token 因 `get_current_user` 查不到用户立即返回 401。删除使用 ORM `delete` + `flush`，统计与删除在同一请求事务内完成。

### 7.4 级联删除与 SQLite 外键

- ORM 关联表外键定义（`src/modules/role/model.py`）：
  - `role_permissions.role_id → roles.id ON DELETE CASCADE`；
  - `role_permissions.permission_id → permissions.id ON DELETE CASCADE`；
  - `user_roles.user_id → users.id ON DELETE CASCADE`；
  - `user_roles.role_id → roles.id ON DELETE CASCADE`。
- SQLite 默认不启用外键，`src/infra/database.py` 新增：
  - `_enable_sqlite_foreign_keys`：每个新连接执行 `PRAGMA foreign_keys=ON`；
  - `enable_sqlite_foreign_keys(target_engine)`：仅 SQLite 引擎注册 `connect` 事件，使用 `event.contains` 避免重复注册，测试创建临时引擎时复用该函数；
  - 模块级 `engine` 创建后立即调用 `enable_sqlite_foreign_keys(engine)`；非 SQLite（如 MySQL）直接忽略（MySQL 自身执行外键约束）。
- 测试 `test/test_rbac_cascades.py` 验证了 `PRAGMA foreign_keys=ON` 及角色/权限/用户关联表级联；`test_rbac_business_permissions.py` 等验证了业务数据级联/置空（Prompt 版本、Agent 版本、供应商→模型、模型→Agent `SET NULL`、知识库→文档→分段）。

---

## 8. 数据模型与迁移

### 8.1 `users.token_version`（`src/modules/user/model.py`）

```python
token_version: Mapped[int] = mapped_column(
    Integer,
    nullable=False,
    default=0,
    server_default="0",
    comment="凭据版本（修改密码后自增，使旧 token 失效）",
)
```

- 类型：`INTEGER NOT NULL DEFAULT 0`；存量行由 `server_default` 回填为 0。
- 登录签发 `tv`、`get_current_user` 校验 `tv == user.token_version`、改密时同一事务递增 1（见第 4、6 章）。

### 8.2 `system_meta` 表（`src/modules/system_meta/model.py`）

| 列 | ORM 定义 | 约束/说明 |
|---|---|---|
| `key` | `String(100)` | 主键，元数据键（当前使用 `rbac_seed_version`） |
| `value` | `String(500)`，`nullable=False` | 元数据值（当前写入 `"2"`） |
| `created_at` | `TimestampMixin`：`DateTime, server_default=func.now()` | 创建时间 |
| `updated_at` | `TimestampMixin`：`DateTime, server_default=func.now(), onupdate=func.now()` | 更新时间 |

ORM 继承 `Base` + `TimestampMixin`，无自增 `id`；`value` 字段长度与 `DATABASE_DESIGN.md` 保持一致为 `VARCHAR(500)`。

### 8.3 Alembic 迁移

- revision：`e1f2a3b4c5d6`（`V2 RBAC：users 增加 token_version 列并新建 system_meta 表`），`down_revision = 'd858feccac09'`（V1 迁移链末端），当前为 head。
- 完整迁移链（`alembic history`）：

```text
<base> → 4dfd6f99cbf3 (init)
       → af0f23def434 → a634a40121c4 → b2e3349a95a9 → bb889f7a47e2 → 4b88a7dc3af1
       → dba27c2c010c → 970adb756ea9 → aaef35a014e7 → 5c1b6df00e83 → cd4754f0e4da
       → d858feccac09 (V1 末端) → e1f2a3b4c5d6 (head, V2 RBAC)
```

- `upgrade()`：
  - 通过 `sa.inspect(bind)` 检查列/表是否存在，保证重复执行/异常状态安全；
  - 若 `users.token_version` 不存在：`op.batch_alter_table('users')` 添加 `sa.Column('token_version', sa.Integer(), nullable=False, server_default=sa.text('0'), comment=...)`（SQLite 兼容）；
  - 若 `system_meta` 不存在：`op.create_table('system_meta', key String(100) PK, value String(500) NOT NULL, created_at/updated_at DateTime NOT NULL server_default CURRENT_TIMESTAMP)`。
- `downgrade()`：若 `system_meta` 存在则 `drop_table`；若 `users.token_version` 存在则通过 batch 删除列。
- `alembic/env.py`：
  - 读取 `get_settings().DATABASE_URL` 并设置 `sqlalchemy.url`（本地固定 `sqlite+aiosqlite:///./chenguang.db`）；
  - 显式导入全部模块 ORM，包含 `src.modules.system_meta.model`，保证 `Base.metadata` 完整；
  - 异步迁移通过 `async_engine_from_config` + `connection.run_sync(do_run_migrations)` 执行。

---

## 9. 种子与存量库升级

### 9.1 种子数据定义（`init_data.py`）

| 项 | 值 |
|---|---|
| 角色定义 `ROLE_DEFS` | `admin` → 管理员 / `系统管理员,拥有全部权限`；`operator` → 运营人员 / `日常业务操作人员` |
| 演示账号 | `admin / 123456 / admin@example.com`（`is_active=true`, `is_superuser=true`）；`operator / 123456 / operator@example.com`（`is_active=true`, `is_superuser=false`）；密码运行时 bcrypt 哈希 |
| 权限来源 | `src.core.permissions.PERMISSION_CATALOG`（44 项）、`OPERATOR_PERMISSION_CODES`（9 项）、`DEPRECATED_PERMISSION_CODES`（6 项） |
| 版本键 | `system_meta.key = "rbac_seed_version"`，值 `"2"` |
| 业务演示数据 | 5 个供应商 + 10 个模型、4 个 Prompt（含各 1 个初始版本）、3 个知识库（4 个文档 8 个分段）、4 个工具、4 个 Agent（含各 1 个初始版本） |
| 通用幂等辅助 | `_ensure_permissions`（仅插入缺失 code，已有记录保留原名称/描述）、`_cleanup_deprecated_permissions`（仅按 6 项白名单删除 `role_permissions` 与 `permissions`）、`_ensure_role`（按 code 查找，存在不覆盖名称/描述）、`_grant_permissions`（仅插入缺失关联，不删除已有额外关联）、`_bind_user_role`（缺失才插入） |

### 9.2 空库全量初始化 `full_initialize(db)`

入口：`init_data.py` 默认命令在 `users` 行数为 0 时调用（`run_default` 先执行 `Base.metadata.create_all` 确保表存在）。步骤：

1. `_ensure_rbac_baseline`：补齐 44 项权限 → 清理 6 项废弃权限及关联 → 确保 `admin` / `operator` 角色存在 → 为 `admin` 补齐 44 项关联、为 `operator` 补齐 9 项只读关联；
2. `_ensure_admin_account`：不存在则创建超管演示账号，存在则保留原密码/超管标志并确保绑定 `admin` 角色；
3. `_ensure_operator_account`：不存在则创建非超管演示账号（密码 123456），存在则保留原密码与超管标志并确保绑定 `operator` 角色；
4. 写入 `system_meta.rbac_seed_version = "2"`；
5. 依次灌入业务演示数据：`seed_providers_and_models`、`seed_prompts`、`seed_knowledge`、`seed_tools`、`seed_agents`（每个函数仅在对应主表计数为 0 时执行）；
6. 统一 `commit`；异常时 `rollback` 并重新抛出。

幂等性：重复执行不会产生重复权限/角色/关联/演示数据（`full_initialize` 第二次调用后各表计数与内容保持不变，`TEST_REPORT.md` 3.2/`test_full_initialize_is_idempotent` 验证）。

### 9.3 存量库一次性升级 `upgrade_rbac_if_needed(db)`

1. **结构就绪校验 `_ensure_schema_ready`**：
   - 执行 `SELECT token_version FROM users LIMIT 1`，失败则回滚并抛出 `RuntimeError("数据库表结构未升级：users 表或 token_version 字段不存在，请先执行 alembic upgrade head")`；
   - 执行 `SELECT 1 FROM system_meta LIMIT 1`，失败则回滚并抛出 `RuntimeError("数据库表结构未升级：system_meta 表不存在，请先执行 alembic upgrade head")`；
   - 校验失败不修改已有数据。
2. **闸门判断**：读取 `system_meta["rbac_seed_version"]`，`_parse_seed_version` 用正则 `\s*(\d+)` 提取前导数字，无法解析视为 0；若 `>= 2` → **直接返回 `False`，不做任何授权、清理或账号补齐**（不覆盖管理员调整，不复活已删除的 `operator` 角色/演示账号；字符串 `"10"` 按数值 10 比较同样跳过）。
3. **一次性升级（标记缺失或 `< 2`）**：
   - `_ensure_rbac_baseline`（同 9.2 第 1 步）：补齐缺失权限（不覆盖既有名称/描述）→ 删除 6 项废弃编码及关联 → 确保 `admin`/`operator` 角色（不覆盖既有名称/描述）→ 仅补齐缺失的 `admin` 44 项与 `operator` 9 项关联（不撤销角色已有的其他权限）；
   - `_ensure_operator_account`：账号不存在则创建 `operator / 123456`；同名账号已存在则**保留原密码与原 `is_superuser` 标志**，仅补充缺失的 `operator` 角色绑定；
   - `_ensure_admin_account` **不在**此升级路径中调用（不创建/不改写 `admin` 账号）；
   - 写入 `rbac_seed_version = "2"`；
   - `commit` 并返回 `True`；异常时 `rollback` 并重新抛出。
4. **数据保留**：存量用户（如 `zhangsan`）及其密码、自定义权限、自定义角色（如 `auditor`）及其仍有效权限、既有业务数据全部保留；仅 `role_permissions` 中指向 6 项废弃编码的关联被清除，自定义角色引用的废弃编码因此失效，需管理员按 44 项清单重新分配。
5. **列名/表名说明**：升级逻辑内嵌 SQL 兼容 SQLite/MySQL 基本语法；迁移必须先于升级执行（`bootstrap_db.py` 已按此顺序编排）。

### 9.4 CLI 入口（`init_data.py`）

| 命令 | 行为 |
|---|---|
| `python init_data.py` | `run_default()`：先 `Base.metadata.create_all`（已有表不受影响）→ 统计 `users` 行数（表不存在/查询异常按 0 处理）→ 为 0 时执行 `full_initialize` 并输出 `[init] V2 全量初始化完成（rbac_seed_version=2）` 与数据统计；非空时执行 `upgrade_rbac_if_needed`，实际升级输出 `[init] V2 RBAC 增量升级完成（rbac_seed_version=2）`，否则 `[init] RBAC 已为 V2 版本，跳过升级` |
| `python init_data.py --rbac-upgrade` | `run_rbac_upgrade()`：不执行 `create_all`，仅调用 `upgrade_rbac_if_needed`，输出同上的升级完成或跳过提示 |
| 失败处理 | `RuntimeError` → stderr 输出 `[错误] <消息>` 并返回退出码 1；其他异常 → `[错误] 初始化/升级失败: <异常>` 并返回 1；成功返回 0；结束时 `engine.dispose()` |

### 9.5 引导脚本 `bootstrap_db.py` 四种情况

常量：`ROOT = 脚本所在目录`、`DB_FILE = ROOT/chenguang.db`、`V1_HEAD_REVISION = "d858feccac09"`、`BUSINESS_TABLES = users, roles, permissions, model_providers, models, prompts, knowledge_bases, tools, agents`（任一表存在且行数 > 0 即认为有业务数据）。由 `start.bat` 在启动前后端前调用。

| 情况 | 触发条件 | 处理步骤 | 输出/结果 |
|---|---|---|---|
| 1 全新环境 | `chenguang.db` 不存在 | `build_fresh()`：`python init_data.py`（建表 + V2 全量初始化）→ `python -m alembic stamp head` | 日志：`未发现数据库文件，开始初始化 ...` → `创建数据表并写入演示数据 ...` → `数据库初始化完成`；新库含 44 权限、`admin`/`operator` 角色与账号、`rbac_seed_version="2"`、演示业务数据，`alembic_version = e1f2a3b4c5d6` |
| 2 缺迁移版本表、无业务数据 | `alembic_version` 不存在，且 `BUSINESS_TABLES` 均无记录 | `backup_and_remove_db()`：旧库重命名为 `chenguang.db.bak_YYYYmmdd_HHMMSS`（失败则删除旧库）→ `build_fresh()` | 日志：`缺少迁移版本表且无业务数据，备份旧库后重新初始化 ...` → `旧库已备份为 ...`；重建为空库 V2 完整数据 |
| 2 缺迁移版本表、有存量数据 | `alembic_version` 不存在，存在业务数据 | ⓪ `validate_v1_schema()` 校验 V1 末端必要表/关键列，缺失则输出可读中文错误并返回退出码 1（保留原库不做任何修改）；① `python -m alembic stamp d858feccac09`（标记 V1 末端，避免首个建表迁移因表已存在失败）；② `python -m alembic upgrade head`（应用 `token_version` 与 `system_meta` 迁移）；③ `python init_data.py --rbac-upgrade`。①/② 失败 → `rebuild_from_backup()`（备份旧库后重建）；③ 失败 → `init_data.py` 退出码 1，`CalledProcessError` 向上抛出使 `bootstrap_db.py` 返回退出码 1，保留已迁移的数据库不重建 | 日志：`缺少迁移版本表但存在存量数据，按 V1→V2 路径升级 ...` → `执行 V2 RBAC 数据增量升级 ...` → `V2 RBAC 数据升级完成`；保留存量用户与业务数据，`token_version` 回填 0 |
| 3 正常升级 | `alembic_version` 存在 | `python -m alembic upgrade head`；成功 → `python init_data.py --rbac-upgrade`；失败 → 情况 4 | 成功日志：`数据库结构已是最新版本` → `V2 RBAC 数据升级完成`；已为 V2 时 `init_data.py` 输出跳过提示，重复执行无变化 |
| 4 迁移失败（脏状态） | 情况 3 中 `alembic upgrade head` 返回非 0 | `rebuild_from_backup()`：旧库备份为 `chenguang.db.bak_YYYYmmdd_HHMMSS` → `build_fresh()` | 日志：`迁移执行失败，数据库处于不一致状态` → `旧库已备份为 ...`；按全新 V2 库重建 |

补充：`bootstrap_db.py` 的 `run_rbac_upgrade()` 固定执行 `init_data.py --rbac-upgrade` 并输出 `V2 RBAC 数据升级完成`（`TEST_REPORT.md` 5.2 记录了测试断言文案曾按此修正）。

---

## 10. 配置项说明

### 10.1 `.env.example` 新增/相关配置

```dotenv
# 应用
APP_NAME=辰光Agent
APP_ENV=dev
APP_DEBUG=true

# JWT（生产环境必须替换为高强度随机密钥，否则应用拒绝启动）
# 本地开发可使用占位值；APP_ENV=prod/production 时禁止使用示例/默认占位值
JWT_SECRET_KEY=replace-with-your-own-jwt-secret
JWT_ALGORITHM=HS256
JWT_EXPIRE_MINUTES=30
```

其余配置沿用一期：`DB_*`（当前 `Settings.DATABASE_URL` 属性固定返回 `sqlite+aiosqlite:///./chenguang.db`）、`REDIS_*`（本地使用 `fakeredis`）、`MINIO_*`、`LOG_LEVEL`、`LOG_DIR`。`.env` 加载配置为 `.env`（UTF-8），`.env` 被 `.gitignore` 忽略，不提交真实生产密钥。

### 10.2 配置项行为表

| 配置 | 默认值（代码） | 生效位置 | 生产环境要求 |
|---|---|---|---|
| `APP_NAME` | `MyApp` | FastAPI title、启动日志 | 可自定义（示例 `辰光Agent`） |
| `APP_ENV` | `development` | `is_production` 判定；启动日志 | 设为 `prod` 或 `production` 进入生产模式；`dev`/`development`/`local` 等为非生产 |
| `APP_DEBUG` | `True` | FastAPI `debug`、SQLAlchemy `echo` | 生产建议关闭 |
| `JWT_SECRET_KEY` | `dev-insecure-jwt-secret-please-change` | JWT 签发/校验 | 必须非空且不能是 `dev-insecure-jwt-secret-please-change` 或 `replace-with-your-own-jwt-secret`，否则拒绝启动 |
| `JWT_ALGORITHM` | `HS256` | 签发/校验算法（解码仅允许该算法） | 不能为空 |
| `JWT_EXPIRE_MINUTES` | `30` | 签发 `exp = iat + 分钟` | 必须为正整数 |
| `DATABASE_URL`（属性） | `sqlite+aiosqlite:///./chenguang.db` | 引擎、Alembic | 当前代码固定 SQLite；生产 MySQL 需改造配置（不在本次后端交付范围） |
| `LOG_LEVEL` / `LOG_DIR` | `DEBUG` / `logs` | loguru 输出与文件轮转 | 按部署环境调整 |

### 10.3 生产环境注意事项

1. 通过环境变量注入高强度随机 `JWT_SECRET_KEY`，禁止沿用 `.env.example` 占位值与代码默认值；
2. `APP_ENV=prod` 或 `production` 后，`/docs`、`/redoc`、`/openapi.json` 自动关闭（404）；
3. 应用工厂 `create_app()` 与 `lifespan` 双重校验，配置不合格直接启动失败（`ValueError` 中文提示包含 `JWT_SECRET_KEY`）；
4. 生产使用真实 Redis 时需替换 `src/infra/redis_cache.py` 的 fakeredis 实现（当前本地开发实现，不在本次 RBAC 改动范围）；
5. 多 worker 场景下 fakeredis 不共享验证码状态，需真实 Redis；
6. 修改 `JWT_SECRET_KEY` 或 `JWT_ALGORITHM` 会使已签发 token 全部失效，需安排重新登录。

---

## 11. 验证要点与测试覆盖摘要

### 11.1 真实测试结果（引用 `TEST_REPORT.md`）

- 执行命令：`d:/测试1/.venv/Scripts/python.exe -m pytest`
- 结果：**collected 490，485 passed，5 skipped，0 failed，耗时 68.15s（0:01:08），退出码 0**。
- 跳过项：`test_rbac_route_matrix.py::test_operator_behavior_per_route` 的 4 条公开路由按设计跳过；`test_file_uploader.py::test_upload` 因未配置 MinIO 测试环境变量（凭据/源文件）或服务不可用而跳过。

| 测试文件 | 通过 | 跳过 | 失败 | 覆盖重点 |
|---|---:|---:|---:|---|
| `test/test_rbac_auth.py` | 61 | 0 | 0 | 验证码、登录错误码与载荷、JWT 配置化、生产拒启与文档关闭、源码/日志安全、登录态校验（缺失/非法/过期/篡改/算法/用户/禁用/旧 tv） |
| `test/test_rbac_me.py` | 33 | 0 | 0 | `/users/me` 角色摘要与权限聚合（44/9/空/去重/实时）、改密校验顺序、边界、同秒旧 token 失效 |
| `test/test_rbac_users.py` | 30 | 0 | 0 | 用户管理 7 个接口权限矩阵、重复用户名/邮箱、角色分配覆盖与实时生效、删除保护与级联、超长/非法字符密码拒绝 |
| `test/test_rbac_roles.py` | 27 | 0 | 0 | 角色 7 个接口权限、重复 code、更新字段边界、admin 不可删、权限分配实时生效、多角色并集、超管放行 |
| `test/test_rbac_permissions.py` | 54 | 0 | 0 | 权限 6 个接口权限、29 组非法编码与 9 种合法动词、重复冲突、更新不改 code、删除级联与立即失权 |
| `test/test_rbac_route_matrix.py` | 234 | 4 | 0 | 78 条路由内省归类、编码清单/无通配/无废弃、匿名/operator/admin 逐路由参数化行为 |
| `test/test_rbac_business_permissions.py` | 7 | 0 | 0 | 6 个业务模块 operator 只读放行/写 403，admin 代表性 CRUD、发布/回滚、启停、测试 |
| `test/test_rbac_seed_upgrade.py` | 16 | 0 | 0 | 空库全量初始化、存量升级、闸门 no-op、数值版本、缺表缺列中文错误、CLI、bootstrap 四情况 |
| `test/test_rbac_cascades.py` | 5 | 0 | 0 | SQLite `PRAGMA foreign_keys=ON`、RBAC 关联级联、业务外键 CASCADE/SET NULL |
| `test/test_rbac_errors.py` | 7 | 0 | 0 | BizException、Starlette 401/403/404/405、参数校验中文与不回显敏感值、全局 401/403/400 |
| 原有测试（`test_jwt.py` 3、`test_password.py` 5、`test_async_sample.py` 1、`test_sample.py` 2、`test_file_uploader.py` 0 通过/1 跳过） | 11 | 1 | 0 | 一期回归；`test_jwt.py` 改为配置化密钥等价断言；上传示例改为环境变量控制，未配置时跳过 |
| **合计** | **485** | **5** | **0** | — |

### 11.2 测试隔离方案

- 会话级自动夹具 `_guard_dev_database` 记录测试前后 `d:/测试1/chenguang.db` 的大小与 `mtime_ns`，变化即失败（实际结果未变化，见 `TEST_REPORT.md` 第 6 节）。
- 每个 API 测试在系统临时根目录 `rbac_pytest_*`（`tempfile.mkdtemp`，不绑定盘符）创建独立 SQLite 文件并启用外键；测试结束删除文件与临时根目录。
- 通过 `app.dependency_overrides` 覆盖 `src.infra.database.get_db`（独立引擎/会话工厂）与 `src.infra.redis_cache.get_redis_client`（独立 fakeredis）；测试前后恢复覆盖。
- 每个测试前后清理 `get_settings.cache_clear()`，避免配置类测试（环境变量、`APP_ENV`、JWT 配置）互相串扰。
- `init_data.py --rbac-upgrade` CLI 测试在系统临时工作目录运行（该目录含临时 `.env` 与 `chenguang.db`）；`bootstrap_db.py` 测试把脚本、`init_data.py`、`alembic.ini`、`alembic/` 复制到系统临时目录，`PYTHONPATH` 指向仓库 `src`，不触碰仓库根数据库。
- `pytest.ini`：`pythonpath = .`、`testpaths = test`、`asyncio_mode = auto`、`asyncio_default_fixture_loop_scope = function`。

### 11.3 验收标准（后端部分）对照

| AC | 覆盖方式 | 结果 |
|---|---|---|
| AC-01 | `test_rbac_route_matrix.py` 逐路由匿名请求（78 条）+ `test_rbac_auth.py` 公开接口测试 | 通过 |
| AC-02 | `test_rbac_auth.py` 验证码 10001/10002、用户不存在 10002、密码错误 10003、禁用 10004、成功返回 `access_token`/`token_type` | 通过 |
| AC-03 | `test_rbac_me.py` admin 44 项 + `is_superuser=true`、operator 9 项、无重复、无角色空数组、角色摘要不含权限明细 | 通过 |
| AC-04 | `test_rbac_me.py` 原密码错误优先、6–32 边界、纯空白、相同密码、成功后新密码登录、旧 token 立即 401、旧密码 10003、同秒连续场景 | 通过 |
| AC-05 | `test_rbac_route_matrix.py`（operator 45 条写/测试/操作路由 403，27 条只读放行）+ 各管理 API 测试 + 业务模块测试 | 通过 |
| AC-06 | `test_rbac_roles.py` 超管无角色权限仍放行；`test_rbac_me.py` 超管返回权限表全部编码 | 通过 |
| AC-07 | `test_rbac_users.py` 角色分配实时生效、`test_rbac_roles.py` 角色权限调整实时生效、`test_rbac_me.py` 实时反映 | 通过 |
| AC-08 | `test_rbac_route_matrix.py` 内省 78 条路由与 PRD 矩阵完全一致、编码全部属于 44 项清单、无通配/废弃 | 通过 |
| AC-09 | `test_rbac_seed_upgrade.py` 空库 44 项、admin/operator 权限、6 项清理、自定义保留、名称覆盖保护、幂等、闸门不复活、CLI、bootstrap 四情况 | 通过 |
| AC-12 | `test_rbac_auth.py` 无 print/无硬编码密钥、密钥/算法/有效期配置生效、生产拒启、生产关闭文档路由、运行日志无明文 token/密码/验证码 | 通过 |
| AC-13 | `test_rbac_users.py` 删除自己 400、删除最后启用超管 400、存在其他启用超管可删、停用超管可删；`test_rbac_roles.py` 删除 admin 角色 400/不可删除 | 通过 |
| AC-14（后端） | 全量 `pytest`：485 passed，5 skipped，0 failed（`test_jwt.py` 更新配置化断言，`test_file_uploader.py` 外部依赖缺失时 skip） | 通过 |
| AC-10 / AC-11 | 前端范围，本次后端测试不覆盖 | — |
