# RBAC V2 后端实现文档（docs/implements/rbac）

| 项目 | 内容 |
|---|---|
| 需求基线 | [`docs/prd/PROJECT_SPEC_V2.md`](../../prd/PROJECT_SPEC_V2.md)（V2.0，FR-A / FR-B / FR-B3 矩阵 / FR-B4 清单 / FR-B5 / FR-B6 / 第 5 章 / 第 7 章 AC-01~AC-14 后端部分） |
| 设计依据 | 计划书：[`platform-plan.md`](../../design/plans/platform-plan.md)、[`auth-plan.md`](../../design/plans/auth-plan.md)、[`user-plan.md`](../../design/plans/user-plan.md)、[`role-plan.md`](../../design/plans/role-plan.md)、[`permission-plan.md`](../../design/plans/permission-plan.md) 及各业务模块计划书；数据库设计：[`DATABASE_DESIGN.md`](../../design/db/DATABASE_DESIGN.md) |
| 实现依据 | 仓库当前 `src/`、`init_data.py`、`bootstrap_db.py`、`alembic/`、`.env.example`、`pytest.ini`、`test/` 实际代码与测试 |
| 测试依据 | [`TEST_REPORT.md`](./TEST_REPORT.md)（485 passed, 5 skipped, 0 failed, 68.15s） |
| 文档角色 | rbac-document-agent |
| 文档日期 | 2026-12-21 |
| 交付范围 | **仅后端** RBAC V2（认证补强 + 功能权限授权 + 数据迁移 + 种子/存量升级）；前端 `app/` 属 FR-C，不在本次后端文档与交付范围内 |

---

## 1. 模块概览

### 1.1 本期目标（与 PRD 1.2 对应）

| 编号 | 目标 | 实现落点 |
|---|---|---|
| G1 | 认证补强：配置化 JWT、修改密码、当前用户权限信息、日志脱敏 | `src/core/config.py`、`src/utils/jwt_utils.py`、`src/core/deps.py`、`src/modules/auth/`、`src/modules/user/`、`src/core/exceptions.py` |
| G2 | 授权落地：用户 → 角色 → 权限编码，覆盖全部模块接口，未授权一律拒绝 | `src/core/permissions.py`、`src/core/deps.py`（`require_permission`）、全部 `src/modules/*/api.py` |
| G3 | 前端权限感知（由前端负责，未纳入本次后端交付） | `app/`（FR-C，另见 README 第 5 节） |
| G4 | 智能助手（三期预留，本期不实现、不定义） | 仅 PRD 占位，无后端代码 |
| — | 种子与存量库升级、数据库迁移 | `init_data.py`、`bootstrap_db.py`、`alembic/versions/e1f2a3b4c5d6_v2_rbac_token_version_and_system_meta.py`、`src/modules/system_meta/` |

### 1.2 范围（In Scope）

1. **认证（FR-A）**：`POST /api/v1/auth/login` 保持一期流程并新增 `tv` 载荷；JWT 密钥/算法/有效期配置化；生产环境默认/空密钥拒绝启动；生产环境关闭 `/docs`、`/redoc`、`/openapi.json`；`GET /api/v1/users/me` 返回角色摘要与去重权限编码；新增 `PUT /api/v1/users/me/password`，改密后旧 token 立即失效；日志脱敏。
2. **授权（FR-B）**：44 项 `资源:操作` 权限编码集中定义；78 条路由全部显式归类（公开 4、登录即可 2、权限编码 72）；`require_permission` 依赖显式注入；超管放行 + 角色权限并集精确匹配 + 权限变更实时生效；统一 401/403/400 响应外层。
3. **RBAC 自身管理保护（FR-B5）**：内置 `admin` 角色不可删除、`code` 不可修改；不能删除当前登录用户；不能删除最后一个启用中的超级管理员；角色/权限/用户关联删除由外键级联解除（SQLite 启用 `PRAGMA foreign_keys=ON`）。
4. **数据模型与迁移（第 5 章）**：`users.token_version` 列、`system_meta` 表、Alembic revision `e1f2a3b4c5d6`。
5. **种子与存量升级（第 5.2 节）**：空库全量初始化与存量库一次性幂等升级（`rbac_seed_version = "2"` 闸门），清理 6 项废弃内置编码，保留自定义权限/角色/存量用户，`bootstrap_db.py` 四路径引导。

### 1.3 不在本期范围（Out of Scope）

- 前端 `app/` 的权限上下文、菜单/路由/按钮控制、无权限页、403 提示（FR-C / AC-10 / AC-11 前端部分）。
- 数据权限/行级权限、SSO/第三方登录、多因素认证、刷新令牌、服务端登出黑名单、在线会话管理。
- 用户资料编辑、启用/禁用用户、管理员重置他人密码等接口。
- 对话日志、数据统计、API 密钥、审计日志、告警规则、系统配置等尚无后端模块页面的权限接入。
- 前端 Mock 模式（`VITE_USE_MOCK=true`）下的权限控制。
- 智能助手（FR-D，三期）。

---

## 2. 文档索引与快速导航

| 文件 | 内容 | 适合读者 |
|---|---|---|
| [`README.md`](./README.md)（本文） | 模块概览、范围、文档索引、需求/设计对应关系、验证方式、已知边界 | 所有人 |
| [`IMPLEMENTATION.md`](./IMPLEMENTATION.md) | 架构分层、44 项权限常量与编码规范、授权判定流程、78 接口权限矩阵、认证增强、自身管理保护、数据模型与迁移、种子/存量升级、配置项、测试覆盖摘要 | 后端开发、测试、代码评审 |
| [`API.md`](./API.md) | 通用约定与错误码、认证/验证码/用户/角色/权限接口逐一说明、业务模块接口权限矩阵、运行与验收步骤、AC-01~AC-14 对照 | 前端联调、测试、验收人员 |
| [`TEST_REPORT.md`](./TEST_REPORT.md) | 后端单元测试范围、隔离方案、用例清单、真实执行结果（485 passed, 5 skipped, 0 failed, 68.15s） | 测试、验收人员 |

快速跳转：

- 权限清单与编码规范 → [IMPLEMENTATION.md 第 3 章](./IMPLEMENTATION.md#3-权限常量与编码规范)
- 授权判定流程（401 / 403 / 超管 / 实时生效） → [IMPLEMENTATION.md 第 4 章](./IMPLEMENTATION.md#4-授权判定流程)
- 78 条接口权限矩阵 → [IMPLEMENTATION.md 第 5 章](./IMPLEMENTATION.md#5-接口权限矩阵)
- 认证增强与统一错误响应 → [IMPLEMENTATION.md 第 6 章](./IMPLEMENTATION.md#6-认证增强)
- 数据迁移 → [IMPLEMENTATION.md 第 8 章](./IMPLEMENTATION.md#8-数据模型与迁移)
- 种子与存量库升级 → [IMPLEMENTATION.md 第 9 章](./IMPLEMENTATION.md#9-种子与存量库升级)
- 接口请求/响应/错误码 → [API.md 第 2~7 章](./API.md#2-认证与验证码)
- 运行与验收步骤 → [API.md 第 8 章](./API.md#8-运行与验收步骤)

---

## 3. 需求、计划、数据库设计与实现对应关系

| 需求/设计条目 | 计划/设计文档 | 实际实现位置 | 本目录说明 |
|---|---|---|---|
| FR-A1 登录 | `auth-plan.md` | `src/modules/auth/api.py`、`src/modules/auth/service.py`、`src/modules/captcha/` | IMPLEMENTATION 6.4；API 2.1~2.3 |
| FR-A2 JWT 配置化、生产拒启 | `auth-plan.md`、`platform-plan.md` P-01/P-02 | `src/core/config.py`、`src/utils/jwt_utils.py`、`src/main.py`、`.env.example` | IMPLEMENTATION 6.1、6.2、6.3、10；API 8 |
| FR-A3 `/users/me` 角色与权限 | `user-plan.md` | `src/modules/user/api.py`、`service.py`、`schema.py`；`src/core/permissions.py:collect_permission_codes` | IMPLEMENTATION 3.4、3.5、5.2；API 3.1 |
| FR-A4 修改密码、旧 token 失效 | `user-plan.md`、`auth-plan.md` 2.6 | `src/modules/user/service.py:change_password`、`src/modules/user/model.py:token_version`、`src/core/deps.py` | IMPLEMENTATION 6.6；API 3.2 |
| FR-A5 登录态校验 | `auth-plan.md`、`platform-plan.md` P-06/P-07 | `src/core/deps.py:get_current_user`、`src/utils/jwt_utils.py` | IMPLEMENTATION 4.1；API 1.2、1.3 |
| FR-A6 公开接口与日志安全 | `auth-plan.md` 2.7、`platform-plan.md` P-05/P-09 | `src/main.py`、`src/modules/auth/service.py`、`src/core/deps.py`、`src/modules/captcha/service.py`、`src/middlewares/logging.py` | IMPLEMENTATION 6.2、6.7 |
| FR-B1 权限编码规范 | `permission-plan.md`、`platform-plan.md` P-03 | `src/core/permissions.py`、`src/modules/permission/service.py` | IMPLEMENTATION 3；API 1.3、6.2 |
| FR-B2 授权判定规则 | `platform-plan.md` P-04 | `src/core/deps.py:require_permission`、各 `src/modules/*/api.py` | IMPLEMENTATION 4；API 1.2、1.3 |
| FR-B3 接口权限矩阵（78） | PRD 4.2.3、各模块计划书 2.2 | 11 个模块 `api.py` + `src/main.py` | IMPLEMENTATION 5；API 2~7 |
| FR-B4 权限清单（44） | PRD 4.2.4、`permission-plan.md` | `src/core/permissions.py:PERMISSION_CATALOG`、`init_data.py` | IMPLEMENTATION 3.1~3.2 |
| FR-B5 RBAC 自身管理保护 | `role-plan.md`、`user-plan.md`、`platform-plan.md` P-13 | `role/service.py`、`user/service.py`、`src/infra/database.py` | IMPLEMENTATION 7 |
| FR-B6 统一错误响应 | `platform-plan.md` P-08 | `src/core/exceptions.py`、`src/main.py` | IMPLEMENTATION 6.8；API 1.3 |
| 第 5 章 数据模型与迁移 | `platform-plan.md` 4.3/P-12、`DATABASE_DESIGN.md` | `src/modules/user/model.py`、`src/modules/system_meta/model.py`、`alembic/versions/e1f2a3b4c5d6_*.py`、`alembic/env.py` | IMPLEMENTATION 8 |
| 第 5.2 节 种子与存量升级 | `platform-plan.md` 4.4/P-10/P-11 | `init_data.py`、`bootstrap_db.py` | IMPLEMENTATION 9；API 8.3 |
| FR-C 前端权限控制 | `frontend-shell-plan.md` | `app/`（不在本次后端交付范围） | README 1.3、API 8.6 |
| FR-D 智能助手 | PRD 4.4 | 无实现（三期预留） | README 1.3 |

---

## 4. 交付物与关键事实速览

### 4.1 后端交付物（仓库现状）

| 类别 | 文件/目录 |
|---|---|
| 公共常量与依赖 | `src/core/permissions.py`、`src/core/deps.py`、`src/core/config.py`、`src/core/exceptions.py` |
| JWT 工具 | `src/utils/jwt_utils.py` |
| 数据库基础设施 | `src/infra/database.py`（SQLite `PRAGMA foreign_keys=ON`） |
| 平台元数据模型 | `src/modules/system_meta/model.py` |
| 模块改造 | `src/modules/auth/`、`captcha/`、`user/`、`role/`、`permission/`、`provider/`、`model/`、`prompt/`、`knowledge/`、`tool/`、`agent/` 的 `api.py`（及 user/role/permission 的 service/model/schema/repository） |
| 应用入口 | `src/main.py`（异常处理器、生产关闭文档路由、启动 JWT 校验） |
| 迁移 | `alembic/env.py`、`alembic/versions/e1f2a3b4c5d6_v2_rbac_token_version_and_system_meta.py` |
| 种子与引导 | `init_data.py`（`full_initialize` / `upgrade_rbac_if_needed` / `--rbac-upgrade`）、`bootstrap_db.py` |
| 配置示例 | `.env.example` |
| 测试 | `pytest.ini`、`test/conftest.py`、`test/rbac_constants.py`、`test/rbac_test_utils.py`、`test/test_rbac_*.py`、更新后的 `test/test_jwt.py`、`test/test_password.py`、`test/test_file_uploader.py` |
| 测试报告 | `docs/implements/rbac/TEST_REPORT.md` |
| 实现/接口文档 | `docs/implements/rbac/README.md`、`IMPLEMENTATION.md`、`API.md` |

### 4.2 关键数字（与代码/测试一致）

| 项 | 数值 | 核对来源 |
|---|---|---|
| 后端路由总数（含 `/health`，排除 `/docs`、`/redoc`、`/openapi.json`） | 78 | `src/main.py` + 11 个模块路由器；`test/rbac_constants.py:ROUTE_MATRIX` 断言 78 |
| 公开接口 / 登录即可 / 权限编码 | 4 / 2 / 72 | `test/test_rbac_route_matrix.py` 断言 |
| V2 权限编码清单 | 44 | `src/core/permissions.py:PERMISSION_CATALOG` |
| `operator` 默认只读权限 | 9 | `OPERATOR_PERMISSION_CODES` |
| V2 升级清理的废弃内置编码 | 6 | `DEPRECATED_PERMISSION_CODES` |
| 统一操作动词 | 9 | `ALLOWED_PERMISSION_ACTIONS` |
| 种子版本标记 | `system_meta.rbac_seed_version = "2"` | `init_data.py` |
| Alembic 当前 head | `e1f2a3b4c5d6`（父 revision `d858feccac09`） | `alembic history` |
| 后端测试真实结果 | 490 collected，**485 passed，5 skipped，0 failed**，68.15s | `TEST_REPORT.md` 第 4 节 |

---

## 5. 验证方式

### 5.1 自动化测试

```bash
# 在仓库根目录执行（Windows Git Bash / PowerShell 均可）
d:/测试1/.venv/Scripts/python.exe -m pytest
```

预期：`485 passed, 5 skipped`，退出码 0；跳过项为 4 条公开路由在 operator 矩阵用例中按设计跳过、以及 `test_file_uploader.py::test_upload` 未配置 MinIO 测试环境变量时跳过。详见 [TEST_REPORT.md](./TEST_REPORT.md) 第 4.3 节。

### 5.2 路由与权限矩阵核对

- 测试 `test/test_rbac_route_matrix.py::test_route_matrix_matches_prd_exactly` 递归内省 `app.routes` 的依赖树（`__permission_code__` 与 `get_current_user`），断言 78 条路由与 PRD FR-B3 矩阵逐条一致。
- 测试 `test_route_matrix_codes_all_in_catalog_and_no_wildcard` 断言矩阵使用的权限编码集合与 44 项清单完全相等、无 `*`、无废弃编码。
- 行为参数化：匿名 78 条、operator 74 条（4 条公开路由跳过）、admin 78 条。

### 5.3 文档编写流程与读者视角自查（doc-coauthoring 方法）

本次无交互场景下，按 doc-coauthoring 的三个阶段以仓库事实自答：

1. **上下文收集（自答）**：
   - 文档类型：后端实现说明 + 接口契约 + 验收操作手册；
   - 主要读者：后端开发/评审、前端联调、测试与验收人员；
   - 期望效果：读者不看代码即可确认权限矩阵、调用接口、升级存量库并复现验收；修改代码时可据此核对是否破坏契约；
   - 依据来源：PRD V2（FR-A/FR-B/第 5/7 章）、5 份 RBAC 相关计划书与 6 份业务模块计划书接口/权限章节、`DATABASE_DESIGN.md`、当前 `src/`/`init_data.py`/`bootstrap_db.py`/`alembic/`/`.env.example`/`test/` 实际代码、`TEST_REPORT.md`。
2. **结构细化**：先确立“概览 → 实现原理 → 接口契约 → 运行验收”的阅读路径，再按“公共能力（core）→ 模块接入（api）→ 数据与升级（migration/seed）”拆分 IMPLEMENTATION，按“通用约定 → RBAC 核心接口 → 业务模块权限 → 验收步骤”拆分 API。
3. **读者测试（自答与脚本核对）**：

| 读者可能提出的问题 | 文档中的答案位置 |
|---|---|
| 如何匿名登录、如何获取验证码？ | [API.md 2.2~2.3](./API.md#22-get-apiv1captcha公开)、[API.md 2.1~2.3](./API.md#2-认证与验证码) |
| 为什么 HTTP 状态码是 200 却表示未登录/无权限？ | [API.md 1.1~1.3](./API.md#11-地址与统一响应外层)、[API.md 1.3](./API.md#13-错误码表实际代码) |
| 报错“未登录或 token 已过期”可能由哪些原因触发？ | [IMPLEMENTATION.md 4.1](./IMPLEMENTATION.md#41-get_current_usersrccoredepspy)、[API.md 1.2](./API.md#12-认证方式与-token) |
| `operator` 默认能访问哪些接口？哪些会 403？ | [IMPLEMENTATION.md 3.2](./IMPLEMENTATION.md#32-集合常量与默认角色)、[IMPLEMENTATION.md 5.1](./IMPLEMENTATION.md#51-总览) |
| 新增受保护接口需要做什么？权限编码如何定义？ | [IMPLEMENTATION.md 3.3~3.5](./IMPLEMENTATION.md#33-validate_permission_codecode-规则与中文错误)、[IMPLEMENTATION.md 4.2](./IMPLEMENTATION.md#42-require_permission-依赖工厂) |
| 修改密码后旧 token 为什么立即失效？ | [IMPLEMENTATION.md 6.6](./IMPLEMENTATION.md#66-修改密码流程put-apiv1usersmepassword)、[API.md 3.2](./API.md#32-put-apiv1usersmepassword登录即可) |
| 生产环境如何配置 JWT、文档路由是否会暴露？ | [IMPLEMENTATION.md 6.1~6.2](./IMPLEMENTATION.md#61-jwt-配置项srccoreconfigpyenvexample)、[IMPLEMENTATION.md 10](./IMPLEMENTATION.md#10-配置项说明) |
| 已有的 `chenguang.db` 如何升级、会不会清库？ | [IMPLEMENTATION.md 9.3~9.5](./IMPLEMENTATION.md#93-存量库一次性升级-upgrade_rbac_if_neededdb)、[API.md 8.3](./API.md#83-数据库初始化与存量库升级) |
| 如何运行测试、预期结果是什么？ | [API.md 8.5](./API.md#85-pytest-运行与预期)、[TEST_REPORT.md](./TEST_REPORT.md) |
| 哪些内容不在本次后端交付内？ | [README 1.3](#13-不在本期范围out-of-scope)、[README 第 6 节](#6-已知边界与遗留事项)、[API.md 8.7](./API.md#87-前端与遗留说明) |

**一致性自查（只读脚本，均已执行通过）**：

1. 内省 `app.routes`：实际 78 条路由与 IMPLEMENTATION 第 5 章表格 78 行逐一匹配，公开 4 / 登录即可 2 / 权限编码 72，每行访问要求与内省 `__permission_code__`/`get_current_user` 结果一致；
2. 核对 44 项权限编码、枚举成员、名称、描述与 `PERMISSION_CATALOG` 完全一致；全部权限编码在 IMPLEMENTATION 与 API 中均有覆盖；
3. 核对 API 中 78 条路由均有路径与权限标注，权限业务表第三列与内省权限编码一致；
4. 核对 `src/` 全部 `BizException` 数值错误码与消息文案在 API.md 中均有记载；
5. 核对 11 个模块全部 Pydantic Schema 字段均在 API.md 中出现；
6. 核对四份文档全部 Markdown 相对链接与锚点均有效；
7. 测试结果仅引用 `TEST_REPORT.md` 真实数据（485 passed, 5 skipped, 0 failed, 68.15s）。

自查发现的设计文档/实现差异见第 6 节，文档正文一律以**实际代码与真实测试**为准。

---

## 6. 已知边界与遗留事项

1. **前端不在本次范围**：`app/` 的权限上下文、菜单/路由/按钮控制、无权限页与 403 提示属 FR-C，由前端实现与验收；本目录仅描述后端契约。
2. **开发库 `chenguang.db` 未在本次修改**：测试会话级夹具 `_guard_dev_database` 校验其大小与 `mtime_ns` 未变化（114688 字节，mtime `1797411452`，见 `TEST_REPORT.md` 第 6 节）。本地需通过 `bootstrap_db.py`（或 `start.bat`）按存量库路径完成结构迁移与 RBAC 升级，详见 [API.md 8.3](./API.md#83-数据库初始化与存量库升级)。
3. **存量库自定义角色影响**：升级只清理 6 项废弃内置编码及其关联；自定义角色引用的废弃通配/旧内置编码被清除后即失效，需管理员按 44 项清单重新分配（PRD 5.2）。
4. **`operator` 默认权限可被管理员调整且不复活**：`rbac_seed_version >= 2` 后升级逻辑 no-op，不恢复被移除的权限、不重建被删除的 `operator` 角色/演示账号（PRD 第 9 章第 4 条）。
5. **未实现的业务占位**：`KnowledgeService.retrieval_test` 仍为一期 TODO（直接返回 `None`，响应 `data: null`），V2 仅接入 `knowledge:test` 权限校验；`ProviderService.test_connection` 仍为一期模拟实现（返回 `{"success": true, "message": "连接成功", "latency_ms": 128}` 并更新 `status="connected"`）；`ToolService.test_tool` 仍为一期模拟实现。上述行为不在 V2 改变范围。
6. **`/health` 约定**：位于根路径而非 `/api/v1`，返回裸 JSON `{"status": "ok"}`（非统一外层）；该路由注册在 `create_app()` 工厂内部，因此包括 `create_app()` 返回实例与模块级 `src.main:app` 均包含 `/health`。
7. **错误响应细节**：业务错误 `400/401/403` 与请求参数校验错误均为 HTTP 200 + `code`；未匹配路由 `404` 与方法不允许 `405` 保留对应 HTTP 状态码但响应体仍为统一外层；未处理异常返回 HTTP 500 + `code=500`。
8. **角色/权限更新请求携带不可变字段**：`PUT /roles/{role_id}`、`PUT /permissions/{permission_id}` 的 Schema 不包含 `code`，请求体中的 `code` 字段会被 Pydantic 默认忽略（不会修改数据库 `code`），而非返回参数错误。
9. **显式 V2 变更（已获用户确认）**：全局请求参数校验错误由一期 FastAPI 默认 HTTP 422 调整为 HTTP 200 + `{code: 400, message: 可读中文, data: null}`（全局 `RequestValidationError` 处理器），覆盖全部接口字段校验；用户已于 2026-12-21 确认保留该统一口径，`knowledge-plan.md`、`tool-plan.md` 相关表述已同步更新，相关行为由 `test_rbac_errors.py` 等用例验证。
10. **测试环境说明**：`TEST_REPORT.md` 记录实际执行环境为 Python 3.14.7、pytest 9.0.2，与 `CLAUDE.md` 中“Python 3.13”的通用描述不同（以本机虚拟环境实际版本为准）；测试均使用系统临时目录下的独立 SQLite 与 fakeredis，不访问开发库。
