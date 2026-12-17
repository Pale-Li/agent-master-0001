# 验证码模块实施计划书（captcha-plan）

> 文档版本：V1.0　编写日期：2026-12-17　依据：`docs/prd/PROJECT_SPEC_V2.md`（FR-A1、FR-A6、FR-B3、AC-01/02/12）
> 对应代码模块：`src/modules/captcha/`（api/schema/service）；缓存依赖 `src/infra/redis_cache.py`
> 模块定位：登录前置验证码服务。V2 以"保持行为不变 + 日志脱敏 + 明确公开访问边界"为主，不新增业务能力。

---

## 1. 模块定位与范围

### 1.1 目标

| 编号 | 目标 |
|---|---|
| G-C1 | 保持一期验证码生成/校验流程与接口格式不变（图片 base64 + key；校验不匹配/过期语义不变） |
| G-C2 | `GET/POST /captcha` 明确为公开接口，匿名可访问（登录前置流程） |
| G-C3 | 清理验证码明文调试日志（`stored_code`、`captcha.code`），满足日志安全要求 |
| G-C4 | 缓存使用 fakeredis/Redis，5 分钟过期，校验成功后删除（一次性使用，防重放） |
| G-C5 | 登录页验证码加载与刷新体验保持稳定（含异常时的可刷新占位） |

### 1.2 范围

- `GET /api/v1/captcha`：生成 4 位验证码图片并写入缓存，返回 `{key, image}`。
- `POST /api/v1/captcha`：校验 `{key, code}`，成功返回 `true`，失败抛出业务异常。
- 验证码缓存键规范与过期策略。
- 验证码相关日志脱敏。

### 1.3 非范围

- 登录接口编排（见 auth-plan）。
- 图形验证码算法升级、行为验证码、短信/邮箱验证码、滑块验证码。
- 修改验证码有效期/长度等产品规则（保持一期 4 位、5 分钟）。
- 验证码前端页面样式重构（仅保持原型一致性，见 3 章）。

### 1.4 架构约束（已确定）

- 前后端分离：前端 React PC Web 仅通过 HTTP 调用；后端 FastAPI 模块化。
- 模块分层沿用五件套（本模块无 ORM model/repository）：`schema.py`、`service.py`、`api.py`。
- 图片生成使用 `captcha` 库（`ImageCaptcha`），输出 PNG 后 base64 编码为 `data:image/png;base64,...`。
- 缓存：本地 fakeredis 内存实现；接口与 Redis 一致；键带 TTL。

---

## 2. 架构设计

### 2.1 模块分层与依赖

| 层级 | 文件 | 职责 |
|---|---|---|
| API | `src/modules/captcha/api.py` | 路由 `/captcha`（GET 获取、POST 校验），依赖注入 `CaptchaService`（注入 Redis 客户端） |
| Schema | `src/modules/captcha/schema.py` | `CaptchaRead {key, image}`、`CaptchaVerifyRequest {key, code}` |
| Service | `src/modules/captcha/service.py` | `random_code()`、`create_captcha()`、`verify_captcha(captcha)` |
| 缓存依赖 | `src/infra/redis_cache.py` | `get_redis_client()` 返回模块级 Redis/fakeredis 异步客户端 |

依赖方向：captcha api → captcha service → redis 客户端；auth service → captcha service（登录时调用校验）。本模块不依赖 user/role 等业务模块。

### 2.2 核心流程

获取验证码（`GET /api/v1/captcha`）：

1. 生成 4 位随机码（大写字母 + 数字，`0→O`、`1→I`、`5→S` 混淆字符替换）。
2. 生成 UUID 作为 `captcha_id`（返回给前端的 `key`）。
3. 缓存写入：`captcha:{captcha_id} = code`，TTL 300 秒。
4. 生成 162×54 的 PNG 验证码图片，转 base64 拼接为 data URL。
5. 返回统一响应 `{code: 200, message: "success", data: {key, image}}`。

校验验证码（`POST /api/v1/captcha`，同时被登录流程内部复用）：

1. 以 `captcha:{key}` 读取缓存；不存在 → 业务异常"验证码不存在或已过期"（沿用一期错误码 10001）。
2. 忽略大小写比较；不匹配 → 业务异常"验证码错误"（沿用一期错误码 10002，与服务端现有常量保持一致）。
3. 匹配成功 → 删除该缓存键（一次性消费）→ 返回 `true`。
4. **日志要求**：移除打印明文 `stored_code`、`captcha.code` 的调试输出（V2 FR-A6）。

### 2.3 接口与权限矩阵

| 方法 | 路径 | 访问要求 | 说明 |
|---|---|---|---|
| GET | `/api/v1/captcha` | 公开 | 匿名可访问；返回 `{key, image}` |
| POST | `/api/v1/captcha` | 公开 | 匿名可访问；请求 `{key, code}`，返回布尔 |

- 不添加 `get_current_user` 或 `require_permission` 依赖（登录前置流程必须公开）。
- 错误码约定：保持一期验证码相关业务错误码，不因 V2 改动；`ResponseSchema[CaptchaRead]` 外层结构保持不变。

### 2.4 缓存与安全设计

| 项 | 设计 |
|---|---|
| 键格式 | `captcha:{uuid}`，前缀常量统一维护 |
| 过期 | 300 秒（5 分钟），过期自动失效 |
| 一次性 | 校验成功后立即删除；校验失败是否删除保持一期行为（不删除，可重试） |
| 大小写 | 比较时统一忽略大小写 |
| 明文日志 | V2 移除所有验证码明文与缓存值打印；不写入日志文件 |
| 防暴力破解 | 一期无额外限流；V2 不新增（非目标），但依赖 5 分钟过期与一次性消费 |

### 2.5 失败与异常处理

| 场景 | 行为 |
|---|---|
| `key` 不存在/过期 | 业务异常 code=10001，message="验证码不存在或已过期" |
| `code` 不匹配 | 业务异常 code=10002，message="验证码错误"（沿用一期） |
| 图片生成异常 | 返回系统错误，由全局异常处理器兜底；不泄露堆栈到响应 |
| 缓存不可用 | 本地 fakeredis 无外部依赖；真实 Redis 不可用时报系统错误，不降级为"跳过验证" |
| 前端获取失败 | 登录页验证码区展示刷新占位，用户可点击重试；不阻塞用户名/密码输入 |

> 错误码复用说明：验证码错误的 `10002` 与登录场景"用户不存在"的 `10002` 是既有代码中的复用（见 auth-plan 与一期 `auth/service.py`）。V2 不修改错误码（AC-02 要求保持一期错误码），前端以 `message` 区分展示，测试分别断言验证码错误与用户不存在两个场景。

---

## 3. UI 设计（静态原型）

### 3.1 原型清单

| 原型文件 | 位置 | 内容 |
|---|---|---|
| `docs/ui/v10_login.html` | 登录页（与 auth-plan / frontend-shell-plan 共用） | 验证码输入区、图片展示区、刷新按钮、加载与失败态 |
| 现有 `v1`–`v9` 原型 | 其他页面 | 不涉及验证码 |

### 3.2 登录页验证码区域设计

```text
验证码  [ 请输入验证码           ]  ┌──────────┐  [⟳]
                                   │ 验证码图片 │
                                   └──────────┘
        点击验证码图片可刷新
```

| 元素 | 设计 |
|---|---|
| 输入框 | 4 位字符，`maxLength=4`，自动去首尾空格，`autocomplete=off` |
| 图片区 | 约 112×40px，圆角边框；点击图片或右侧刷新按钮重新请求 `GET /captcha` |
| 加载态 | 请求中显示旋转图标，禁用重复提交刷新 |
| 空/失败态 | 显示刷新图标占位，点击可重试 |
| 错误提示 | 登录提交后若返回验证码错误/过期，表单错误条展示 message，并自动刷新验证码 |
| 成功行为 | 验证码随登录请求提交一次即被消费；登录失败后自动重新获取新验证码 |

### 3.3 交互与视觉规范

- 配色沿用登录页设计令牌：主色 `#2563EB`、边框 `#E2E8F0`、错误 `#EF4444`。
- 仅 PC 布局（登录卡片居中，宽度约 448px）。
- 图片带 `alt="验证码"`；刷新按钮具备可读 `title`/标签，支持键盘操作。
- Mock 模式下前端自生成文字验证码的现状保持不变（不纳入 V2 权限验收范围）。

---

## 4. 数据库设计

### 4.1 概念模型（类图）

```mermaid
classDiagram
    class CaptchaChallenge {
      +string key
      +string code
      +int ttlSeconds
      +generate() void
      +verify(inputCode) bool
    }
    class CaptchaImage {
      +string dataUrl
      +int width
      +int height
    }
    class RedisCache {
      +set(key, value, ttl)
      +get(key) string
      +delete(key)
    }
    CaptchaChallenge "1" --> "1" CaptchaImage : 生成
    CaptchaChallenge --> RedisCache : 存储/读取/删除
    note "验证码为短生命周期缓存实体，不落关系数据库，无 ORM 表"
```

### 4.2 物理模型（ER 图）

本模块**无关系数据库实体表**，数据仅存于缓存层（fakeredis/Redis）。

```mermaid
erDiagram
    REDIS_KEY_CAPTCHA {
      string key PK "captcha:{uuid}"
      string value "4位验证码明文"
      int ttl_seconds "300"
    }
    USERS {
      bigint id PK
      varchar username UK
    }
```

| 存储项 | 类型 | 说明 |
|---|---|---|
| 键 | `captcha:{uuid}` | `uuid` 为前端持有的 `key` |
| 值 | 4 位字符串 | 大写字母+数字，替换易混淆字符 |
| TTL | 300 秒 | 到期自动清除 |
| 数据库表 | 无 | 不新增 Alembic 迁移，不修改任何表结构 |
| 种子数据 | 无 | 不涉及 |

### 4.3 迁移与升级

- 无数据库结构迁移。
- 若从一期升级：无需数据修复；既有登录流程与前端调用保持不变。

---

## 5. 实施任务拆解

| 编号 | 任务 | 产出 | 依赖 |
|---|---|---|---|
| C-01 | 接口与权限归类确认 | 确认 `GET/POST /captcha` 标注为公开接口（不接入 `require_permission`），纳入 AC-08 路由矩阵测试白名单 | platform-plan P-05 |
| C-02 | 服务逻辑保持与审查 | 核对 `random_code`/`create_captcha`/`verify_captcha` 行为与错误码保持一期；确认一次性消费与 5 分钟过期 | 无 |
| C-03 | 日志脱敏 | 移除 `stored_code` 与 `captcha.code` 明文打印；确认无其他验证码输出 | auth-plan A-06 |
| C-04 | 登录页验证码原型修订 | `docs/ui/v10_login.html` 中验证码输入/图片/刷新/加载/错误态规格（实现阶段交付） | 无 |
| C-05 | 验证码测试方案 | 生成成功并返回 data URL、错误/过期/大小写不敏感/成功后不可复用、公开访问、日志无明文用例 | C-01~C-03 |

---

## 6. 测试与验收

| 验收编号 | 验证要点 |
|---|---|
| AC-01 | 匿名 `GET /captcha`、`POST /captcha` 正常响应，不返回 401 |
| AC-02 | 通过登录接口验证：验证码不存在/过期、验证码错误按一期错误码返回；正确验证码登录成功 |
| AC-12 | 运行日志/控制台不出现验证码明文（`stored_code`、`captcha.code` 等） |

验证码专项用例：

1. `GET /api/v1/captcha` 返回 `code=200`，`data.key` 为 UUID，`data.image` 以 `data:image/png;base64,` 开头且可解码为 PNG。
2. `POST /api/v1/captcha` 正确 code（大小写混合）返回 `true`；同一 key 再次校验返回"不存在或已过期"。
3. 错误 code 返回业务错误（沿用一期码 10002 与提示"验证码错误"；与登录"用户不存在"同为 10002 时，AC-02 测试分别按提示语义断言，不混用）。
4. 不存在的 key 返回业务错误（沿用一期码与提示）。
5. TTL 行为：验证码过期后校验失败（可通过 fakeredis 时间推进或等待进行验证）。
6. 匿名访问不触发 401/403；接口未被误加权限依赖。
7. 日志抓取：完整生成与校验流程日志中检索不到验证码明文。

---

## 7. 风险与注意事项

| 风险 | 缓解 |
|---|---|
| 给验证码接口误加登录/权限依赖导致无法登录 | 明确列入公开接口白名单；路由矩阵测试校验 |
| 清理调试日志时误删错误码语义 | 保留 `BizException` 错误码与提示不变，仅删除 `print` |
| 本地 fakeredis 多 worker 下验证码不共享 | 本地单进程 uvicorn 场景无影响；生产需真实 Redis（既有约束） |
| 验证码过期时间与登录耗时冲突 | 保持 5 分钟有效期；前端错误后自动刷新验证码 |
| 图片生成依赖缺失或版本问题 | 依赖清单已包含 `captcha` 与 `pillow`；启动依赖检查覆盖 |

---

## 8. 交付物清单

- 本次交付为计划文档，不包含实现代码或原型 HTML 文件
- 本文档：`docs/design/plans/captcha-plan.md`
- 关联文档：`auth-plan.md`（登录调用验证码）、`frontend-shell-plan.md`（登录页交互）、`platform-plan.md`（公开接口归类与日志规范）
- 实现阶段（非本次）：验证码日志脱敏、登录页验证码原型修订、验证码接口与安全测试
