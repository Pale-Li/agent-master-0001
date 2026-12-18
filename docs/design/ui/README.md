# 辰光 Agent · UI 原型（Dawn Telemetry）

本目录是「辰光 Agent 企业智能调度台」的静态 UI 原型交付物，共 **35 个独立 HTML 页面**，配一套外置样式与脚本，以及每个页面的高清 PNG 截图（1440 宽 @2x，即 2880 像素宽）。

> 说明：`docs/prd/PROJECT_SPEC_V3.md` 当前仓库中不存在。经确认，本原型基于 `docs/prd/PROJECT_SPEC_V2.md`、`docs/design/plans/*-plan.md` 及 `docs/design/ui/ChenguangAgentDesign.md` 设计实现。后续若补齐 V3 PRD，可在现有设计系统上增量调整。

## 设计概念

**晨光信号台 · Dawn Telemetry** — 面向企业运营与开发者的智能调度台。

- **主题**：商用、科技感，浅冰蓝底色 + 深海军蓝墨色；强调色为天蓝 / 青蓝 / 青绿，告警与危险确认使用琥珀色。全站不使用红色、粉红色及另类高饱和颜色。
- **视觉记忆点**：同心「晨光弧」标志与工作台主视觉中的轨道脉冲图；淡冰蓝侧边栏 + 半透明顶栏；非对称面板布局，避免千篇一律的 SaaS 卡片堆叠。
- **克制的动效**：仅工作台轨道节点有缓慢脉冲、模态/抽屉与 Toast 有出现过渡，并完整支持 `prefers-reduced-motion`。

### 色彩 Token

| Token | 色值 | 用途 |
| --- | --- | --- |
| `--canvas` | `#f2f8fe` | 页面画布（浅冰蓝） |
| `--canvas-deep` | `#e7f2fd` | 分隔带、图表底、次级面 |
| `--paper` | `#ffffff` | 卡片、面板、表格 |
| `--ink` | `#0b2538` | 主文字（深海军蓝） |
| `--ink-2` / `--ink-3` | `#31506a` / `#6b869c` | 次级文字、说明文字 |
| `--line` | `#d3e4f2` | 边框、分割线 |
| `--azure` | `#1565d8` | 主强调色（按钮、选中、主图） |
| `--azure-deep` | `#0e4faf` | 主色悬停 / 深色文字 |
| `--azure-soft` | `#e3f0ff` | 选中态背景、徽标背景 |
| `--cyan` | `#27a9dd` | 渐变辅助色、图表第二色 |
| `--teal` | `#12897f` | 成功 / 通过 / 稳定状态 |
| `--amber` | `#a96a12` | 告警、关注、危险确认（替代红色） |
| `--slate-soft` | `#eaf1f7` | 中性标签底色 |

### 字体排印

- 展示字体 `--font-display`：`Bahnschrift` → `DIN Alternate` → `Segoe UI` → `Microsoft YaHei UI`，用于页面标题、指标数值、品牌字标。
- 正文字体 `--font-body`：`Microsoft YaHei UI` → `PingFang SC` → `Segoe UI`，用于正文、表单、表格。
- 等宽字体 `--font-mono`：`Cascadia Code` → `Consolas`，仅用于密钥、版本号、代码片段，不作小标签装饰。

### 布局与组件

- PC 优先（最小宽度 1280px），内容区最大宽度自适应，左右栅格 + 面板体系；窄于 1240px / 900px 时折叠为单列。
- 侧边栏：分组导航（平台功能 / 系统管理），模型管理含子菜单（模型列表、供应商管理）；底部为用户信息卡。
- 顶栏：面包屑、全局搜索、系统运行状态、管理员/运营视角切换、通知、头像。
- 基础组件：按钮、徽标、标签、表单控件、开关、分段筛选、表格、分页、标签页、模态框、抽屉、Toast、上传区、时间线、权限矩阵、聊天气泡等，全部定义于 `assets/css/main.css`。

## 目录结构

```text
docs/design/ui/
├─ README.md                 本说明文档
├─ ChenguangAgentDesign.md   早期设计文档（保留）
├─ *.html                    35 个静态页面（无内联 CSS / JS / 事件属性）
├─ assets/
│  ├─ css/main.css           全站唯一样式表（含设计 Token 与全部组件样式）
│  └─ js/app.js              全站唯一脚本（导航、角色、弹窗、筛选、聊天等交互）
└─ screenshots/
   ├─ *.png                  35 张整页高清截图（宽 2880px）
```

## 页面清单

直接双击任意 HTML 即可在浏览器中查看，推荐从 [login.html](login.html) 或 [index.html](index.html) 开始。截图均为整页 2x PNG。

### 认证与通用

| 页面 | HTML | 高清截图 |
| --- | --- | --- |
| 登录（含图形验证码） | [login.html](login.html) | [login.png](screenshots/login.png) |
| 工作台 | [index.html](index.html) | [index.png](screenshots/index.png) |
| 个人中心 | [profile.html](profile.html) | [profile.png](screenshots/profile.png) |
| 无权限访问 | [no-permission.html](no-permission.html) | [no-permission.png](screenshots/no-permission.png) |

### Agent 管理

| 页面 | HTML | 高清截图 |
| --- | --- | --- |
| Agent 管理（列表） | [agents.html](agents.html) | [agents.png](screenshots/agents.png) |
| 新建 Agent | [agent-create.html](agent-create.html) | [agent-create.png](screenshots/agent-create.png) |
| Agent 详情 | [agent-detail.html](agent-detail.html) | [agent-detail.png](screenshots/agent-detail.png) |
| 版本历史 | [agent-versions.html](agent-versions.html) | [agent-versions.png](screenshots/agent-versions.png) |
| 运行监控 | [agent-monitor.html](agent-monitor.html) | [agent-monitor.png](screenshots/agent-monitor.png) |
| 对话测试 | [agent-test.html](agent-test.html) | [agent-test.png](screenshots/agent-test.png) |

### 模型管理

| 页面 | HTML | 高清截图 |
| --- | --- | --- |
| 模型列表 | [models.html](models.html) | [models.png](screenshots/models.png) |
| 添加模型 | [model-create.html](model-create.html) | [model-create.png](screenshots/model-create.png) |
| 模型测试 | [model-test.html](model-test.html) | [model-test.png](screenshots/model-test.png) |
| 供应商管理 | [providers.html](providers.html) | [providers.png](screenshots/providers.png) |

### Prompt 管理

| 页面 | HTML | 高清截图 |
| --- | --- | --- |
| Prompt 管理 | [prompts.html](prompts.html) | [prompts.png](screenshots/prompts.png) |
| 新建 Prompt | [prompt-create.html](prompt-create.html) | [prompt-create.png](screenshots/prompt-create.png) |
| 版本历史 | [prompt-versions.html](prompt-versions.html) | [prompt-versions.png](screenshots/prompt-versions.png) |

### 知识库

| 页面 | HTML | 高清截图 |
| --- | --- | --- |
| 知识库列表 | [knowledge.html](knowledge.html) | [knowledge.png](screenshots/knowledge.png) |
| 新建知识库 | [knowledge-create.html](knowledge-create.html) | [knowledge-create.png](screenshots/knowledge-create.png) |
| 知识库详情 | [knowledge-detail.html](knowledge-detail.html) | [knowledge-detail.png](screenshots/knowledge-detail.png) |
| 文档管理 | [knowledge-documents.html](knowledge-documents.html) | [knowledge-documents.png](screenshots/knowledge-documents.png) |
| 分段管理 | [knowledge-segments.html](knowledge-segments.html) | [knowledge-segments.png](screenshots/knowledge-segments.png) |
| 检索测试 | [knowledge-test.html](knowledge-test.html) | [knowledge-test.png](screenshots/knowledge-test.png) |

### 工具管理

| 页面 | HTML | 高清截图 |
| --- | --- | --- |
| 工具列表 | [tools.html](tools.html) | [tools.png](screenshots/tools.png) |
| 注册工具 | [tool-create.html](tool-create.html) | [tool-create.png](screenshots/tool-create.png) |
| 工具详情 | [tool-detail.html](tool-detail.html) | [tool-detail.png](screenshots/tool-detail.png) |

### 运营与数据

| 页面 | HTML | 高清截图 |
| --- | --- | --- |
| 对话日志 | [conversations.html](conversations.html) | [conversations.png](screenshots/conversations.png) |
| 数据统计（使用 / 成本 / 效果） | [analytics.html](analytics.html) | [analytics.png](screenshots/analytics.png) |

### 系统管理

| 页面 | HTML | 高清截图 |
| --- | --- | --- |
| 用户管理 | [system-users.html](system-users.html) | [system-users.png](screenshots/system-users.png) |
| 角色管理 | [system-roles.html](system-roles.html) | [system-roles.png](screenshots/system-roles.png) |
| 权限管理（44 项权限） | [system-permissions.html](system-permissions.html) | [system-permissions.png](screenshots/system-permissions.png) |
| API 密钥 | [system-api-keys.html](system-api-keys.html) | [system-api-keys.png](screenshots/system-api-keys.png) |
| 审计日志 | [system-audit.html](system-audit.html) | [system-audit.png](screenshots/system-audit.png) |
| 告警规则 | [system-alerts.html](system-alerts.html) | [system-alerts.png](screenshots/system-alerts.png) |
| 系统配置 | [system-settings.html](system-settings.html) | [system-settings.png](screenshots/system-settings.png) |

## 交互与模拟数据

所有页面均使用贴近真实业务的模拟数据（Agent、模型、Prompt、知识库、工具、用户、角色、44 项权限、审计日志、告警规则、对话记录、统计数据等）。页面之间通过相对链接互相跳转，主要交互由 `assets/js/app.js` 提供：

- **登录**：Canvas 图形验证码（随机 4 位字符 + 噪点，点击刷新）。演示账号 `admin` / `123456`（管理员）与 `operator` / `123456`（运营人员），登录时校验账号密码与验证码，并按账号进入对应视角；提供「填入演示账号」与密码可见性切换。
- **导航**：当前菜单自动高亮，模型管理分组可展开/收起；侧边栏、顶栏、面包屑均可跳转。
- **角色视角切换**：顶栏「管理员视角 / 运营视角」按钮切换角色。运营视角按 V2 角色定义仅保留 9 项列表查看权限（`user:list`、`role:list`、`permission:list`、`provider:list`、`model:list`、`prompt:list`、`knowledge:list`、`tool:list`、`agent:list`），带 `data-perm` 标记的写操作入口自动隐藏；侧边栏、顶栏与个人中心身份信息同步切换；状态经 `sessionStorage` 在当前标签页内保持。`no-permission.html` 固定以运营人员视角演示缺少 `agent:create`（路由 `/agents/create`）时的拒绝页。
- **表单与权限保护**：新建/编辑表单带模拟提交反馈；修改密码表单校验长度（6–32）、新旧不同、两次一致；用户管理中的当前登录用户（admin）不可删除，点击删除入口会收到琥珀色提示。
- **弹窗 / 抽屉**：发布、删除确认、版本查看、对话详情抽屉等支持按钮关闭、遮罩点击与 Escape 关闭，部分操作关闭后弹出 Toast 反馈。
- **筛选与搜索**：表格关键词搜索、状态分段筛选（审计日志的「成功 / 失败」筛选已绑定行数据）。
- **标签页**：数据统计支持「使用分析 / 成本分析 / 效果评估」三个标签页切换，并可用 `?tab=` 参数直达。
- **测试与聊天**：模型测试、Agent 对话测试、知识库检索测试、对话日志聊天抽屉均提供模拟结果与回复；复制按钮、上传区、测试运行按钮带 Toast 提示。
- **模拟数据口径**：近 7 日调用量 `16,257` 次（工作台与数据统计一致，7 日柱状图合计即此值）；今日调度 `2,846` 次；6 个 Agent 中 3 个运行中、1 个异常、1 个已停用、1 个草稿；模型用量按 38.0% / 24.0% / 20.0% / 18.0% 分布（合计 100%）；供应商模型数量为 OpenAI 2、Anthropic 1、阿里云 1、智谱AI 1、DeepSeek 2。

### 原型边界说明

- 本套产物是**纯静态前端原型**，不连接后端 API，也不替代 `app/` 下的 React 生产实现；按钮中的「保存」「发布」等仅做交互演示。
- `knowledge-test.html` 标明「后端检索接口当前为占位实现（返回 `data: null`）」，与当前后端进度保持一致。
- 所有 CSS 集中于 `assets/css/main.css`，所有 JS 集中于 `assets/js/app.js`；HTML 中无 `<style>`、`<script>` 内联代码、无 `style=""` 属性、无 `onclick` 等内联事件属性。

## 截图规格与复核

- 截图由本机 Chrome（headless 模式，Device Pixel Ratio = 2，视口宽 1440px）整页截取，PNG 宽 2880px；常规页面高度 2560px（1280 CSS px），`agent-create.png` 为长表单整页高度 3654px。
- 全部 35 个页面已检查：无横向溢出、无红色 / 粉色、无内联样式与脚本、内部页面链接均指向已存在的文件。
