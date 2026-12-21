import argparse
import asyncio
import re
import sys
from collections.abc import Awaitable, Iterable
from datetime import datetime
from typing import Any

from sqlalchemy import delete, func, select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import insert as sa_insert

from src.core.base_model import Base
from src.core.permissions import (
    DEPRECATED_PERMISSION_CODES,
    OPERATOR_PERMISSION_CODES,
    PERMISSION_CATALOG,
    ROLE_CODE_ADMIN,
    ROLE_CODE_OPERATOR,
    PermissionCode,
)
from src.infra.database import AsyncSessionLocal, engine
from src.modules.user.model import User, user_roles
from src.modules.role.model import Role, role_permissions
from src.modules.permission.model import Permission
from src.modules.system_meta.model import SystemMeta
from src.modules.provider.model import ModelProvider
from src.modules.model.model import LLMModel
from src.modules.prompt.model import Prompt, PromptVersion
from src.modules.knowledge.model import KnowledgeBase, Document, Segment
from src.modules.tool.model import Tool
from src.modules.agent.model import Agent, AgentVersion
from src.utils.password_utils import hash_password

# 导入全部 ORM 模块，确保 Base.metadata 包含所有表
import src.modules.provider.model  # noqa: F401
import src.modules.model.model  # noqa: F401
import src.modules.prompt.model  # noqa: F401
import src.modules.knowledge.model  # noqa: F401
import src.modules.tool.model  # noqa: F401
import src.modules.agent.model  # noqa: F401
import src.modules.system_meta.model  # noqa: F401

ROLE_DEFS = [
    (ROLE_CODE_ADMIN, "管理员", "系统管理员,拥有全部权限"),
    (ROLE_CODE_OPERATOR, "运营人员", "日常业务操作人员"),
]

ADMIN_CREDENTIALS = ("admin", "123456", "admin@example.com")
OPERATOR_CREDENTIALS = ("operator", "123456", "operator@example.com")

RBAC_SEED_VERSION_KEY = "rbac_seed_version"
RBAC_SEED_VERSION = "2"


# ==================== 业务演示数据 ====================

PROVIDER_DEFS = [
    {
        "name": "OpenAI",
        "type": "openai",
        "status": "connected",
        "endpoint": "https://api.openai.com/v1",
        "api_key": "sk-demo-openai-key",
        "description": "OpenAI 官方 API，支持 GPT-4o 等模型",
    },
    {
        "name": "Anthropic",
        "type": "anthropic",
        "status": "connected",
        "endpoint": "https://api.anthropic.com",
        "api_key": "sk-ant-demo-key",
        "description": "Anthropic Claude 系列模型",
    },
    {
        "name": "阿里云通义千问",
        "type": "aliyun",
        "status": "connected",
        "endpoint": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "api_key": "sk-demo-aliyun-key",
        "description": "阿里云通义千问大模型服务",
    },
    {
        "name": "智谱AI",
        "type": "custom",
        "status": "connected",
        "endpoint": "https://open.bigmodel.cn/api/paas/v4",
        "api_key": "sk-demo-zhipu-key",
        "description": "智谱 AI GLM 系列模型",
    },
    {
        "name": "DeepSeek",
        "type": "custom",
        "status": "connected",
        "endpoint": "https://api.deepseek.com",
        "api_key": "sk-demo-deepseek-key",
        "description": "深度求索 DeepSeek 大模型",
    },
]

# (name, model_id, provider_idx, capabilities, context_length, input_price, output_price, is_default, description)
MODEL_DEFS = [
    ("GPT-4o", "gpt-4o", 0, "function_call,vision,streaming", 128000, 5.0, 15.0, True,
     "OpenAI 旗舰多模态模型，支持视觉与工具调用"),
    ("GPT-4o Mini", "gpt-4o-mini", 0, "function_call,streaming", 128000, 0.15, 0.6, False,
     "轻量高效，适合日常对话与简单任务"),
    ("Claude 3.5 Sonnet", "claude-3-5-sonnet-20241022", 1, "function_call,streaming", 200000, 3.0, 15.0, False,
     "Anthropic 新一代主力模型，长上下文表现优秀"),
    ("Claude 3.5 Haiku", "claude-3-5-haiku-20241022", 1, "streaming", 200000, 0.8, 4.0, False,
     "Anthropic 轻量快速模型"),
    ("通义千问 Qwen-Max", "qwen-max", 2, "function_call,streaming", 32000, 0.8, 2.0, False,
     "阿里云旗舰推理模型"),
    ("通义千问 Qwen-Plus", "qwen-plus", 2, "function_call,streaming", 128000, 0.28, 0.92, False,
     "通义千问高性价比模型"),
    ("智谱 GLM-4", "glm-4", 3, "function_call,streaming", 128000, 1.0, 1.0, False,
     "智谱 AI 通用大模型"),
    ("智谱 GLM-4-Flash", "glm-4-flash", 3, "streaming", 128000, 0.05, 0.05, False,
     "智谱免费轻量模型"),
    ("DeepSeek Chat", "deepseek-chat", 4, "function_call,streaming", 64000, 0.05, 0.28, False,
     "DeepSeek 通用对话模型"),
    ("DeepSeek Coder", "deepseek-coder", 4, "function_call,streaming", 128000, 0.14, 0.28, False,
     "DeepSeek 代码生成专用模型"),
]

PROMPT_DEFS = [
    {
        "name": "智能客服助手",
        "description": "通用智能客服系统提示词",
        "category": "customer_service",
        "tags": ["客服", "问答", "通用"],
        "content": (
            "你是一位专业、耐心的智能客服助手。\n"
            "请遵循以下原则：\n"
            "1. 始终使用礼貌、友好的语气回复用户。\n"
            "2. 当不确定答案时，诚实告知并建议联系人工客服。\n"
            "3. 优先使用知识库中的信息回答，不要编造事实。\n"
            "4. 回复简洁明了，避免长篇大论。\n\n"
            "用户问题：{{question}}"
        ),
        "variables": [{"name": "question", "description": "用户提出的问题", "type": "string"}],
        "status": "published",
    },
    {
        "name": "代码审查专家",
        "description": "对代码进行专业审查并给出改进建议",
        "category": "development",
        "tags": ["代码", "审查", "开发"],
        "content": (
            "你是一位资深代码审查专家。请对以下代码进行审查：\n\n"
            "代码：\n```{{language}}\n{{code}}\n```\n\n"
            "请从以下维度分析：\n"
            "1. 正确性：是否存在逻辑错误或边界问题\n"
            "2. 性能：是否有可优化的空间\n"
            "3. 安全性：是否存在潜在安全隐患\n"
            "4. 可读性：命名、结构是否清晰\n"
            "5. 给出具体改进建议"
        ),
        "variables": [
            {"name": "language", "description": "编程语言", "type": "string"},
            {"name": "code", "description": "待审查的代码", "type": "text"},
        ],
        "status": "published",
    },
    {
        "name": "文案润色助手",
        "description": "润色和优化中文文案",
        "category": "writing",
        "tags": ["文案", "润色", "中文"],
        "content": (
            "你是一位资深中文文案编辑。请对以下文案进行润色优化：\n\n"
            "原文：\n{{text}}\n\n"
            "要求：\n"
            "- 保持原意不变\n"
            "- 语言更流畅、专业\n"
            "- 突出核心卖点\n"
            "- 控制在 {{max_length}} 字以内"
        ),
        "variables": [
            {"name": "text", "description": "原始文案", "type": "text"},
            {"name": "max_length", "description": "最大字数", "type": "number"},
        ],
        "status": "published",
    },
    {
        "name": "多语言翻译",
        "description": "将文本翻译为指定语言",
        "category": "translation",
        "tags": ["翻译", "多语言"],
        "content": (
            "你是一位专业翻译。请将以下文本翻译为 {{target_language}}。\n"
            "要求：\n- 准确传达原意\n- 符合目标语言表达习惯\n- 保留专业术语\n\n"
            "原文：\n{{text}}"
        ),
        "variables": [
            {"name": "target_language", "description": "目标语言", "type": "string"},
            {"name": "text", "description": "待翻译文本", "type": "text"},
        ],
        "status": "draft",
    },
]

KNOWLEDGE_DEFS = [
    {
        "name": "产品帮助中心",
        "description": "产品使用文档、常见问题与操作指南",
        "status": "ready",
        "document_count": 2,
        "segment_count": 4,
        "embedding_model": "text-embedding-ada-002",
        "chunk_method": "paragraph",
        "chunk_size": 500,
        "chunk_overlap": 50,
        "retrieval_strategy": "hybrid",
        "top_k": 5,
        "similarity_threshold": 0.7,
        "documents": [
            {
                "file_name": "快速入门指南.md",
                "file_type": "md",
                "file_size": "4.2 KB",
                "status": "completed",
                "segment_count": 2,
                "word_count": 320,
                "segments": [
                    "辰光Agent平台是一个一站式 AI Agent 管理平台，支持模型管理、Prompt 编排、知识库 RAG、工具调用和 Agent 版本发布。登录后，管理员可在左侧导航栏进入各模块。",
                    "快速创建第一个 Agent：进入「Agent 管理」点击「新建」，填写名称、选择绑定模型和知识库，配置系统提示词后保存即可。发布版本后可在对话测试中体验效果。",
                ],
            },
            {
                "file_name": "常见问题FAQ.md",
                "file_type": "md",
                "file_size": "2.8 KB",
                "status": "completed",
                "segment_count": 2,
                "word_count": 280,
                "segments": [
                    "如何重置密码？管理员可在「用户管理」中对指定用户执行重置密码操作，重置后密码为 123456，建议用户首次登录后修改。",
                    "知识库支持哪些文件格式？目前支持 TXT、Markdown、PDF、DOCX、HTML、CSV 六种格式，单个文件建议不超过 10MB。",
                ],
            },
        ],
    },
    {
        "name": "公司规章制度",
        "description": "公司内部制度、考勤、报销等规范文档",
        "status": "ready",
        "document_count": 1,
        "segment_count": 2,
        "embedding_model": "text-embedding-ada-002",
        "chunk_method": "fixed",
        "chunk_size": 500,
        "chunk_overlap": 50,
        "retrieval_strategy": "vector",
        "top_k": 3,
        "similarity_threshold": 0.75,
        "documents": [
            {
                "file_name": "员工考勤制度.pdf",
                "file_type": "pdf",
                "file_size": "156 KB",
                "status": "completed",
                "segment_count": 2,
                "word_count": 410,
                "segments": [
                    "公司实行标准工时制，工作日为周一至周五，上午 9:00 至下午 18:00，午休 12:00-13:30。迟到 30 分钟以内扣半天年假，超过 30 分钟计旷工半天。",
                    "报销流程：员工在 OA 系统提交报销单，附发票原件照片，经部门主管审批后转交财务复核，一般 5 个工作日内到账。单次报销超过 5000 元需总监加签。",
                ],
            },
        ],
    },
    {
        "name": "技术知识库",
        "description": "研发团队技术文档、架构设计与最佳实践",
        "status": "indexing",
        "document_count": 1,
        "segment_count": 2,
        "embedding_model": "text-embedding-ada-002",
        "chunk_method": "sentence",
        "chunk_size": 300,
        "chunk_overlap": 30,
        "retrieval_strategy": "hybrid",
        "top_k": 5,
        "similarity_threshold": 0.7,
        "documents": [
            {
                "file_name": "后端架构设计.md",
                "file_type": "md",
                "file_size": "6.5 KB",
                "status": "completed",
                "segment_count": 2,
                "word_count": 580,
                "segments": [
                    "后端采用 FastAPI + SQLAlchemy 2.0 异步架构，按模块划分 model/schema/repository/service/api 五层结构。数据库支持 MySQL 8.4，缓存使用 Redis，对象存储使用 MinIO。",
                    "认证采用 JWT Bearer Token，登录态与验证码存储于 Redis。接口统一返回 ResponseSchema 结构 {code, message, data}，业务异常通过 BizException 抛出。",
                ],
            },
        ],
    },
]

TOOL_DEFS = [
    {
        "name": "天气查询",
        "description": "查询指定城市的实时天气信息",
        "type": "http_api",
        "status": "enabled",
        "config": {
            "method": "GET",
            "url": "https://api.weather.example.com/current",
            "headers": {"X-API-Key": "demo-key"},
        },
        "function_definition": {
            "name": "get_weather",
            "description": "查询指定城市的天气",
            "parameters": {
                "type": "object",
                "properties": {
                    "city": {"type": "string", "description": "城市名称，如 北京"},
                },
                "required": ["city"],
            },
        },
        "call_count_7d": 128,
        "success_rate": 98.50,
        "avg_latency": 230,
    },
    {
        "name": "网络搜索",
        "description": "调用搜索引擎获取最新信息",
        "type": "http_api",
        "status": "enabled",
        "config": {
            "method": "POST",
            "url": "https://api.search.example.com/v1/search",
        },
        "function_definition": {
            "name": "web_search",
            "description": "搜索互联网信息",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "搜索关键词"},
                    "num": {"type": "integer", "description": "返回结果数", "default": 5},
                },
                "required": ["query"],
            },
        },
        "call_count_7d": 356,
        "success_rate": 95.20,
        "avg_latency": 480,
    },
    {
        "name": "计算器",
        "description": "执行数学表达式计算",
        "type": "builtin",
        "status": "enabled",
        "config": {"precision": 10},
        "function_definition": {
            "name": "calculator",
            "description": "计算数学表达式",
            "parameters": {
                "type": "object",
                "properties": {
                    "expression": {"type": "string", "description": "数学表达式，如 2+3*4"},
                },
                "required": ["expression"],
            },
        },
        "call_count_7d": 89,
        "success_rate": 99.80,
        "avg_latency": 12,
    },
    {
        "name": "代码执行器",
        "description": "在沙箱环境中执行 Python 代码并返回结果",
        "type": "builtin",
        "status": "disabled",
        "config": {"timeout": 30, "memory_limit": "512M"},
        "function_definition": {
            "name": "run_code",
            "description": "执行 Python 代码",
            "parameters": {
                "type": "object",
                "properties": {
                    "code": {"type": "string", "description": "Python 代码"},
                },
                "required": ["code"],
            },
        },
        "call_count_7d": 0,
        "success_rate": 0.0,
        "avg_latency": 0,
    },
]

AGENT_DEFS = [
    {
        "name": "智能客服助手",
        "description": "基于知识库的智能客服，回答产品使用问题",
        "type": "conversation",
        "status": "active",
        "model_idx": 0,  # GPT-4o
        "config": {
            "system_prompt": "你是辰光Agent平台的智能客服助手，请基于知识库回答用户问题。",
            "temperature": 0.7,
            "max_tokens": 2048,
            "knowledge_base": "产品帮助中心",
        },
        "success_rate": 96.80,
        "call_count_7d": 1240,
        "version": "v1.2",
    },
    {
        "name": "代码审查助手",
        "description": "自动审查代码质量并给出改进建议",
        "type": "analysis",
        "status": "active",
        "model_idx": 8,  # DeepSeek Coder
        "config": {
            "system_prompt": "你是资深代码审查专家，从正确性、性能、安全、可读性维度审查代码。",
            "temperature": 0.3,
            "max_tokens": 4096,
        },
        "success_rate": 92.30,
        "call_count_7d": 568,
        "version": "v1.0",
    },
    {
        "name": "营销文案生成器",
        "description": "根据产品信息生成营销推广文案",
        "type": "creative",
        "status": "active",
        "model_idx": 5,  # Qwen-Plus
        "config": {
            "system_prompt": "你是资深营销文案编辑，擅长撰写吸引人的产品推广文案。",
            "temperature": 0.9,
            "max_tokens": 1500,
        },
        "success_rate": 88.50,
        "call_count_7d": 320,
        "version": "v1.1",
    },
    {
        "name": "数据分析助手",
        "description": "帮助分析数据并生成可视化报告建议",
        "type": "analysis",
        "status": "draft",
        "model_idx": 2,  # Claude Sonnet
        "config": {
            "system_prompt": "你是数据分析专家，能够解读数据并给出业务洞察。",
            "temperature": 0.5,
            "max_tokens": 3000,
        },
        "success_rate": 0.0,
        "call_count_7d": 0,
        "version": "v0.1",
    },
]


async def _count(db: AsyncSession, model: type[Any]) -> int:
    return (await db.execute(select(func.count()).select_from(model))).scalar() or 0


# ==================== V2 RBAC 种子与增量升级 ====================

def _parse_seed_version(value: str | None) -> int:
    """解析元数据中的升级版本号，无法解析时视为 0（需要升级）。"""
    if value is None:
        return 0
    match = re.match(r"\s*(\d+)", str(value))
    return int(match.group(1)) if match else 0


async def _ensure_schema_ready(db: AsyncSession) -> None:
    """校验 V2 结构已迁移（users.token_version 与 system_meta 存在）。

    结构缺失时给出可读中文错误提示，避免执行升级时抛出晦涩的数据库异常。
    """
    try:
        await db.execute(text("SELECT token_version FROM users LIMIT 1"))
    except SQLAlchemyError as exc:
        await db.rollback()
        raise RuntimeError(
            "数据库表结构未升级：users 表或 token_version 字段不存在，"
            "请先执行 alembic upgrade head"
        ) from exc
    try:
        await db.execute(text("SELECT 1 FROM system_meta LIMIT 1"))
    except SQLAlchemyError as exc:
        await db.rollback()
        raise RuntimeError(
            "数据库表结构未升级：system_meta 表不存在，请先执行 alembic upgrade head"
        ) from exc


async def _get_seed_version(db: AsyncSession) -> str | None:
    result = await db.execute(
        select(SystemMeta.value).where(SystemMeta.key == RBAC_SEED_VERSION_KEY)
    )
    return result.scalar_one_or_none()


async def _set_seed_version(db: AsyncSession) -> None:
    now = datetime.now()
    meta = await db.get(SystemMeta, RBAC_SEED_VERSION_KEY)
    if meta is None:
        db.add(
            SystemMeta(
                key=RBAC_SEED_VERSION_KEY,
                value=RBAC_SEED_VERSION,
                created_at=now,
                updated_at=now,
            )
        )
    else:
        meta.value = RBAC_SEED_VERSION
        meta.updated_at = now
    await db.flush()


async def _ensure_permissions(db: AsyncSession) -> dict[str, int]:
    """按 44 项权限清单幂等补齐缺失权限（已有记录保留原名称/描述）。"""
    rows = (await db.execute(select(Permission.code, Permission.id))).all()
    code_to_id: dict[str, int] = {str(row[0]): int(row[1]) for row in rows}
    missing = [
        Permission(
            code=str(item.code),
            name=item.name,
            description=item.description or None,
        )
        for item in PERMISSION_CATALOG
        if str(item.code) not in code_to_id
    ]
    if missing:
        db.add_all(missing)
        await db.flush()
        rows = (await db.execute(select(Permission.code, Permission.id))).all()
        code_to_id = {str(row[0]): int(row[1]) for row in rows}
    return code_to_id


async def _cleanup_deprecated_permissions(db: AsyncSession) -> None:
    """仅清理 V2 废弃的 6 项内置权限及其角色关联，保留自定义权限。"""
    deprecated_codes = list(DEPRECATED_PERMISSION_CODES)
    if not deprecated_codes:
        return
    deprecated_ids = select(Permission.id).where(Permission.code.in_(deprecated_codes))
    await db.execute(
        delete(role_permissions).where(
            role_permissions.c.permission_id.in_(deprecated_ids)
        )
    )
    await db.execute(delete(Permission).where(Permission.code.in_(deprecated_codes)))
    await db.flush()


async def _ensure_role(db: AsyncSession, code: str, name: str, description: str) -> Role:
    """按 code 查找角色，不存在时创建；已存在不覆盖名称/描述。"""
    role = (
        await db.execute(select(Role).where(Role.code == code))
    ).scalar_one_or_none()
    if role is None:
        role = Role(code=code, name=name, description=description)
        db.add(role)
        await db.flush()
    return role


async def _grant_permissions(
    db: AsyncSession,
    role_id: int,
    permission_codes: Iterable[PermissionCode | str],
    code_to_id: dict[str, int],
) -> None:
    """仅补齐角色缺失的权限关联，不删除已有额外关联。"""
    desired_ids = [
        code_to_id[str(code)]
        for code in permission_codes
        if str(code) in code_to_id
    ]
    desired_ids = list(dict.fromkeys(desired_ids))
    if not desired_ids:
        return
    existing_ids = set(
        (
            await db.execute(
                select(role_permissions.c.permission_id).where(
                    role_permissions.c.role_id == role_id
                )
            )
        )
        .scalars()
        .all()
    )
    rows = [
        {"role_id": role_id, "permission_id": pid}
        for pid in desired_ids
        if pid not in existing_ids
    ]
    if rows:
        await db.execute(sa_insert(role_permissions), rows)
        await db.flush()


async def _bind_user_role(db: AsyncSession, user_id: int, role_id: int) -> None:
    existing = (
        await db.execute(
            select(user_roles.c.role_id).where(
                user_roles.c.user_id == user_id,
                user_roles.c.role_id == role_id,
            )
        )
    ).first()
    if existing is None:
        await db.execute(
            sa_insert(user_roles).values(user_id=user_id, role_id=role_id)
        )
        await db.flush()


async def _ensure_admin_account(db: AsyncSession, admin_role_id: int) -> User:
    """空库全量初始化时创建 admin 演示超管账号（已存在则保留并确保绑定角色）。"""
    username, password, email = ADMIN_CREDENTIALS
    user = (
        await db.execute(select(User).where(User.username == username))
    ).scalar_one_or_none()
    if user is None:
        user = User(
            username=username,
            email=email,
            hashed_password=hash_password(password),
            is_active=True,
            is_superuser=True,
        )
        db.add(user)
        await db.flush()
    await _bind_user_role(db, user.id, admin_role_id)
    return user


async def _ensure_operator_account(db: AsyncSession, operator_role_id: int) -> User:
    """确保非超管演示账号 operator 存在并绑定 operator 角色。

    已有同名用户保持原密码与超管标志不变，仅补充缺失的角色绑定。
    """
    username, password, email = OPERATOR_CREDENTIALS
    user = (
        await db.execute(select(User).where(User.username == username))
    ).scalar_one_or_none()
    if user is None:
        user = User(
            username=username,
            email=email,
            hashed_password=hash_password(password),
            is_active=True,
            is_superuser=False,
        )
        db.add(user)
        await db.flush()
    await _bind_user_role(db, user.id, operator_role_id)
    return user


def _catalog_codes() -> list[PermissionCode]:
    return [item.code for item in PERMISSION_CATALOG]


def _operator_catalog_codes() -> list[PermissionCode]:
    return [
        item.code
        for item in PERMISSION_CATALOG
        if item.code in OPERATOR_PERMISSION_CODES
    ]


async def _ensure_rbac_baseline(db: AsyncSession) -> dict[str, Role]:
    """补齐 44 项权限、废弃清理、admin/operator 角色与默认权限。"""
    code_to_id = await _ensure_permissions(db)
    await _cleanup_deprecated_permissions(db)

    roles: dict[str, Role] = {}
    for code, name, desc in ROLE_DEFS:
        roles[code] = await _ensure_role(db, code, name, desc)

    await _grant_permissions(
        db, roles[ROLE_CODE_ADMIN].id, _catalog_codes(), code_to_id
    )
    await _grant_permissions(
        db, roles[ROLE_CODE_OPERATOR].id, _operator_catalog_codes(), code_to_id
    )
    return roles


async def upgrade_rbac_if_needed(db: AsyncSession) -> bool:
    """存量库一次性 V2 RBAC 升级（受 ``system_meta.rbac_seed_version`` 闸门控制）。

    - 标记缺失或 < 2：在同一事务中补齐 44 项权限、清理 6 项废弃内置权限、
      确保 admin/operator 角色与默认权限、确保 operator 演示账号存在，最后写入标记 "2"。
    - 标记 >= 2：直接返回 False，不做任何授权/清理/账号补齐（不覆盖管理员调整，
      不复活已删除的 operator 角色或账号）。

    返回 True 表示本次实际执行了升级；False 表示已为 V2 无需操作。
    """
    await _ensure_schema_ready(db)
    current_version = await _get_seed_version(db)
    if _parse_seed_version(current_version) >= int(RBAC_SEED_VERSION):
        return False

    try:
        roles = await _ensure_rbac_baseline(db)
        await _ensure_operator_account(db, roles[ROLE_CODE_OPERATOR].id)
        await _set_seed_version(db)
        await db.commit()
        return True
    except Exception:
        await db.rollback()
        raise


async def full_initialize(db: AsyncSession) -> None:
    """空库全量初始化：V2 RBAC 基线 + 演示账号 + 业务演示数据。"""
    try:
        roles = await _ensure_rbac_baseline(db)
        await _ensure_admin_account(db, roles[ROLE_CODE_ADMIN].id)
        await _ensure_operator_account(db, roles[ROLE_CODE_OPERATOR].id)
        await _set_seed_version(db)

        await seed_providers_and_models(db)
        await seed_prompts(db)
        await seed_knowledge(db)
        await seed_tools(db)
        await seed_agents(db)
        await db.commit()
    except Exception:
        await db.rollback()
        raise


async def seed_providers_and_models(db) -> None:
    """初始化供应商与模型"""
    if await _count(db, ModelProvider):
        return
    providers: list[ModelProvider] = []
    for p in PROVIDER_DEFS:
        provider = ModelProvider(**p)
        db.add(provider)
        providers.append(provider)
    await db.flush()

    for name, model_id, pidx, caps, ctx, ip, op, is_def, desc in MODEL_DEFS:
        db.add(LLMModel(
            name=name, model_id=model_id, provider_id=providers[pidx].id,
            capabilities=caps, context_length=ctx, input_price=ip, output_price=op,
            currency="USD", is_default=is_def, description=desc,
        ))
    print(f"[model] 创建供应商 {len(providers)} 个, 模型 {len(MODEL_DEFS)} 个")


async def seed_prompts(db) -> None:
    """初始化 Prompt 及版本"""
    if await _count(db, Prompt):
        return
    for pd in PROMPT_DEFS:
        prompt = Prompt(
            name=pd["name"], description=pd["description"], category=pd["category"],
            tags=pd["tags"], content=pd["content"], variables=pd["variables"],
            version="v1.0", status=pd["status"], created_by="admin",
        )
        db.add(prompt)
        await db.flush()
        db.add(PromptVersion(
            prompt_id=prompt.id, version="v1.0", content=pd["content"],
            changelog="初始版本", is_current=True, published_by="admin",
            published_at=datetime.now(),
        ))
    print(f"[prompt] 创建 Prompt {len(PROMPT_DEFS)} 个")


async def seed_knowledge(db) -> None:
    """初始化知识库、文档、分段"""
    if await _count(db, KnowledgeBase):
        return
    now = datetime.now()
    for kd in KNOWLEDGE_DEFS:
        kb_data = {k: v for k, v in kd.items() if k != "documents"}
        docs = kd["documents"]
        kb = KnowledgeBase(**kb_data, created_by="admin")
        db.add(kb)
        await db.flush()
        for dd in docs:
            doc_data = {k: v for k, v in dd.items() if k != "segments"}
            segs = dd["segments"]
            doc = Document(
                knowledge_base_id=kb.id, **doc_data,
                minio_path=f"{kb.id}/{doc_data['file_name']}", uploaded_by="admin",
                processed_at=now,
            )
            db.add(doc)
            await db.flush()
            for i, content in enumerate(segs, 1):
                db.add(Segment(
                    knowledge_base_id=kb.id, document_id=doc.id,
                    position=i, content=content,
                    word_count=len(content), token_count=len(content) // 2,
                    hit_count=max(0, 10 - i * 3),
                ))
    print(f"[knowledge] 创建知识库 {len(KNOWLEDGE_DEFS)} 个")


async def seed_tools(db) -> None:
    """初始化工具"""
    if await _count(db, Tool):
        return
    for td in TOOL_DEFS:
        db.add(Tool(**td, created_by="admin"))
    print(f"[tool] 创建工具 {len(TOOL_DEFS)} 个")


async def seed_agents(db) -> None:
    """初始化 Agent 及版本"""
    if await _count(db, Agent):
        return
    models = (await db.execute(select(LLMModel))).scalars().all()
    model_ids = [m.id for m in models]
    now = datetime.now()
    for ad in AGENT_DEFS:
        agent_data = {k: v for k, v in ad.items() if k != "model_idx"}
        midx = ad["model_idx"]
        model_id = model_ids[midx] if midx < len(model_ids) else None
        agent = Agent(
            **agent_data, model_id=model_id, created_by="admin",
        )
        db.add(agent)
        await db.flush()
        db.add(AgentVersion(
            agent_id=agent.id, version=agent_data["version"], config=agent_data["config"],
            changelog="初始发布版本", is_current=True, published_by="admin",
            published_at=now,
        ))
    print(f"[agent] 创建 Agent {len(AGENT_DEFS)} 个")


async def _users_count(db: AsyncSession) -> int:
    """统计 users 表行数；表不存在时返回 0（视为空库）。"""
    try:
        return await _count(db, User)
    except SQLAlchemyError:
        await db.rollback()
        return 0


async def _print_summary() -> None:
    async with AsyncSessionLocal() as db:
        counts = {
            "用户": await _count(db, User),
            "角色": await _count(db, Role),
            "权限": await _count(db, Permission),
            "供应商": await _count(db, ModelProvider),
            "模型": await _count(db, LLMModel),
            "Prompt": await _count(db, Prompt),
            "知识库": await _count(db, KnowledgeBase),
            "文档": await _count(db, Document),
            "分段": await _count(db, Segment),
            "工具": await _count(db, Tool),
            "Agent": await _count(db, Agent),
        }
    print("\n===== 数据统计 =====")
    for name, cnt in counts.items():
        print(f"  {name}: {cnt} 条")
    print("====================")


async def run_default() -> None:
    """默认入口：空库全量初始化；非空库仅执行 V2 RBAC 增量升级。"""
    # 空库/首次运行时确保全部数据表存在；已有表不会被改动
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with AsyncSessionLocal() as db:
        user_count = await _users_count(db)

    if user_count == 0:
        print("[init] 检测到空库，开始全量初始化 V2 数据 ...")
        async with AsyncSessionLocal() as db:
            await full_initialize(db)
        print("[init] V2 全量初始化完成（rbac_seed_version=2）")
        await _print_summary()
    else:
        print("[init] 检测到存量数据，执行 RBAC 增量升级 ...")
        async with AsyncSessionLocal() as db:
            changed = await upgrade_rbac_if_needed(db)
        if changed:
            print("[init] V2 RBAC 增量升级完成（rbac_seed_version=2）")
        else:
            print("[init] RBAC 已为 V2 版本，跳过升级")


async def run_rbac_upgrade() -> None:
    """仅执行 V2 RBAC 增量升级（存量库引导流程使用）。"""
    async with AsyncSessionLocal() as db:
        changed = await upgrade_rbac_if_needed(db)
    if changed:
        print("[init] V2 RBAC 增量升级完成（rbac_seed_version=2）")
    else:
        print("[init] RBAC 已为 V2 版本，跳过升级")


async def _run_and_dispose(coro: Awaitable[None]) -> None:
    try:
        await coro
    finally:
        await engine.dispose()


def main() -> int:
    parser = argparse.ArgumentParser(
        description="辰光 Agent 数据库初始化与 V2 RBAC 增量升级脚本"
    )
    parser.add_argument(
        "--rbac-upgrade",
        action="store_true",
        help="仅执行 V2 RBAC 增量升级（受 system_meta.rbac_seed_version 闸门控制）",
    )
    args = parser.parse_args()
    try:
        if args.rbac_upgrade:
            asyncio.run(_run_and_dispose(run_rbac_upgrade()))
        else:
            asyncio.run(_run_and_dispose(run_default()))
    except RuntimeError as exc:
        print(f"[错误] {exc}", file=sys.stderr, flush=True)
        return 1
    except Exception as exc:  # noqa: BLE001
        print(f"[错误] 初始化/升级失败: {exc}", file=sys.stderr, flush=True)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
