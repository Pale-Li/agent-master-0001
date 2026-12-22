# 项目记忆

> 本文件与 `AGENTS.md` 保持同步，是 Claude Code 自动加载的核心项目记忆。

## 仓库指南

### 项目结构与模块组织

**后端 (FastAPI + Python 3.13)** 位于 `src/`：
- `core/` — 共享基础设施：配置 (pydantic-settings)、依赖注入 (`deps.py`：`get_db`、`get_current_user`、`PageParams`)、异常、日志、基类 (Model、Repository、Schema)
- `infra/` — 数据库 (SQLAlchemy 2.0 async)、缓存、MinIO 客户端。本地开发免 Docker：`config.py:DATABASE_URL` 硬编码 `sqlite+aiosqlite:///./chenguang.db`，缓存用 fakeredis（内存实现，接口与 Redis 一致）；`docker/docker-compose.yaml` 仅提供可选的 MySQL/Redis/MinIO 真实服务
- `modules/` — 功能模块 (user、auth、captcha、permission、role、provider、model、prompt、knowledge、tool、agent)，每个模块五件套：`model.py` (ORM)、`schema.py` (Pydantic)、`repository.py`、`service.py`、`api.py`；全部路由挂载在 `/api/v1` 前缀下
- `middlewares/` (LoggingMiddleware)、`utils/` (jwt_utils、password_utils)、`main.py` (应用工厂：lifespan、CORS、路由注册、异常处理器)

**前端 (React 19 + TypeScript + Vite)** 位于 `app/`：
- `src/pages/` 模块页面、`src/services/` API 层 (`VITE_USE_MOCK` 切换 mock/真实)、`src/components/ui/` shadcn/Radix 组件、`src/layouts/` AppLayout（设计稿侧边栏/顶栏）；路径别名 `@/*` → `./src/*`

**引导脚本** (根目录)：`start.bat` 一键启动、`bootstrap_db.py` 建库/迁移/损坏时备份重建、`init_data.py` 演示数据 (幂等)。演示账号 `admin` / `123456`。`start.bat` 必须保持 **GBK 编码 + CRLF 换行**，否则 CMD 解析错乱。

### 构建、测试与开发命令

| 任务 | 命令 |
|------|------|
| 一键启动 (前后端+数据库) | `start.bat` |
| 后端开发服务器 | `uvicorn src.main:app --port 8080 --reload` |
| 前端开发服务器 | `cd app && npm run dev`（本机执行策略禁 npm.ps1 时用 `npm.cmd run dev`） |
| 前端构建 | `cd app && npm run build` |
| 前端代码检查 | `cd app && npm run lint` |
| 运行后端测试 | `pytest` |
| 运行单个测试 | `pytest test/test_jwt.py::test_encode_jwt` |
| 生成数据库迁移 | `alembic revision --autogenerate -m "msg"` |
| 应用数据库迁移 | `alembic upgrade head`（`env.py` 复用 `settings.DATABASE_URL`） |
| 启动可选基础设施 | `docker compose -f docker/docker-compose.yaml up -d` |

### 代码风格与命名约定

**后端 (Python)**：
- 遵循 PEP 8 / PEP 257，必须使用类型提示 (Pydantic v2、SQLAlchemy 2.0 类型化)
- 通过 `Depends` 依赖注入；自定义异常 `BizException(code, message)` (core/exceptions.py)

**前端 (TypeScript/React)**：
- ESLint 扁平配置 (`eslint.config.js`)：`js.configs.recommended`、`tseslint.configs.recommended`、`react-hooks`、`react-refresh`
- TypeScript 严格模式 (`tsconfig.app.json`)：`strict`、`noUnusedLocals`、`noUnusedParameters` 均为 true
- 组件 PascalCase、单文件一组件；服务文件导出单例；API 类型镜像后端 Pydantic Schema

### 测试指南

- 后端：pytest + pytest-asyncio，测试在 `test/`；异步测试需 `@pytest.mark.asyncio` 装饰器（无全局 pytest 配置文件）
- 前端：暂未配置测试运行器 (Vitest/Jest 尚未引入)

### 提交与 PR 规范

提交为单行中文摘要（如 "知识库文件上传完成"、"rbac 模块基础功能完成"）。分支命名 `Feat_xxx`；PR 流程：Fork → 功能分支 → 提交 → 创建 PR。
（注：走下方「产物审核、提交与推送工作流」时，commit message 以用户指定为准，分支与 PR 要求也按该工作流执行，优先于本条约定。）

### 产物审核、提交与推送工作流（项目级公共约定）

本项目以后生成的**所有产物**（代码、文档、设计、配置等）在交付前都必须执行以下三步流程，除非用户明确豁免。任务完成后自动执行本流程，或由用户给出命令 `rongchuang-review-commit-push` 立即执行。

- **触发命令**：`/rongchuang-review-commit-push`（直接给出 `rongchuang-review-commit-push` 即可执行；可在命令后附带 commit message，例如 `/rongchuang-review-commit-push 完成 RBAC 权限校验`）。命令定义文件：`.claude/commands/rongchuang-review-commit-push.md`。
- **第一步：双智能体并行审核**（用 Agent 工具**并行**启动两个子智能体，二者相互独立，不得共享结论）：
  1. **AI-Review-Agent**（`.claude/agents/ai-review-agent.md`）——任务提示：「你帮我审查一遍」。以独立审查者视角全面审查本次产物（正确性、完整性、与需求及已有代码/文档的一致性、安全与风险、可维护性），输出：审查结论（通过 / 需修改）+ 按严重程度排序的问题清单（含位置与修改建议）。
  2. **My-Review-Agent**（`.claude/agents/my-review-agent.md`）——任务提示：「我自己审查一遍」。站在用户/需求方的立场独立审查本次产物（是否满足原始需求与预期、是否符合项目约定、有无遗漏或多余改动、验收标准是否可执行），输出：审查结论（通过 / 需修改）+ 问题清单。
  - 汇总两份审查结果：存在阻塞性问题时先修复，再重新并行送审，直到两个子智能体均给出"通过"；若出现只能由用户决策的问题，先向用户确认。
  - 必须把两位审查者的结论与问题清单汇报给用户。
- **第二步：本地 git 提交**：审查通过后，将本次所有产物提交到本地 git 仓库（`git commit`）。仅按路径添加本次产物：`git add <本次产物文件...>`，**禁止** `git add -A` / `git add .`，避免误纳入无关文件；走本工作流时直接在当前分支提交并推送，无需另建 `Feat_xxx` 分支或创建 PR（除非用户另有要求）。**commit message 必须由用户指定**：调用命令时已附带则直接使用；未附带则先询问用户，不得自行拟定或改写。
- **第三步：推送到远程 GitHub 仓库**：本地提交完成后**必须**推送。远程名 `github`，地址 `https://github.com/Pale-Li/agent-master-0001.git`；推送当前分支（通常为 `master`，若当前在其他分支则推送当前分支并向用户说明）；推送后核对远程 ref 与本地 HEAD 一致。
- **安全要求**：提交前检查 `git status` 与暂存区内容（必要时用 `git status --ignored` 核对），确认不含 `.env`、`app/.env.local`、`chenguang.db` 等 `.gitignore` 已忽略的敏感/本地文件及 `logs/`；已被忽略的文件不得强制加入。若直连 github.com 不通，使用本机可用的代理（通过 `https_proxy`/`http_proxy` 环境变量或 `git -c http.proxy=...` 设置，代理地址以本机实际配置为准，例如 `http://127.0.0.1:7897`）。

### 环境与配置

- 复制 `.env.example` → `.env`；设置经 `BaseSettings` 加载，`core/config.py:get_settings()` 为 `lru_cache` 单例
- 前端：`app/.env.local` 当前设 `VITE_API_BASE=http://localhost:8080/api/v1`、`VITE_USE_MOCK=false`（代码默认值为 `http://localhost:8080/api/v1`，且 USE_MOCK 仅在显式为 `'false'` 时关闭）

### 关键模式

- **Repository 模式**：`BaseRepository[T]` 提供 CRUD + `get_page(offset, limit, keyword, search_fields)`
- **Service 模式**：Repository 之上的薄层，负责 ORM → Pydantic Schema 转换
- **版本控制**：Agent 用语义化版本字符串 (`v1.0`)；发布创建 `AgentVersion` 快照
- **认证**：JWT 置于 `Authorization: Bearer <token>`，在 `deps.py:get_current_user()` 验证
- **分页**：`PageParams` → `PageResult<T>` (items、total、page、page_size)

## Claude Code 配置

- 配置模板：`settings.example.json`，本地生效需 `cp settings.example.json settings.json`
- `settings.example.json` 定义了：
  - `permissions.deny`：拒绝危险操作、读取 `.venv/` `.idea/`
  - `permissions.allow`：允许运行项目解释器、包管理器、git 只读命令
  - `env`：项目所需环境变量（如 PYTHONPATH、NODE_PATH）
- 本地覆盖：编辑 `settings.json`，已在 `.gitignore` 忽略

## 记忆层级

| 优先级 | 文件 | 用途 |
|--------|------|------|
| 1 (最高) | `CLAUDE.md` (根目录) | 项目核心记忆，Claude Code 自动加载 |
| 2 | `.claude/CLAUDE.md` | 扩展记忆 |
| 3 | `~/.claude/CLAUDE.md` | 用户级记忆 |
| 4 | 企业级记忆 | 组织级配置 |

## 相关文件

- `README.md`：项目说明
- `AGENTS.md`：仓库指南（与本文件同步维护，改动需两边一致）
- `settings.example.json`：Claude Code 配置模板
- `.claude/commands/rongchuang-review-commit-push.md`：产物"审核 → 提交 → 推送"工作流命令
- `.claude/agents/ai-review-agent.md`、`.claude/agents/my-review-agent.md`：审核子智能体定义
