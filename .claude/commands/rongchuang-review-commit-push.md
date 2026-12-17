---
description: 项目级产物交付工作流：双智能体并行审核 → 用户指定 commit message 本地提交 → 推送 GitHub 远程仓库
argument-hint: [commit message]
---

# rongchuang-review-commit-push

严格按照 `CLAUDE.md` / `AGENTS.md` 的「产物审核、提交与推送工作流」执行以下三个步骤。本次要交付的产物 = 当前任务中新建或修改的全部文件（代码、文档、设计、配置等）。

用户随命令提供的 commit message（可能为空）：`$ARGUMENTS`

## 第一步：双智能体并行审核（必须并行）

在**同一条消息**中并行调用 Agent 工具启动两个相互独立的子智能体，不得让它们共享结论：

1. **AI-Review-Agent**（`subagent_type: ai-review-agent`；若该类型不可用，则用 `general-purpose` 并在提示词中注明角色为 AI-Review-Agent）
   - 提示词核心任务：「**你帮我审查一遍**」。
   - 告知本次产物的文件路径/范围、原始需求与相关文档（如 `docs/prd/PROJECT_SPEC_V2.md`、`CLAUDE.md`）。
2. **My-Review-Agent**（`subagent_type: my-review-agent`；若该类型不可用，则用 `general-purpose` 并在提示词中注明角色为 My-Review-Agent）
   - 提示词核心任务：「**我自己审查一遍**」。
   - 同样告知产物范围、原始需求与相关文档。

处理审查结果：

- 把两个子智能体的**审查结论（通过 / 需修改）和问题清单**汇报给用户。
- 任一子智能体给出"需修改"：逐项修复后，重新并行送审，直到两者都给出"通过"。不要跳过或自行判定通过。
- 若问题需要用户决策，先向用户确认再继续。

## 第二步：本地 git 提交

- 仅在两位审查者都给出"通过"后执行。
- 检查 `git status` 与暂存区内容（必要时 `git status --ignored`），确认不含 `.env`、`app/.env.local`、`chenguang.db`、`logs/` 等敏感/本地文件；已被 `.gitignore` 忽略的文件不得强制加入。
- **仅按路径添加本次产物**：`git add <本次产物文件...>`；**禁止** `git add -A` / `git add .`。用 `git diff --cached --stat` 确认暂存区只包含本次产物。
- 走本工作流时直接在当前分支提交并推送，无需另建 `Feat_xxx` 分支或创建 PR（除非用户另有要求）。
- **commit message 必须由用户指定**：
  - 若 `$ARGUMENTS` 非空 → 原样使用，不得改写。
  - 若为空 → 先询问用户要用的 commit message，得到答复前不要提交。
- 执行 `git commit -m "<用户指定的 commit message>"`。

## 第三步：推送到远程 GitHub 仓库

- 本地提交完成后立即推送：远程 `github`（`https://github.com/Pale-Li/agent-master-0001.git`），推送当前分支（通常为 `master`；若当前不在 `master`，推送当前分支并向用户说明）。
- 若直连 github.com 失败，使用本机可用的代理（`https_proxy`/`http_proxy` 环境变量或 `git -c http.proxy=...`）推送。以当前分支 `BR` 为例：
  `BR=$(git rev-parse --abbrev-ref HEAD); https_proxy=<本机代理> http_proxy=<本机代理> git -c http.proxy=<本机代理> push -u github "$BR"`（本机代理示例：`http://127.0.0.1:7897`，以实际配置为准）
- 推送后用 `git ls-remote github "$BR"`（分支为 `master` 时即 `git ls-remote github master`）核对远程 ref 与本地 `git rev-parse HEAD` 一致，并向用户报告提交哈希、提交文件与推送结果。若推送时使用了代理，校验命令同样带上相同的代理环境变量或 `-c http.proxy=...`。
