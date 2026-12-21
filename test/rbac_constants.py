"""V2 RBAC 验收基线常量（独立于业务代码硬编码，源自 PRD FR-B3 / FR-B4）。

测试用这些常量与实现/数据库进行比对，避免直接引用业务常量导致"自己验证自己"。
"""

from __future__ import annotations

# PRD FR-B4：44 项权限清单（顺序与 PRD 一致）
EXPECTED_PERMISSION_CODES: tuple[str, ...] = (
    "user:list",
    "user:create",
    "user:assign",
    "user:delete",
    "role:list",
    "role:create",
    "role:update",
    "role:delete",
    "role:assign",
    "permission:list",
    "permission:create",
    "permission:update",
    "permission:delete",
    "provider:list",
    "provider:create",
    "provider:update",
    "provider:delete",
    "provider:test",
    "model:list",
    "model:create",
    "model:update",
    "model:delete",
    "prompt:list",
    "prompt:create",
    "prompt:update",
    "prompt:delete",
    "prompt:publish",
    "knowledge:list",
    "knowledge:create",
    "knowledge:update",
    "knowledge:delete",
    "knowledge:upload",
    "knowledge:test",
    "tool:list",
    "tool:create",
    "tool:update",
    "tool:delete",
    "tool:test",
    "agent:list",
    "agent:create",
    "agent:update",
    "agent:delete",
    "agent:publish",
    "agent:operate",
)

assert len(EXPECTED_PERMISSION_CODES) == 44
assert len(set(EXPECTED_PERMISSION_CODES)) == 44

# PRD 3.2：operator 默认 9 项只读权限
OPERATOR_PERMISSION_CODES: frozenset[str] = frozenset(
    {
        "user:list",
        "role:list",
        "permission:list",
        "provider:list",
        "model:list",
        "prompt:list",
        "knowledge:list",
        "tool:list",
        "agent:list",
    }
)

# PRD 5.2：V2 升级仅清理的 6 项一期废弃内置权限
DEPRECATED_PERMISSION_CODES: frozenset[str] = frozenset(
    {
        "user:update",
        "agent:*",
        "model:*",
        "prompt:*",
        "knowledge:*",
        "tool:*",
    }
)

PUBLIC = "public"
LOGIN = "login"
PERMISSION = "permission"

# PRD FR-B3：完整接口权限矩阵（方法, 规范化路径） -> (访问分类, 权限编码)
ROUTE_MATRIX: dict[tuple[str, str], tuple[str, str | None]] = {
    # 认证 / 验证码 / 用户
    ("POST", "/api/v1/auth/login"): (PUBLIC, None),
    ("GET", "/api/v1/captcha"): (PUBLIC, None),
    ("POST", "/api/v1/captcha"): (PUBLIC, None),
    ("GET", "/health"): (PUBLIC, None),
    ("GET", "/api/v1/users/me"): (LOGIN, None),
    ("PUT", "/api/v1/users/me/password"): (LOGIN, None),
    ("GET", "/api/v1/users/search"): (PERMISSION, "user:list"),
    ("GET", "/api/v1/users"): (PERMISSION, "user:list"),
    ("GET", "/api/v1/users/{user_id}"): (PERMISSION, "user:list"),
    ("GET", "/api/v1/users/{user_id}/roles"): (PERMISSION, "user:list"),
    ("POST", "/api/v1/users"): (PERMISSION, "user:create"),
    ("PUT", "/api/v1/users/{user_id}/roles"): (PERMISSION, "user:assign"),
    ("DELETE", "/api/v1/users/{user_id}"): (PERMISSION, "user:delete"),
    # 角色
    ("GET", "/api/v1/roles/search"): (PERMISSION, "role:list"),
    ("GET", "/api/v1/roles/"): (PERMISSION, "role:list"),
    ("GET", "/api/v1/roles/{role_id}"): (PERMISSION, "role:list"),
    ("POST", "/api/v1/roles"): (PERMISSION, "role:create"),
    ("PUT", "/api/v1/roles/{role_id}"): (PERMISSION, "role:update"),
    ("DELETE", "/api/v1/roles/{role_id}"): (PERMISSION, "role:delete"),
    ("PUT", "/api/v1/roles/{role_id}/permissions"): (PERMISSION, "role:assign"),
    # 权限
    ("GET", "/api/v1/permissions/"): (PERMISSION, "permission:list"),
    ("GET", "/api/v1/permissions/search"): (PERMISSION, "permission:list"),
    ("GET", "/api/v1/permissions/{permission_id}"): (PERMISSION, "permission:list"),
    ("POST", "/api/v1/permissions"): (PERMISSION, "permission:create"),
    ("PUT", "/api/v1/permissions/{permission_id}"): (PERMISSION, "permission:update"),
    ("DELETE", "/api/v1/permissions/{permission_id}"): (PERMISSION, "permission:delete"),
    # 模型供应商
    ("GET", "/api/v1/providers"): (PERMISSION, "provider:list"),
    ("GET", "/api/v1/providers/{provider_id}"): (PERMISSION, "provider:list"),
    ("POST", "/api/v1/providers"): (PERMISSION, "provider:create"),
    ("PUT", "/api/v1/providers/{provider_id}"): (PERMISSION, "provider:update"),
    ("DELETE", "/api/v1/providers/{provider_id}"): (PERMISSION, "provider:delete"),
    ("POST", "/api/v1/providers/{provider_id}/test"): (PERMISSION, "provider:test"),
    # 模型
    ("GET", "/api/v1/models"): (PERMISSION, "model:list"),
    ("GET", "/api/v1/models/{model_id}"): (PERMISSION, "model:list"),
    ("POST", "/api/v1/models"): (PERMISSION, "model:create"),
    ("PUT", "/api/v1/models/{model_id}"): (PERMISSION, "model:update"),
    ("DELETE", "/api/v1/models/{model_id}"): (PERMISSION, "model:delete"),
    # Prompt
    ("GET", "/api/v1/prompts"): (PERMISSION, "prompt:list"),
    ("GET", "/api/v1/prompts/{prompt_id}"): (PERMISSION, "prompt:list"),
    ("GET", "/api/v1/prompts/{prompt_id}/versions"): (PERMISSION, "prompt:list"),
    ("POST", "/api/v1/prompts"): (PERMISSION, "prompt:create"),
    ("PUT", "/api/v1/prompts/{prompt_id}"): (PERMISSION, "prompt:update"),
    ("DELETE", "/api/v1/prompts/{prompt_id}"): (PERMISSION, "prompt:delete"),
    ("POST", "/api/v1/prompts/{prompt_id}/publish"): (PERMISSION, "prompt:publish"),
    ("POST", "/api/v1/prompts/{prompt_id}/rollback"): (PERMISSION, "prompt:publish"),
    # 知识库
    ("GET", "/api/v1/knowledge-bases"): (PERMISSION, "knowledge:list"),
    ("GET", "/api/v1/knowledge-bases/{kb_id}"): (PERMISSION, "knowledge:list"),
    ("GET", "/api/v1/knowledge-bases/{kb_id}/documents"): (PERMISSION, "knowledge:list"),
    (
        "GET",
        "/api/v1/knowledge-bases/{kb_id}/documents/{doc_id}/segments",
    ): (PERMISSION, "knowledge:list"),
    ("GET", "/api/v1/knowledge-bases/{kb_id}/segments"): (PERMISSION, "knowledge:list"),
    ("POST", "/api/v1/knowledge-bases"): (PERMISSION, "knowledge:create"),
    ("PUT", "/api/v1/knowledge-bases/{kb_id}"): (PERMISSION, "knowledge:update"),
    ("PUT", "/api/v1/knowledge-bases/{kb_id}/config"): (PERMISSION, "knowledge:update"),
    (
        "PUT",
        "/api/v1/knowledge-bases/{kb_id}/segments/{seg_id}",
    ): (PERMISSION, "knowledge:update"),
    ("DELETE", "/api/v1/knowledge-bases/{kb_id}"): (PERMISSION, "knowledge:delete"),
    (
        "DELETE",
        "/api/v1/knowledge-bases/{kb_id}/documents/{doc_id}",
    ): (PERMISSION, "knowledge:delete"),
    (
        "DELETE",
        "/api/v1/knowledge-bases/{kb_id}/segments/{seg_id}",
    ): (PERMISSION, "knowledge:delete"),
    ("POST", "/api/v1/knowledge-bases/{kb_id}/documents"): (PERMISSION, "knowledge:upload"),
    (
        "POST",
        "/api/v1/knowledge-bases/{kb_id}/documents/{doc_id}/retry",
    ): (PERMISSION, "knowledge:upload"),
    (
        "POST",
        "/api/v1/knowledge-bases/{kb_id}/retrieval-test",
    ): (PERMISSION, "knowledge:test"),
    # 工具
    ("GET", "/api/v1/tools"): (PERMISSION, "tool:list"),
    ("GET", "/api/v1/tools/{tool_id}"): (PERMISSION, "tool:list"),
    ("POST", "/api/v1/tools"): (PERMISSION, "tool:create"),
    ("PUT", "/api/v1/tools/{tool_id}"): (PERMISSION, "tool:update"),
    ("POST", "/api/v1/tools/{tool_id}/enable"): (PERMISSION, "tool:update"),
    ("POST", "/api/v1/tools/{tool_id}/disable"): (PERMISSION, "tool:update"),
    ("DELETE", "/api/v1/tools/{tool_id}"): (PERMISSION, "tool:delete"),
    ("POST", "/api/v1/tools/{tool_id}/test"): (PERMISSION, "tool:test"),
    # Agent
    ("GET", "/api/v1/agents"): (PERMISSION, "agent:list"),
    ("GET", "/api/v1/agents/{agent_id}"): (PERMISSION, "agent:list"),
    ("GET", "/api/v1/agents/{agent_id}/versions"): (PERMISSION, "agent:list"),
    ("POST", "/api/v1/agents"): (PERMISSION, "agent:create"),
    ("PUT", "/api/v1/agents/{agent_id}"): (PERMISSION, "agent:update"),
    ("DELETE", "/api/v1/agents/{agent_id}"): (PERMISSION, "agent:delete"),
    ("POST", "/api/v1/agents/{agent_id}/publish"): (PERMISSION, "agent:publish"),
    ("POST", "/api/v1/agents/{agent_id}/rollback"): (PERMISSION, "agent:publish"),
    ("POST", "/api/v1/agents/{agent_id}/start"): (PERMISSION, "agent:operate"),
    ("POST", "/api/v1/agents/{agent_id}/stop"): (PERMISSION, "agent:operate"),
}

assert len(ROUTE_MATRIX) == 78, len(ROUTE_MATRIX)
