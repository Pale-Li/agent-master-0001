"""RBAC 权限编码集中定义（V2 单一事实来源）。

该模块集中维护 V2 的 44 项 ``资源:操作`` 权限编码、中文名称与描述，
供路由权限依赖 ``require_permission``、``/users/me`` 权限聚合以及
``init_data.py`` 种子/升级脚本共同引用，避免在业务代码中出现魔法字符串。
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from enum import StrEnum
from typing import Any, Iterable


class PermissionCode(StrEnum):
    """V2 全部 44 项功能权限编码。"""

    # 用户
    USER_LIST = "user:list"
    USER_CREATE = "user:create"
    USER_ASSIGN = "user:assign"
    USER_DELETE = "user:delete"

    # 角色
    ROLE_LIST = "role:list"
    ROLE_CREATE = "role:create"
    ROLE_UPDATE = "role:update"
    ROLE_DELETE = "role:delete"
    ROLE_ASSIGN = "role:assign"

    # 权限
    PERMISSION_LIST = "permission:list"
    PERMISSION_CREATE = "permission:create"
    PERMISSION_UPDATE = "permission:update"
    PERMISSION_DELETE = "permission:delete"

    # 模型供应商
    PROVIDER_LIST = "provider:list"
    PROVIDER_CREATE = "provider:create"
    PROVIDER_UPDATE = "provider:update"
    PROVIDER_DELETE = "provider:delete"
    PROVIDER_TEST = "provider:test"

    # 模型
    MODEL_LIST = "model:list"
    MODEL_CREATE = "model:create"
    MODEL_UPDATE = "model:update"
    MODEL_DELETE = "model:delete"

    # Prompt
    PROMPT_LIST = "prompt:list"
    PROMPT_CREATE = "prompt:create"
    PROMPT_UPDATE = "prompt:update"
    PROMPT_DELETE = "prompt:delete"
    PROMPT_PUBLISH = "prompt:publish"

    # 知识库
    KNOWLEDGE_LIST = "knowledge:list"
    KNOWLEDGE_CREATE = "knowledge:create"
    KNOWLEDGE_UPDATE = "knowledge:update"
    KNOWLEDGE_DELETE = "knowledge:delete"
    KNOWLEDGE_UPLOAD = "knowledge:upload"
    KNOWLEDGE_TEST = "knowledge:test"

    # 工具
    TOOL_LIST = "tool:list"
    TOOL_CREATE = "tool:create"
    TOOL_UPDATE = "tool:update"
    TOOL_DELETE = "tool:delete"
    TOOL_TEST = "tool:test"

    # Agent
    AGENT_LIST = "agent:list"
    AGENT_CREATE = "agent:create"
    AGENT_UPDATE = "agent:update"
    AGENT_DELETE = "agent:delete"
    AGENT_PUBLISH = "agent:publish"
    AGENT_OPERATE = "agent:operate"


@dataclass(frozen=True)
class PermissionDef:
    """权限清单条目定义。"""

    code: PermissionCode
    name: str
    description: str = ""

    @property
    def resource(self) -> str:
        """权限编码中的资源部分（冒号前）。"""
        return str(self.code.value).split(":", 1)[0]

    @property
    def action(self) -> str:
        """权限编码中的操作部分（冒号后）。"""
        return str(self.code.value).split(":", 1)[1]


# 44 项权限清单（顺序与 PRD FR-B4 保持一致）
PERMISSION_CATALOG: tuple[PermissionDef, ...] = (
    PermissionDef(PermissionCode.USER_LIST, "查看用户", "查看用户列表与详情"),
    PermissionDef(PermissionCode.USER_CREATE, "创建用户", "创建平台用户"),
    PermissionDef(PermissionCode.USER_ASSIGN, "分配用户角色", "为用户分配或调整角色"),
    PermissionDef(PermissionCode.USER_DELETE, "删除用户", "删除平台用户"),
    PermissionDef(PermissionCode.ROLE_LIST, "查看角色", "查看角色列表与详情"),
    PermissionDef(PermissionCode.ROLE_CREATE, "创建角色", "创建自定义角色"),
    PermissionDef(PermissionCode.ROLE_UPDATE, "修改角色", "修改角色名称与描述"),
    PermissionDef(PermissionCode.ROLE_DELETE, "删除角色", "删除非内置角色"),
    PermissionDef(PermissionCode.ROLE_ASSIGN, "分配角色权限", "为角色分配权限"),
    PermissionDef(PermissionCode.PERMISSION_LIST, "查看权限", "查看权限列表与详情"),
    PermissionDef(PermissionCode.PERMISSION_CREATE, "创建权限", "创建权限项"),
    PermissionDef(PermissionCode.PERMISSION_UPDATE, "修改权限", "修改权限名称与描述"),
    PermissionDef(PermissionCode.PERMISSION_DELETE, "删除权限", "删除权限项"),
    PermissionDef(PermissionCode.PROVIDER_LIST, "查看供应商", "查看模型供应商列表与详情"),
    PermissionDef(PermissionCode.PROVIDER_CREATE, "创建供应商", "接入模型供应商"),
    PermissionDef(PermissionCode.PROVIDER_UPDATE, "修改供应商", "修改供应商配置"),
    PermissionDef(PermissionCode.PROVIDER_DELETE, "删除供应商", "删除模型供应商"),
    PermissionDef(PermissionCode.PROVIDER_TEST, "测试供应商连接", "测试供应商连接可用性"),
    PermissionDef(PermissionCode.MODEL_LIST, "查看模型", "查看模型列表与详情"),
    PermissionDef(PermissionCode.MODEL_CREATE, "添加模型", "添加模型"),
    PermissionDef(PermissionCode.MODEL_UPDATE, "修改模型", "修改模型配置"),
    PermissionDef(PermissionCode.MODEL_DELETE, "删除模型", "删除模型"),
    PermissionDef(PermissionCode.PROMPT_LIST, "查看 Prompt", "查看 Prompt 列表、详情与版本"),
    PermissionDef(PermissionCode.PROMPT_CREATE, "创建 Prompt", "创建 Prompt"),
    PermissionDef(PermissionCode.PROMPT_UPDATE, "修改 Prompt", "修改 Prompt"),
    PermissionDef(PermissionCode.PROMPT_DELETE, "删除 Prompt", "删除 Prompt"),
    PermissionDef(PermissionCode.PROMPT_PUBLISH, "发布/回滚 Prompt 版本", "发布或回滚 Prompt 版本"),
    PermissionDef(PermissionCode.KNOWLEDGE_LIST, "查看知识库/文档/分段", "查看知识库、文档与分段"),
    PermissionDef(PermissionCode.KNOWLEDGE_CREATE, "创建知识库", "创建知识库"),
    PermissionDef(PermissionCode.KNOWLEDGE_UPDATE, "修改知识库/配置/分段", "修改知识库、配置或分段"),
    PermissionDef(PermissionCode.KNOWLEDGE_DELETE, "删除知识库/文档/分段", "删除知识库、文档或分段"),
    PermissionDef(PermissionCode.KNOWLEDGE_UPLOAD, "上传文档/重试处理", "上传文档或重试文档处理"),
    PermissionDef(PermissionCode.KNOWLEDGE_TEST, "检索测试", "执行知识库检索测试"),
    PermissionDef(PermissionCode.TOOL_LIST, "查看工具", "查看工具列表与详情"),
    PermissionDef(PermissionCode.TOOL_CREATE, "注册工具", "注册工具"),
    PermissionDef(PermissionCode.TOOL_UPDATE, "修改/启用/禁用工具", "修改、启用或禁用工具"),
    PermissionDef(PermissionCode.TOOL_DELETE, "删除工具", "删除工具"),
    PermissionDef(PermissionCode.TOOL_TEST, "测试工具", "测试工具执行"),
    PermissionDef(PermissionCode.AGENT_LIST, "查看 Agent", "查看 Agent 列表、详情与版本"),
    PermissionDef(PermissionCode.AGENT_CREATE, "创建 Agent", "创建 Agent"),
    PermissionDef(PermissionCode.AGENT_UPDATE, "修改 Agent", "修改 Agent"),
    PermissionDef(PermissionCode.AGENT_DELETE, "删除 Agent", "删除 Agent"),
    PermissionDef(PermissionCode.AGENT_PUBLISH, "发布/回滚 Agent 版本", "发布或回滚 Agent 版本"),
    PermissionDef(PermissionCode.AGENT_OPERATE, "启动/停止 Agent", "启动或停止 Agent"),
)

# 全部 44 项权限编码
ALL_PERMISSION_CODES: frozenset[PermissionCode] = frozenset(
    item.code for item in PERMISSION_CATALOG
)

# operator 默认角色拥有的 9 项只读权限
OPERATOR_PERMISSION_CODES: frozenset[PermissionCode] = frozenset(
    {
        PermissionCode.USER_LIST,
        PermissionCode.ROLE_LIST,
        PermissionCode.PERMISSION_LIST,
        PermissionCode.PROVIDER_LIST,
        PermissionCode.MODEL_LIST,
        PermissionCode.PROMPT_LIST,
        PermissionCode.KNOWLEDGE_LIST,
        PermissionCode.TOOL_LIST,
        PermissionCode.AGENT_LIST,
    }
)

# V2 升级时需要清理的 6 项一期废弃内置权限编码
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

# 统一操作动词集合（FR-B1）
ALLOWED_PERMISSION_ACTIONS: frozenset[str] = frozenset(
    {
        "list",
        "create",
        "update",
        "delete",
        "assign",
        "publish",
        "operate",
        "upload",
        "test",
    }
)

# 内置默认角色编码
ROLE_CODE_ADMIN = "admin"
ROLE_CODE_OPERATOR = "operator"

_RESOURCE_PATTERN = re.compile(r"^[a-z][a-z0-9_]*$")


def validate_permission_code(code: str) -> str:
    """校验权限编码是否符合 ``资源:操作`` 规范。

    规则：
    - 非空字符串，且首尾不得包含空白字符；
    - 禁止包含通配符 ``*``；
    - 恰好包含一个冒号，资源与操作均非空；
    - 资源为小写字母开头，仅包含小写字母、数字与下划线；
    - 操作必须属于统一动词集合。

    校验通过返回原编码，非法时抛出带有具体中文原因的 ``ValueError``。
    """
    if not isinstance(code, str):
        raise ValueError("权限编码必须为字符串")

    if not code:
        raise ValueError("权限编码不能为空")

    if code != code.strip():
        raise ValueError("权限编码首尾不能包含空白字符")

    if "*" in code:
        raise ValueError("权限编码不能包含通配符 *")

    colon_count = code.count(":")
    if colon_count != 1:
        raise ValueError("权限编码必须恰好包含一个冒号，格式应为 资源:操作")

    resource, action = code.split(":", 1)
    if not resource or not action:
        raise ValueError("权限编码的资源和操作部分均不能为空")

    if not _RESOURCE_PATTERN.fullmatch(resource):
        raise ValueError(
            "权限编码资源部分格式不正确：必须以小写字母开头，仅包含小写字母、数字或下划线"
        )

    if action not in ALLOWED_PERMISSION_ACTIONS:
        raise ValueError(
            "权限编码操作部分不合法：操作必须为 "
            "list/create/update/delete/assign/publish/operate/upload/test 之一"
        )

    return code


def collect_permission_codes(roles: Iterable[Any]) -> list[str]:
    """聚合若干角色的权限编码，返回去重且按字典序排序的编码列表。

    纯函数，可接收 ORM ``Role`` 对象列表（每个角色含 ``permissions`` 属性）
    或任意包含权限编码字符串的可迭代结构，便于授权依赖与 ``/users/me`` 复用。
    """
    codes: set[str] = set()
    for role in roles or ():
        permissions = getattr(role, "permissions", None)
        if permissions is None:
            # 允许直接传入权限编码字符串集合
            permissions = (role,)
        for permission in permissions:
            raw_code = getattr(permission, "code", permission)
            if raw_code is None:
                continue
            code = raw_code.value if isinstance(raw_code, StrEnum) else str(raw_code)
            if code:
                codes.add(code)
    return sorted(codes)
