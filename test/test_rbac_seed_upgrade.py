"""RBAC V2 种子初始化、存量库升级、幂等闸门、CLI 与 bootstrap_db 引导测试。

所有数据库操作均使用系统临时目录中的独立 SQLite 文件，不触碰开发库
``chenguang.db``；子进程测试通过设置临时工作目录 + PYTHONPATH 隔离。
"""

from __future__ import annotations

import os
import shutil
import sqlite3
import subprocess
import sys
import uuid
from pathlib import Path

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

import init_data
from init_data import full_initialize, upgrade_rbac_if_needed
from src.modules.agent.model import Agent, AgentVersion
from src.modules.knowledge.model import Document, KnowledgeBase, Segment
from src.modules.model.model import LLMModel
from src.modules.permission.model import Permission
from src.modules.prompt.model import Prompt, PromptVersion
from src.modules.provider.model import ModelProvider
from src.modules.role.model import Role, role_permissions, user_roles
from src.modules.system_meta.model import SystemMeta
from src.modules.tool.model import Tool
from src.modules.user.model import User
from src.utils.password_utils import verify_password
from test.conftest import create_all_tables, make_engine
from test.rbac_constants import (
    DEPRECATED_PERMISSION_CODES,
    EXPECTED_PERMISSION_CODES,
    OPERATOR_PERMISSION_CODES,
)
from test.rbac_test_utils import assert_readable_chinese

REPO_ROOT = Path(__file__).resolve().parent.parent
HEAD_REVISION = "e1f2a3b4c5d6"
V1_HEAD_REVISION = "d858feccac09"

# ---------------------------------------------------------------------------
# 存量 V1 数据定义
# ---------------------------------------------------------------------------

LEGACY_PERMISSIONS: list[tuple[int, str, str, str | None]] = [
    (1, "user:list", "旧用户查看", "旧描述"),
    (2, "user:create", "旧创建用户", "旧描述"),
    (3, "user:assign", "旧分配角色", None),
    (4, "user:delete", "旧删除用户", None),
    (5, "role:list", "旧查看角色", None),
    (6, "permission:list", "旧查看权限", None),
    (7, "user:update", "旧修改用户", None),
    (8, "agent:*", "旧Agent通配", None),
    (9, "model:*", "旧模型通配", None),
    (10, "prompt:*", "旧Prompt通配", None),
    (11, "knowledge:*", "旧知识库通配", None),
    (12, "tool:*", "旧工具通配", None),
    (13, "custom:list", "自定义权限", "保留我"),
]

LEGACY_ROLES: list[tuple[int, str, str, str | None]] = [
    (1, "admin", "管理员", "旧管理员描述"),
    (2, "operator", "运营人员", "旧运营描述"),
    (3, "auditor", "审计员", "自定义角色描述"),
]

LEGACY_ROLE_PERMISSIONS: list[tuple[int, int]] = (
    [(1, pid) for pid in range(1, 13)]
    + [(2, pid) for pid in (1, 8, 9, 10, 11, 12)]
    + [(3, pid) for pid in (1, 8, 13)]
)

LEGACY_USER_ROLES: list[tuple[int, int]] = [(1, 1), (2, 3), (3, 3)]
LEGACY_BUSINESS = {
    "provider": "存量供应商",
    "model": "legacy-model",
    "prompt": "存量Prompt",
}


async def _insert_legacy_data(
    engine,
    *,
    default_hash: str,
    legacy_hash: str,
    has_token_version: bool,
) -> None:
    """向已建表的库写入 V1 存量数据（含 6 项废弃权限、自定义权限/角色、存量用户与业务数据）。"""
    async with engine.begin() as conn:
        for pid, code, name, desc in LEGACY_PERMISSIONS:
            await conn.execute(
                text(
                    "INSERT INTO permissions "
                    "(id, code, name, description, created_at, updated_at) "
                    "VALUES (:id, :code, :name, :desc, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
                ),
                {"id": pid, "code": code, "name": name, "desc": desc},
            )
        for rid, code, name, desc in LEGACY_ROLES:
            await conn.execute(
                text(
                    "INSERT INTO roles "
                    "(id, code, name, description, created_at, updated_at) "
                    "VALUES (:id, :code, :name, :desc, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
                ),
                {"id": rid, "code": code, "name": name, "desc": desc},
            )
        user_rows = [
            (1, "admin", "admin@example.com", default_hash, 1, 1),
            (2, "zhangsan", "zhangsan@example.com", legacy_hash, 1, 0),
            (3, "operator", "operator@legacy.example.com", legacy_hash, 1, 1),
        ]
        for uid, username, email, pwd_hash, active, superuser in user_rows:
            if has_token_version:
                await conn.execute(
                    text(
                        "INSERT INTO users "
                        "(id, username, email, hashed_password, is_active, is_superuser, "
                        "token_version, created_at, updated_at) "
                        "VALUES (:id, :username, :email, :pwd, :active, :superuser, 0, "
                        "CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
                    ),
                    {
                        "id": uid,
                        "username": username,
                        "email": email,
                        "pwd": pwd_hash,
                        "active": active,
                        "superuser": superuser,
                    },
                )
            else:
                await conn.execute(
                    text(
                        "INSERT INTO users "
                        "(id, username, email, hashed_password, is_active, is_superuser, "
                        "created_at, updated_at) "
                        "VALUES (:id, :username, :email, :pwd, :active, :superuser, "
                        "CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
                    ),
                    {
                        "id": uid,
                        "username": username,
                        "email": email,
                        "pwd": pwd_hash,
                        "active": active,
                        "superuser": superuser,
                    },
                )
        for rid, pid in LEGACY_ROLE_PERMISSIONS:
            await conn.execute(
                text(
                    "INSERT INTO role_permissions (role_id, permission_id) "
                    "VALUES (:rid, :pid)"
                ),
                {"rid": rid, "pid": pid},
            )
        for uid, rid in LEGACY_USER_ROLES:
            await conn.execute(
                text(
                    "INSERT INTO user_roles (user_id, role_id) VALUES (:uid, :rid)"
                ),
                {"uid": uid, "rid": rid},
            )

    session_factory = async_sessionmaker(
        engine, class_=AsyncSession, expire_on_commit=False
    )
    async with session_factory() as db:
        provider = ModelProvider(
            name=LEGACY_BUSINESS["provider"],
            type="openai",
            status="connected",
            endpoint="https://legacy.example.com",
            api_key=None,
            description="保留",
        )
        db.add(provider)
        await db.flush()
        db.add(
            LLMModel(
                name="存量模型",
                model_id=LEGACY_BUSINESS["model"],
                provider_id=provider.id,
                capabilities="streaming",
                context_length=4096,
                status="available",
                input_price=0,
                output_price=0,
                currency="USD",
                is_default=False,
                description="保留",
            )
        )
        db.add(
            Prompt(
                name=LEGACY_BUSINESS["prompt"],
                description="legacy",
                category="general",
                tags=[],
                content="保留内容",
                variables=[],
                version="v1.0",
                status="published",
                created_by="admin",
            )
        )
        await db.commit()


async def prepare_legacy_db(
    db_path: Path,
    *,
    default_hash: str,
    legacy_hash: str,
    drop_v2_columns: bool,
) -> None:
    """在临时 SQLite 文件上构造存量库（可选模拟 V1 表结构：无 token_version/system_meta）。"""
    engine = make_engine(db_path)
    try:
        await create_all_tables(engine)
        if drop_v2_columns:
            async with engine.begin() as conn:
                await conn.execute(
                    text("ALTER TABLE users DROP COLUMN token_version")
                )
                await conn.execute(text("DROP TABLE system_meta"))
        await _insert_legacy_data(
            engine,
            default_hash=default_hash,
            legacy_hash=legacy_hash,
            has_token_version=not drop_v2_columns,
        )
    finally:
        await engine.dispose()


# ---------------------------------------------------------------------------
# 状态读取辅助（异步 ORM）
# ---------------------------------------------------------------------------

async def _count(db: AsyncSession, model) -> int:
    return int(
        await db.scalar(select(func.count()).select_from(model)) or 0
    )


async def _load_state(session_factory) -> dict:
    async with session_factory() as db:
        perms = {
            p.code: (p.name, p.description)
            for p in (await db.scalars(select(Permission))).all()
        }
        roles: dict[str, dict] = {}
        for role in (await db.scalars(select(Role))).all():
            roles[role.code] = {
                "name": role.name,
                "description": role.description,
                "perms": {p.code for p in role.permissions},
            }
        users: dict[str, dict] = {}
        for user in (await db.scalars(select(User))).all():
            users[user.username] = {
                "email": user.email,
                "hashed_password": user.hashed_password,
                "is_superuser": user.is_superuser,
                "is_active": user.is_active,
                "token_version": user.token_version,
                "roles": {r.code for r in user.roles},
            }
        meta = await db.scalar(
            select(SystemMeta.value).where(SystemMeta.key == "rbac_seed_version")
        )
        providers = [
            p.name for p in (await db.scalars(select(ModelProvider))).all()
        ]
        models = [m.model_id for m in (await db.scalars(select(LLMModel))).all()]
        prompts = [p.name for p in (await db.scalars(select(Prompt))).all()]
        role_perm_count = int(
            await db.scalar(select(func.count()).select_from(role_permissions)) or 0
        )
        user_role_count = int(
            await db.scalar(select(func.count()).select_from(user_roles)) or 0
        )
        return {
            "perms": perms,
            "roles": roles,
            "users": users,
            "meta": meta,
            "providers": providers,
            "models": models,
            "prompts": prompts,
            "role_perm_count": role_perm_count,
            "user_role_count": user_role_count,
        }


# ---------------------------------------------------------------------------
# 子进程辅助
# ---------------------------------------------------------------------------

def _subprocess_env() -> dict[str, str]:
    env = os.environ.copy()
    existing = env.get("PYTHONPATH", "")
    env["PYTHONPATH"] = (
        str(REPO_ROOT) + (os.pathsep + existing if existing else "")
    )
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONUTF8"] = "1"
    return env


def _write_temp_env(workdir: Path) -> None:
    (workdir / ".env").write_text(
        "APP_ENV=dev\nAPP_DEBUG=false\nJWT_SECRET_KEY=test-cli-secret\nLOG_LEVEL=WARNING\n",
        encoding="utf-8",
    )


def _run_init_data(workdir: Path, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, str(REPO_ROOT / "init_data.py"), *args],
        cwd=workdir,
        env=_subprocess_env(),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=120,
    )


def _make_bootstrap_root(temp_root: Path, name: str) -> tuple[Path, dict[str, str]]:
    root = temp_root / f"bootstrap_{name}_{uuid.uuid4().hex[:8]}"
    root.mkdir(parents=True)
    shutil.copy2(REPO_ROOT / "bootstrap_db.py", root / "bootstrap_db.py")
    shutil.copy2(REPO_ROOT / "init_data.py", root / "init_data.py")
    shutil.copy2(REPO_ROOT / "alembic.ini", root / "alembic.ini")
    shutil.copytree(
        REPO_ROOT / "alembic",
        root / "alembic",
        ignore=shutil.ignore_patterns("__pycache__"),
    )
    _write_temp_env(root)
    return root, _subprocess_env()


def _run_bootstrap(root: Path, env: dict[str, str]) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, str(root / "bootstrap_db.py")],
        cwd=root,
        env=env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=180,
    )


def _sqlite_query(db_path: Path, sql: str, params: tuple = ()) -> list[tuple]:
    conn = sqlite3.connect(db_path)
    try:
        return conn.execute(sql, params).fetchall()
    finally:
        conn.close()


def _sqlite_columns(db_path: Path, table: str) -> set[str]:
    return {
        row[1] for row in _sqlite_query(db_path, f'PRAGMA table_info("{table}")')
    }


def _sqlite_perm_codes(db_path: Path) -> set[str]:
    return {row[0] for row in _sqlite_query(db_path, "SELECT code FROM permissions")}


def _role_perm_codes_sqlite(db_path: Path, role_code: str) -> set[str]:
    rows = _sqlite_query(
        db_path,
        "SELECT p.code FROM permissions p "
        "JOIN role_permissions rp ON rp.permission_id = p.id "
        "JOIN roles r ON r.id = rp.role_id "
        "WHERE r.code = ?",
        (role_code,),
    )
    return {row[0] for row in rows}


# ===========================================================================
# 1. 空库全量初始化
# ===========================================================================

async def test_full_initialize_empty_db(isolated_db, default_password_hash):
    async with isolated_db.session_factory() as db:
        await full_initialize(db)

    state = await _load_state(isolated_db.session_factory)

    # 权限恰为 FR-B4 清单 44 项，无通配/废弃编码
    assert set(state["perms"].keys()) == set(EXPECTED_PERMISSION_CODES)
    assert len(state["perms"]) == 44
    assert not (set(state["perms"]) & set(DEPRECATED_PERMISSION_CODES))
    assert all("*" not in code for code in state["perms"])
    catalog_names = {str(item.code): item.name for item in init_data.PERMISSION_CATALOG}
    for code, (name, _desc) in state["perms"].items():
        assert name == catalog_names[code]

    # 默认角色及权限
    assert set(state["roles"]) == {"admin", "operator"}
    assert state["roles"]["admin"]["perms"] == set(EXPECTED_PERMISSION_CODES)
    assert state["roles"]["operator"]["perms"] == set(OPERATOR_PERMISSION_CODES)

    # 演示账号
    admin = state["users"]["admin"]
    assert admin["email"] == "admin@example.com"
    assert admin["is_superuser"] is True and admin["is_active"] is True
    assert admin["roles"] == {"admin"}
    assert verify_password("123456", admin["hashed_password"])
    assert admin["token_version"] == 0

    operator = state["users"]["operator"]
    assert operator["email"] == "operator@example.com"
    assert operator["is_superuser"] is False and operator["is_active"] is True
    assert operator["roles"] == {"operator"}
    assert verify_password("123456", operator["hashed_password"])

    assert state["meta"] == "2"

    # 演示业务数据存在
    async with isolated_db.session_factory() as db:
        assert await _count(db, ModelProvider) == len(init_data.PROVIDER_DEFS)
        assert await _count(db, LLMModel) == len(init_data.MODEL_DEFS)
        assert await _count(db, Prompt) == len(init_data.PROMPT_DEFS)
        assert await _count(db, PromptVersion) == len(init_data.PROMPT_DEFS)
        expected_kb_docs = sum(
            len(k["documents"]) for k in init_data.KNOWLEDGE_DEFS
        )
        expected_segments = sum(
            len(d["segments"])
            for k in init_data.KNOWLEDGE_DEFS
            for d in k["documents"]
        )
        assert await _count(db, KnowledgeBase) == len(init_data.KNOWLEDGE_DEFS)
        assert await _count(db, Document) == expected_kb_docs
        assert await _count(db, Segment) == expected_segments
        assert await _count(db, Tool) == len(init_data.TOOL_DEFS)
        assert await _count(db, Agent) == len(init_data.AGENT_DEFS)
        assert await _count(db, AgentVersion) == len(init_data.AGENT_DEFS)


async def test_full_initialize_is_idempotent(isolated_db):
    async with isolated_db.session_factory() as db:
        await full_initialize(db)
    first = await _load_state(isolated_db.session_factory)

    async with isolated_db.session_factory() as db:
        await full_initialize(db)
    second = await _load_state(isolated_db.session_factory)

    assert first["perms"] == second["perms"]
    assert first["roles"] == second["roles"]
    assert first["providers"] == second["providers"]
    assert first["models"] == second["models"]
    assert first["prompts"] == second["prompts"]
    assert first["meta"] == second["meta"] == "2"
    assert first["role_perm_count"] == second["role_perm_count"]
    assert first["user_role_count"] == second["user_role_count"]
    assert len(second["users"]) == 2
    assert len(second["roles"]) == 2


# ===========================================================================
# 2. 存量库升级
# ===========================================================================

async def test_upgrade_rbac_if_needed_from_legacy_data(
    isolated_db, default_password_hash, legacy_password_hash
):
    await _insert_legacy_data(
        isolated_db.engine,
        default_hash=default_password_hash,
        legacy_hash=legacy_password_hash,
        has_token_version=True,
    )
    before = await _load_state(isolated_db.session_factory)
    assert len(before["perms"]) == 13
    assert "agent:*" in before["perms"]

    async with isolated_db.session_factory() as db:
        changed = await upgrade_rbac_if_needed(db)
    assert changed is True

    state = await _load_state(isolated_db.session_factory)

    # 仅清理 6 项废弃编码，保留自定义权限，名称/描述不覆盖
    assert not (set(state["perms"]) & set(DEPRECATED_PERMISSION_CODES))
    assert "custom:list" in state["perms"]
    assert state["perms"]["custom:list"] == ("自定义权限", "保留我")
    assert state["perms"]["user:list"] == ("旧用户查看", "旧描述")
    assert state["perms"]["user:create"] == ("旧创建用户", "旧描述")
    assert set(state["perms"]) == set(EXPECTED_PERMISSION_CODES) | {"custom:list"}
    assert len(state["perms"]) == 45

    # 角色与默认权限补齐
    assert {"admin", "operator", "auditor"} <= set(state["roles"])
    assert state["roles"]["auditor"]["name"] == "审计员"
    assert state["roles"]["auditor"]["description"] == "自定义角色描述"
    assert state["roles"]["admin"]["perms"] == set(EXPECTED_PERMISSION_CODES)
    assert state["roles"]["operator"]["perms"] == set(OPERATOR_PERMISSION_CODES)
    assert state["roles"]["auditor"]["perms"] == {"user:list", "custom:list"}

    # 用户保留
    assert set(state["users"]) == {"admin", "zhangsan", "operator"}
    assert state["users"]["admin"]["hashed_password"] == default_password_hash
    assert state["users"]["admin"]["roles"] == {"admin"}

    zhangsan = state["users"]["zhangsan"]
    assert zhangsan["email"] == "zhangsan@example.com"
    assert zhangsan["hashed_password"] == legacy_password_hash
    assert verify_password("legacy-pass", zhangsan["hashed_password"])
    assert zhangsan["is_superuser"] is False
    assert zhangsan["roles"] == {"auditor"}

    # 既有 operator 账号不重置密码、不改超管标志，并补充绑定 operator 角色
    operator = state["users"]["operator"]
    assert operator["email"] == "operator@legacy.example.com"
    assert operator["hashed_password"] == legacy_password_hash
    assert verify_password("legacy-pass", operator["hashed_password"])
    assert verify_password("123456", operator["hashed_password"]) is False
    assert operator["is_superuser"] is True
    assert operator["roles"] == {"auditor", "operator"}

    # 业务数据保留
    assert LEGACY_BUSINESS["provider"] in state["providers"]
    assert LEGACY_BUSINESS["model"] in state["models"]
    assert LEGACY_BUSINESS["prompt"] in state["prompts"]

    # 标记写入，关联表无废弃权限残留
    assert state["meta"] == "2"
    deprecated_ids = [
        row[0]
        for row in _sqlite_query(
            isolated_db.db_path,
            "SELECT id FROM permissions WHERE code LIKE '%*%' OR code='user:update'",
        )
    ]
    assert deprecated_ids == []
    async with isolated_db.session_factory() as db:
        deprecated_rows = await db.execute(
            text(
                "SELECT COUNT(*) FROM role_permissions rp "
                "JOIN permissions p ON p.id = rp.permission_id "
                "WHERE p.code IN ('user:update','agent:*','model:*','prompt:*',"
                "'knowledge:*','tool:*')"
            )
        )
        assert deprecated_rows.scalar_one() == 0


async def test_upgrade_creates_operator_account_when_missing(
    isolated_db, default_password_hash, legacy_password_hash
):
    await _insert_legacy_data(
        isolated_db.engine,
        default_hash=default_password_hash,
        legacy_hash=legacy_password_hash,
        has_token_version=True,
    )
    async with isolated_db.session_factory() as db:
        await db.execute(text("DELETE FROM user_roles WHERE user_id = 3"))
        await db.execute(text("DELETE FROM users WHERE username = 'operator'"))
        await db.commit()
        assert await db.scalar(select(func.count()).select_from(User)) == 2

    async with isolated_db.session_factory() as db:
        changed = await upgrade_rbac_if_needed(db)
    assert changed is True

    state = await _load_state(isolated_db.session_factory)
    assert "operator" in state["users"]
    operator = state["users"]["operator"]
    assert operator["email"] == "operator@example.com"
    assert operator["is_superuser"] is False
    assert operator["is_active"] is True
    assert operator["roles"] == {"operator"}
    assert verify_password("123456", operator["hashed_password"])
    assert state["roles"]["operator"]["perms"] == set(OPERATOR_PERMISSION_CODES)
    # 既有用户保持
    assert "zhangsan" in state["users"]


async def test_upgrade_idempotent_and_gate_does_not_revive(
    isolated_db, default_password_hash, legacy_password_hash
):
    await _insert_legacy_data(
        isolated_db.engine,
        default_hash=default_password_hash,
        legacy_hash=legacy_password_hash,
        has_token_version=True,
    )
    async with isolated_db.session_factory() as db:
        assert await upgrade_rbac_if_needed(db) is True
    first = await _load_state(isolated_db.session_factory)

    # 重复执行：不产生重复数据、不报错、返回 False
    async with isolated_db.session_factory() as db:
        assert await upgrade_rbac_if_needed(db) is False
    second = await _load_state(isolated_db.session_factory)
    assert first == second

    # 模拟管理员调整：移除 admin 的 agent:list；删除 operator 账号与 operator 角色
    async with isolated_db.session_factory() as db:
        await db.execute(
            text(
                "DELETE FROM role_permissions WHERE role_id = 1 AND permission_id = "
                "(SELECT id FROM permissions WHERE code = 'agent:list')"
            )
        )
        await db.execute(text("DELETE FROM user_roles WHERE user_id = 3"))
        await db.execute(text("DELETE FROM users WHERE id = 3"))
        await db.execute(text("DELETE FROM user_roles WHERE role_id = 2"))
        await db.execute(text("DELETE FROM role_permissions WHERE role_id = 2"))
        await db.execute(text("DELETE FROM roles WHERE id = 2"))
        await db.commit()

    mutated = await _load_state(isolated_db.session_factory)
    assert "operator" not in mutated["roles"]
    assert "operator" not in mutated["users"]
    assert "agent:list" not in mutated["roles"]["admin"]["perms"]
    perms_before = set(mutated["perms"])

    async with isolated_db.session_factory() as db:
        assert await upgrade_rbac_if_needed(db) is False

    after = await _load_state(isolated_db.session_factory)
    # 闸门 >=2：不恢复被移除权限、不重建被删除的角色/账号
    assert "agent:list" not in after["roles"]["admin"]["perms"]
    assert "operator" not in after["roles"]
    assert "operator" not in after["users"]
    assert set(after["perms"]) == perms_before
    assert after["meta"] == "2"


async def test_upgrade_gate_respects_numeric_version_greater_than_2(
    isolated_db, default_password_hash, legacy_password_hash
):
    await _insert_legacy_data(
        isolated_db.engine,
        default_hash=default_password_hash,
        legacy_hash=legacy_password_hash,
        has_token_version=True,
    )
    async with isolated_db.session_factory() as db:
        db.add(SystemMeta(key="rbac_seed_version", value="10"))
        await db.commit()

    async with isolated_db.session_factory() as db:
        assert await upgrade_rbac_if_needed(db) is False

    state = await _load_state(isolated_db.session_factory)
    assert state["meta"] == "10"
    # 未做任何清理/补齐
    assert set(DEPRECATED_PERMISSION_CODES) <= set(state["perms"])
    assert set(state["roles"]) == {"admin", "operator", "auditor"}
    assert "agent:list" not in state["roles"]["admin"]["perms"]


async def test_upgrade_missing_token_version_raises_readable_error(isolated_db):
    async with isolated_db.engine.begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO permissions (id, code, name, description, created_at, updated_at) "
                "VALUES (99, 'keep:list', '保留权限', NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
            )
        )
        await conn.execute(text("ALTER TABLE users DROP COLUMN token_version"))

    async with isolated_db.session_factory() as db:
        with pytest.raises(RuntimeError) as exc_info:
            await upgrade_rbac_if_needed(db)
    msg = str(exc_info.value)
    assert "token_version" in msg
    assert "alembic upgrade head" in msg
    assert_readable_chinese(msg)

    # 失败不破坏已有数据
    assert _sqlite_perm_codes(isolated_db.db_path) == {"keep:list"}


async def test_upgrade_missing_system_meta_raises_readable_error(isolated_db):
    async with isolated_db.engine.begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO permissions (id, code, name, description, created_at, updated_at) "
                "VALUES (99, 'keep:list', '保留权限', NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
            )
        )
        await conn.execute(text("DROP TABLE system_meta"))

    async with isolated_db.session_factory() as db:
        with pytest.raises(RuntimeError) as exc_info:
            await upgrade_rbac_if_needed(db)
    msg = str(exc_info.value)
    assert "system_meta" in msg
    assert "alembic upgrade head" in msg
    assert_readable_chinese(msg)
    assert _sqlite_perm_codes(isolated_db.db_path) == {"keep:list"}


# ===========================================================================
# 3. init_data.py --rbac-upgrade CLI
# ===========================================================================

async def test_cli_rbac_upgrade_works_and_is_idempotent(
    temp_root, default_password_hash, legacy_password_hash
):
    workdir = temp_root / f"cli_upgrade_{uuid.uuid4().hex[:8]}"
    workdir.mkdir()
    _write_temp_env(workdir)
    db_path = workdir / "chenguang.db"
    await prepare_legacy_db(
        db_path,
        default_hash=default_password_hash,
        legacy_hash=legacy_password_hash,
        drop_v2_columns=False,
    )

    proc = _run_init_data(workdir, "--rbac-upgrade")
    assert proc.returncode == 0, f"stdout={proc.stdout}\nstderr={proc.stderr}"
    assert "增量升级完成" in proc.stdout
    assert "rbac_seed_version=2" in proc.stdout

    codes = _sqlite_perm_codes(db_path)
    assert codes == set(EXPECTED_PERMISSION_CODES) | {"custom:list"}
    assert _role_perm_codes_sqlite(db_path, "admin") == set(EXPECTED_PERMISSION_CODES)
    assert _role_perm_codes_sqlite(db_path, "operator") == set(OPERATOR_PERMISSION_CODES)
    assert _sqlite_query(
        db_path, "SELECT value FROM system_meta WHERE key='rbac_seed_version'"
    ) == [("2",)]
    assert _sqlite_query(db_path, "SELECT COUNT(*) FROM users") == [(3,)]

    # 再次执行：闸门跳过，结果不变
    proc2 = _run_init_data(workdir, "--rbac-upgrade")
    assert proc2.returncode == 0, f"stdout={proc2.stdout}\nstderr={proc2.stderr}"
    assert "跳过升级" in proc2.stdout
    assert _sqlite_perm_codes(db_path) == codes
    assert _sqlite_query(db_path, "SELECT COUNT(*) FROM users") == [(3,)]
    assert _sqlite_query(db_path, "SELECT COUNT(*) FROM roles") == [(3,)]


async def test_cli_rbac_upgrade_missing_schema_returns_readable_error(
    temp_root, default_password_hash, legacy_password_hash
):
    # 1) 空库（无 users / 无 token_version）
    workdir1 = temp_root / f"cli_empty_{uuid.uuid4().hex[:8]}"
    workdir1.mkdir()
    _write_temp_env(workdir1)
    proc1 = _run_init_data(workdir1, "--rbac-upgrade")
    assert proc1.returncode == 1
    assert "表结构未升级" in proc1.stderr
    assert "alembic upgrade head" in proc1.stderr

    # 2) V1 表结构（有用户数据但无 token_version / system_meta）
    workdir2 = temp_root / f"cli_v1_{uuid.uuid4().hex[:8]}"
    workdir2.mkdir()
    _write_temp_env(workdir2)
    db2 = workdir2 / "chenguang.db"
    await prepare_legacy_db(
        db2,
        default_hash=default_password_hash,
        legacy_hash=legacy_password_hash,
        drop_v2_columns=True,
    )
    proc2 = _run_init_data(workdir2, "--rbac-upgrade")
    assert proc2.returncode == 1
    assert "token_version" in proc2.stderr
    assert "alembic upgrade head" in proc2.stderr
    assert_readable_chinese(proc2.stderr)
    # 数据未被破坏
    assert _sqlite_query(db2, "SELECT COUNT(*) FROM users") == [(3,)]
    assert _sqlite_query(
        db2, "SELECT email FROM users WHERE username='zhangsan'"
    ) == [("zhangsan@example.com",)]

    # 3) 有 token_version 但缺 system_meta 表
    workdir3 = temp_root / f"cli_nometa_{uuid.uuid4().hex[:8]}"
    workdir3.mkdir()
    _write_temp_env(workdir3)
    db3 = workdir3 / "chenguang.db"
    await prepare_legacy_db(
        db3,
        default_hash=default_password_hash,
        legacy_hash=legacy_password_hash,
        drop_v2_columns=False,
    )
    conn = sqlite3.connect(db3)
    try:
        conn.execute("DROP TABLE system_meta")
        conn.commit()
    finally:
        conn.close()
    proc3 = _run_init_data(workdir3, "--rbac-upgrade")
    assert proc3.returncode == 1
    assert "system_meta" in proc3.stderr
    assert "alembic upgrade head" in proc3.stderr
    assert _sqlite_query(db3, "SELECT COUNT(*) FROM users") == [(3,)]


# ===========================================================================
# 4. bootstrap_db.py 四种情况（临时复制目录 + 临时库）
# ===========================================================================

async def test_bootstrap_case1_fresh_database(temp_root):
    root, env = _make_bootstrap_root(temp_root, "fresh")
    proc = _run_bootstrap(root, env)
    assert proc.returncode == 0, f"stdout={proc.stdout}\nstderr={proc.stderr}"
    assert "未发现数据库文件" in proc.stdout
    assert "数据库初始化完成" in proc.stdout

    db_path = root / "chenguang.db"
    assert db_path.exists()
    assert _sqlite_perm_codes(db_path) == set(EXPECTED_PERMISSION_CODES)
    assert _role_perm_codes_sqlite(db_path, "admin") == set(EXPECTED_PERMISSION_CODES)
    assert _role_perm_codes_sqlite(db_path, "operator") == set(OPERATOR_PERMISSION_CODES)
    assert _sqlite_query(db_path, "SELECT version_num FROM alembic_version") == [
        (HEAD_REVISION,)
    ]
    assert _sqlite_query(
        db_path, "SELECT value FROM system_meta WHERE key='rbac_seed_version'"
    ) == [("2",)]
    assert {
        row[0]
        for row in _sqlite_query(db_path, "SELECT username FROM users")
    } == {"admin", "operator"}
    assert _sqlite_query(db_path, "SELECT COUNT(*) FROM model_providers")[0][0] > 0
    assert _sqlite_query(db_path, "SELECT COUNT(*) FROM agents")[0][0] > 0
    assert list(root.glob("chenguang.db.bak_*")) == []


async def test_bootstrap_case2_no_alembic_version_no_business_data_rebuild(
    temp_root,
):
    root, env = _make_bootstrap_root(temp_root, "empty_no_ver")
    db_path = root / "chenguang.db"
    conn = sqlite3.connect(db_path)
    try:
        conn.execute("CREATE TABLE users (id INTEGER PRIMARY KEY)")
        conn.commit()
    finally:
        conn.close()

    proc = _run_bootstrap(root, env)
    assert proc.returncode == 0, f"stdout={proc.stdout}\nstderr={proc.stderr}"
    assert "缺少迁移版本表且无业务数据" in proc.stdout
    assert "旧库已备份为" in proc.stdout

    backups = list(root.glob("chenguang.db.bak_*"))
    assert len(backups) == 1
    assert backups[0].exists()
    # 备份的是旧库（只有旧 users 表，无种子权限）
    assert _sqlite_query(
        backups[0], "SELECT COUNT(*) FROM users"
    ) == [(0,)]
    # 新库已完整初始化
    assert _sqlite_perm_codes(db_path) == set(EXPECTED_PERMISSION_CODES)
    assert _sqlite_query(db_path, "SELECT version_num FROM alembic_version") == [
        (HEAD_REVISION,)
    ]


async def test_bootstrap_case2_invalid_v1_schema_aborts_and_preserves_db(temp_root):
    """存量库缺 V1 必要表时给出可读错误并中止，不静默重建、保留原库。"""
    root, env = _make_bootstrap_root(temp_root, "bad_v1_schema")
    db_path = root / "chenguang.db"
    conn = sqlite3.connect(db_path)
    try:
        conn.execute("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT)")
        conn.execute("INSERT INTO users (username) VALUES ('legacy')")
        conn.commit()
    finally:
        conn.close()

    proc = _run_bootstrap(root, env)
    assert proc.returncode == 1, f"stdout={proc.stdout}\nstderr={proc.stderr}"
    assert "结构与一期（V1）末端不一致" in proc.stdout
    assert "缺少必要数据表" in proc.stdout
    assert list(root.glob("chenguang.db.bak_*")) == []
    assert _sqlite_query(db_path, "SELECT username FROM users") == [("legacy",)]


async def test_bootstrap_case2_legacy_data_without_alembic_version_upgrades(
    temp_root, default_password_hash, legacy_password_hash
):
    root, env = _make_bootstrap_root(temp_root, "legacy_no_ver")
    db_path = root / "chenguang.db"
    await prepare_legacy_db(
        db_path,
        default_hash=default_password_hash,
        legacy_hash=legacy_password_hash,
        drop_v2_columns=True,
    )
    assert "token_version" not in _sqlite_columns(db_path, "users")

    proc = _run_bootstrap(root, env)
    assert proc.returncode == 0, f"stdout={proc.stdout}\nstderr={proc.stderr}"
    assert "缺少迁移版本表但存在存量数据" in proc.stdout
    assert "V2 RBAC 数据升级完成" in proc.stdout
    assert list(root.glob("chenguang.db.bak_*")) == []

    # 结构迁移 + RBAC 升级完成
    assert "token_version" in _sqlite_columns(db_path, "users")
    assert "system_meta" in {
        row[0]
        for row in _sqlite_query(
            db_path, "SELECT name FROM sqlite_master WHERE type='table'"
        )
    }
    assert _sqlite_query(db_path, "SELECT version_num FROM alembic_version") == [
        (HEAD_REVISION,)
    ]
    assert _sqlite_query(
        db_path,
        "SELECT token_version FROM users WHERE username='zhangsan'",
    ) == [(0,)]

    codes = _sqlite_perm_codes(db_path)
    assert codes == set(EXPECTED_PERMISSION_CODES) | {"custom:list"}
    assert not (codes & set(DEPRECATED_PERMISSION_CODES))
    assert _role_perm_codes_sqlite(db_path, "admin") == set(EXPECTED_PERMISSION_CODES)
    assert _role_perm_codes_sqlite(db_path, "operator") == set(OPERATOR_PERMISSION_CODES)
    assert _role_perm_codes_sqlite(db_path, "auditor") == {
        "user:list",
        "custom:list",
    }
    assert _sqlite_query(
        db_path, "SELECT name, description FROM permissions WHERE code='user:list'"
    ) == [("旧用户查看", "旧描述")]
    assert _sqlite_query(
        db_path, "SELECT value FROM system_meta WHERE key='rbac_seed_version'"
    ) == [("2",)]

    # 旧用户与业务数据保留，operator 标志/密码保留
    users = {
        row[0]: row
        for row in _sqlite_query(
            db_path,
            "SELECT username, email, hashed_password, is_superuser FROM users",
        )
    }
    assert set(users) == {"admin", "zhangsan", "operator"}
    assert users["zhangsan"][1] == "zhangsan@example.com"
    assert users["operator"][1] == "operator@legacy.example.com"
    assert users["operator"][2] == legacy_password_hash
    assert users["operator"][3] == 1
    assert _sqlite_query(
        db_path, "SELECT name FROM model_providers"
    ) == [(LEGACY_BUSINESS["provider"],)]
    assert _sqlite_query(db_path, "SELECT name FROM prompts") == [
        (LEGACY_BUSINESS["prompt"],)
    ]


async def test_bootstrap_case3_normal_upgrade_from_v1_and_second_run_idempotent(
    temp_root, default_password_hash, legacy_password_hash
):
    root, env = _make_bootstrap_root(temp_root, "v1_with_ver")
    db_path = root / "chenguang.db"
    await prepare_legacy_db(
        db_path,
        default_hash=default_password_hash,
        legacy_hash=legacy_password_hash,
        drop_v2_columns=True,
    )
    conn = sqlite3.connect(db_path)
    try:
        conn.execute(
            "CREATE TABLE alembic_version (version_num VARCHAR(32) NOT NULL PRIMARY KEY)"
        )
        conn.execute("INSERT INTO alembic_version VALUES (?)", (V1_HEAD_REVISION,))
        conn.commit()
    finally:
        conn.close()

    proc = _run_bootstrap(root, env)
    assert proc.returncode == 0, f"stdout={proc.stdout}\nstderr={proc.stderr}"
    assert "数据库结构已是最新版本" in proc.stdout
    assert "V2 RBAC 数据升级完成" in proc.stdout
    assert list(root.glob("chenguang.db.bak_*")) == []

    assert "token_version" in _sqlite_columns(db_path, "users")
    assert _sqlite_query(db_path, "SELECT version_num FROM alembic_version") == [
        (HEAD_REVISION,)
    ]
    assert _sqlite_perm_codes(db_path) == set(EXPECTED_PERMISSION_CODES) | {
        "custom:list"
    }
    assert _role_perm_codes_sqlite(db_path, "admin") == set(EXPECTED_PERMISSION_CODES)
    assert _role_perm_codes_sqlite(db_path, "operator") == set(OPERATOR_PERMISSION_CODES)
    assert _sqlite_query(
        db_path, "SELECT value FROM system_meta WHERE key='rbac_seed_version'"
    ) == [("2",)]
    assert _sqlite_query(db_path, "SELECT COUNT(*) FROM users") == [(3,)]

    snapshot = {
        "perms": _sqlite_perm_codes(db_path),
        "users": _sqlite_query(db_path, "SELECT COUNT(*) FROM users"),
        "roles": _sqlite_query(db_path, "SELECT COUNT(*) FROM roles"),
        "role_perms": _sqlite_query(
            db_path, "SELECT COUNT(*) FROM role_permissions"
        ),
        "user_roles": _sqlite_query(db_path, "SELECT COUNT(*) FROM user_roles"),
    }

    proc2 = _run_bootstrap(root, env)
    assert proc2.returncode == 0, f"stdout={proc2.stdout}\nstderr={proc2.stderr}"
    assert "数据库结构已是最新版本" in proc2.stdout
    assert "跳过升级" in proc2.stdout
    assert list(root.glob("chenguang.db.bak_*")) == []

    assert _sqlite_perm_codes(db_path) == snapshot["perms"]
    assert _sqlite_query(db_path, "SELECT COUNT(*) FROM users") == snapshot["users"]
    assert _sqlite_query(db_path, "SELECT COUNT(*) FROM roles") == snapshot["roles"]
    assert (
        _sqlite_query(db_path, "SELECT COUNT(*) FROM role_permissions")
        == snapshot["role_perms"]
    )
    assert (
        _sqlite_query(db_path, "SELECT COUNT(*) FROM user_roles")
        == snapshot["user_roles"]
    )


async def test_bootstrap_case4_migration_failure_backs_up_and_rebuilds(temp_root):
    root, env = _make_bootstrap_root(temp_root, "migration_fail")
    db_path = root / "chenguang.db"
    conn = sqlite3.connect(db_path)
    try:
        conn.execute(
            "CREATE TABLE alembic_version (version_num VARCHAR(32) NOT NULL PRIMARY KEY)"
        )
        conn.execute("INSERT INTO alembic_version VALUES ('deadbeefdeadbeef')")
        conn.execute("CREATE TABLE old_marker (note TEXT)")
        conn.execute("INSERT INTO old_marker VALUES ('legacy-data')")
        conn.commit()
    finally:
        conn.close()

    proc = _run_bootstrap(root, env)
    assert proc.returncode == 0, f"stdout={proc.stdout}\nstderr={proc.stderr}"
    assert "迁移执行失败" in proc.stdout
    assert "旧库已备份为" in proc.stdout

    backups = list(root.glob("chenguang.db.bak_*"))
    assert len(backups) == 1
    assert _sqlite_query(backups[0], "SELECT version_num FROM alembic_version") == [
        ("deadbeefdeadbeef",)
    ]
    assert _sqlite_query(backups[0], "SELECT note FROM old_marker") == [
        ("legacy-data",)
    ]
    # 新库完整重建
    assert _sqlite_perm_codes(db_path) == set(EXPECTED_PERMISSION_CODES)
    assert _sqlite_query(db_path, "SELECT version_num FROM alembic_version") == [
        (HEAD_REVISION,)
    ]
    assert _sqlite_query(
        db_path, "SELECT value FROM system_meta WHERE key='rbac_seed_version'"
    ) == [("2",)]
