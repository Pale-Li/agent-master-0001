"""RBAC 测试公共夹具：隔离临时 SQLite（系统临时目录）、fakeredis、ASGI 客户端。

所有测试均不访问开发库 ``chenguang.db``：每个测试在系统临时目录创建独立
SQLite 文件，通过依赖覆盖注入独立引擎/会话与 fakeredis，测试结束清理。
"""

from __future__ import annotations

import shutil
import tempfile
import uuid
from dataclasses import dataclass
from pathlib import Path
from types import SimpleNamespace
from typing import Any, AsyncIterator, Callable

import fakeredis.aioredis
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

# 导入全部 ORM 模型，确保 Base.metadata 包含所有表
import src.modules.agent.model  # noqa: F401
import src.modules.knowledge.model  # noqa: F401
import src.modules.model.model  # noqa: F401
import src.modules.permission.model  # noqa: F401
import src.modules.prompt.model  # noqa: F401
import src.modules.provider.model  # noqa: F401
import src.modules.role.model  # noqa: F401
import src.modules.system_meta.model  # noqa: F401
import src.modules.tool.model  # noqa: F401
import src.modules.user.model  # noqa: F401
from src.core.base_model import Base
from src.core.config import get_settings
from src.core.permissions import (
    OPERATOR_PERMISSION_CODES,
    PERMISSION_CATALOG,
)
from src.infra.database import enable_sqlite_foreign_keys, get_db
from src.infra.redis_cache import get_redis_client
from src.main import app as fastapi_app
from src.modules.permission.model import Permission
from src.modules.role.model import Role
from src.modules.system_meta.model import SystemMeta
from src.modules.user.model import User
from src.utils.password_utils import hash_password
from test.rbac_test_utils import make_token

REPO_ROOT = Path(__file__).resolve().parent.parent
DEV_DB_PATH = REPO_ROOT / "chenguang.db"


# ---------------------------------------------------------------------------
# 全局隔离与开发库保护
# ---------------------------------------------------------------------------

@pytest.fixture(autouse=True)
def _clear_settings_cache():
    """每个测试前后清理 Settings 单例缓存，避免环境变量/配置测试串扰。"""
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


@pytest.fixture(scope="session", autouse=True)
def _guard_dev_database():
    """确保整个测试过程未触碰开发库 chenguang.db（记录并比对大小/mtime）。"""
    if DEV_DB_PATH.exists():
        st = DEV_DB_PATH.stat()
        before: tuple[int, int] | None = (st.st_size, st.st_mtime_ns)
    else:
        before = None
    yield
    if DEV_DB_PATH.exists():
        st = DEV_DB_PATH.stat()
        after: tuple[int, int] | None = (st.st_size, st.st_mtime_ns)
    else:
        after = None
    assert after == before, (
        f"开发库 chenguang.db 在测试期间发生变化：{before} -> {after}"
    )


@pytest.fixture(scope="session")
def temp_root() -> Path:
    """系统临时根目录（跨盘符/跨平台可移植，测试结束整体删除）。"""
    root = Path(tempfile.mkdtemp(prefix="rbac_pytest_"))
    yield root
    shutil.rmtree(root, ignore_errors=True)


@pytest.fixture(scope="session")
def default_password_hash() -> str:
    """复用 123456 的 bcrypt 哈希，避免每个测试重复计算。"""
    return hash_password("123456")


@pytest.fixture(scope="session")
def legacy_password_hash() -> str:
    """存量库测试用户的自定义密码哈希。"""
    return hash_password("legacy-pass")


# ---------------------------------------------------------------------------
# 引擎与库表
# ---------------------------------------------------------------------------

def make_engine(db_path: Path) -> AsyncEngine:
    """在指定临时 SQLite 文件上创建异步引擎并启用外键约束。"""
    engine = create_async_engine(
        f"sqlite+aiosqlite:///{db_path.as_posix()}",
        echo=False,
        connect_args={"timeout": 30},
    )
    enable_sqlite_foreign_keys(engine)
    return engine


async def create_all_tables(engine: AsyncEngine) -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)


def make_session_factory(engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


@pytest_asyncio.fixture
async def isolated_db(temp_root: Path) -> AsyncIterator[SimpleNamespace]:
    """独立临时 SQLite 库（已建全部表，未灌种子数据）。"""
    db_path = temp_root / f"isolated_{uuid.uuid4().hex}.db"
    engine = make_engine(db_path)
    await create_all_tables(engine)
    session_factory = make_session_factory(engine)
    try:
        yield SimpleNamespace(
            engine=engine,
            session_factory=session_factory,
            db_path=db_path,
        )
    finally:
        await engine.dispose()
        db_path.unlink(missing_ok=True)


# ---------------------------------------------------------------------------
# API 测试环境
# ---------------------------------------------------------------------------

@dataclass
class ApiEnv:
    client: AsyncClient
    engine: AsyncEngine
    session_factory: async_sessionmaker[AsyncSession]
    redis: Any
    db_path: Path
    admin_id: int
    admin_role_id: int
    operator_id: int
    operator_role_id: int

    @property
    def admin_token(self) -> str:
        return make_token(
            self.admin_id,
            username="admin",
            email="admin@example.com",
            tv=0,
        )

    @property
    def operator_token(self) -> str:
        return make_token(
            self.operator_id,
            username="operator",
            email="operator@example.com",
            tv=0,
        )

    @property
    def admin_headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.admin_token}"}

    @property
    def operator_headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.operator_token}"}


async def _seed_basic_rbac(
    session_factory: async_sessionmaker[AsyncSession],
    password_hash: str,
) -> dict[str, Any]:
    """快速写入 V2 RBAC 基线：44 权限 + admin/operator 角色与账号。"""
    async with session_factory() as db:
        perms = [
            Permission(
                code=str(item.code),
                name=item.name,
                description=item.description or None,
            )
            for item in PERMISSION_CATALOG
        ]
        db.add_all(perms)
        await db.flush()
        by_code = {p.code: p for p in perms}

        admin_role = Role(
            code="admin", name="管理员", description="系统管理员,拥有全部权限"
        )
        admin_role.permissions = list(perms)
        operator_role = Role(
            code="operator", name="运营人员", description="日常业务操作人员"
        )
        operator_role.permissions = [
            by_code[str(item.code)]
            for item in PERMISSION_CATALOG
            if item.code in OPERATOR_PERMISSION_CODES
        ]
        db.add_all([admin_role, operator_role])
        await db.flush()

        admin = User(
            username="admin",
            email="admin@example.com",
            hashed_password=password_hash,
            is_active=True,
            is_superuser=True,
            token_version=0,
        )
        admin.roles = [admin_role]
        operator = User(
            username="operator",
            email="operator@example.com",
            hashed_password=password_hash,
            is_active=True,
            is_superuser=False,
            token_version=0,
        )
        operator.roles = [operator_role]
        db.add_all([admin, operator])
        await db.flush()

        db.add(SystemMeta(key="rbac_seed_version", value="2"))
        await db.commit()
        return {
            "admin_id": admin.id,
            "admin_role_id": admin_role.id,
            "operator_id": operator.id,
            "operator_role_id": operator_role.id,
        }


async def _collect_principals(
    session_factory: async_sessionmaker[AsyncSession],
) -> dict[str, Any]:
    async with session_factory() as db:
        admin = await db.scalar(select(User).where(User.username == "admin"))
        operator = await db.scalar(select(User).where(User.username == "operator"))
        admin_role = await db.scalar(select(Role).where(Role.code == "admin"))
        operator_role = await db.scalar(select(Role).where(Role.code == "operator"))
        assert admin and operator and admin_role and operator_role
        return {
            "admin_id": admin.id,
            "admin_role_id": admin_role.id,
            "operator_id": operator.id,
            "operator_role_id": operator_role.id,
        }


async def _make_api_env(
    temp_root: Path,
    seed: Callable[[async_sessionmaker[AsyncSession]], Any],
) -> AsyncIterator[ApiEnv]:
    db_path = temp_root / f"api_{uuid.uuid4().hex}.db"
    engine = make_engine(db_path)
    await create_all_tables(engine)
    session_factory = make_session_factory(engine)
    principals = await seed(session_factory)

    fake_redis = fakeredis.aioredis.FakeRedis(decode_responses=True)

    async def override_get_db() -> AsyncIterator[AsyncSession]:
        async with session_factory() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    previous_db = fastapi_app.dependency_overrides.get(get_db)
    previous_redis = fastapi_app.dependency_overrides.get(get_redis_client)
    fastapi_app.dependency_overrides[get_db] = override_get_db
    fastapi_app.dependency_overrides[get_redis_client] = lambda: fake_redis

    transport = ASGITransport(app=fastapi_app)
    env: ApiEnv | None = None
    try:
        async with AsyncClient(
            transport=transport, base_url="http://testserver"
        ) as client:
            env = ApiEnv(
                client=client,
                engine=engine,
                session_factory=session_factory,
                redis=fake_redis,
                db_path=db_path,
                **principals,
            )
            yield env
    finally:
        if previous_db is None:
            fastapi_app.dependency_overrides.pop(get_db, None)
        else:
            fastapi_app.dependency_overrides[get_db] = previous_db
        if previous_redis is None:
            fastapi_app.dependency_overrides.pop(get_redis_client, None)
        else:
            fastapi_app.dependency_overrides[get_redis_client] = previous_redis
        try:
            await fake_redis.aclose()
        except Exception:
            pass
        await engine.dispose()
        db_path.unlink(missing_ok=True)


@pytest_asyncio.fixture
async def api_env(
    temp_root: Path, default_password_hash: str
) -> AsyncIterator[ApiEnv]:
    """基础 RBAC 环境：44 权限、admin/operator 角色与账号（无业务演示数据）。"""

    async def seed(session_factory: async_sessionmaker[AsyncSession]):
        return await _seed_basic_rbac(session_factory, default_password_hash)

    async for env in _make_api_env(temp_root, seed):
        yield env


@pytest_asyncio.fixture
async def demo_api_env(temp_root: Path) -> AsyncIterator[ApiEnv]:
    """完整演示环境：调用 init_data.full_initialize 灌入 RBAC + 业务演示数据。"""
    from init_data import full_initialize

    async def seed(session_factory: async_sessionmaker[AsyncSession]):
        async with session_factory() as db:
            await full_initialize(db)
        return await _collect_principals(session_factory)

    async for env in _make_api_env(temp_root, seed):
        yield env


@pytest_asyncio.fixture
async def db_session(api_env: ApiEnv) -> AsyncIterator[AsyncSession]:
    """与 API 共用同一临时库的直连会话（用于断言/构造测试数据）。"""
    async with api_env.session_factory() as session:
        try:
            yield session
        finally:
            await session.rollback()
