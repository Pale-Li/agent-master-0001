"""RBAC 测试公共辅助函数。"""

from __future__ import annotations

import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable

import jwt as pyjwt
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.config import get_settings
from src.core.permissions import OPERATOR_PERMISSION_CODES, PermissionCode
from src.modules.permission.model import Permission
from src.modules.role.model import Role
from src.modules.user.model import User
from src.utils.jwt_utils import encode_jwt
from src.utils.password_utils import hash_password

CJK_START, CJK_END = "一", "鿿"


def contains_chinese(text: str) -> bool:
    return any(CJK_START <= ch <= CJK_END for ch in text)


def assert_readable_chinese(message: str, *, min_len: int = 2) -> None:
    assert isinstance(message, str), f"message 应为字符串: {message!r}"
    assert len(message.strip()) >= min_len, f"message 过短: {message!r}"
    assert contains_chinese(message), f"message 应为可读中文: {message!r}"


def assert_envelope(body: dict[str, Any]) -> None:
    assert isinstance(body, dict), body
    assert set(body.keys()) == {"code", "message", "data"}, body
    assert "detail" not in body


def assert_biz_error(
    resp: Any,
    expected_code: int,
    *,
    message_contains: str | Iterable[str] | None = None,
    chinese: bool = True,
    status_code: int = 200,
) -> dict[str, Any]:
    """断言业务错误响应：HTTP 200 + 统一 {code, message, data:null} 外层。"""
    assert resp.status_code == status_code, f"HTTP {resp.status_code}: {resp.text[:300]}"
    body = resp.json()
    assert_envelope(body)
    assert body["code"] == expected_code, f"期望 code={expected_code}，实际 {body}"
    assert body["data"] is None, f"错误响应 data 应为 null: {body}"
    if chinese:
        assert_readable_chinese(body["message"])
    if message_contains is not None:
        expected = (
            [message_contains]
            if isinstance(message_contains, str)
            else list(message_contains)
        )
        for kw in expected:
            assert kw in body["message"], f"message {body['message']!r} 缺少 {kw!r}"
    return body


def assert_api_success(resp: Any) -> dict[str, Any]:
    assert resp.status_code == 200, f"HTTP {resp.status_code}: {resp.text[:300]}"
    body = resp.json()
    assert_envelope(body)
    assert body["code"] == 200, body
    return body


def make_token(
    user_id: int | str,
    username: str = "user",
    email: str = "user@example.com",
    tv: Any = 0,
    *,
    extra: dict[str, Any] | None = None,
) -> str:
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "username": username,
        "email": email,
        "tv": tv,
    }
    if extra:
        payload.update(extra)
    return encode_jwt(payload)


def token_for_user(user: User) -> str:
    return make_token(
        user.id,
        username=user.username,
        email=user.email,
        tv=user.token_version,
    )


def auth_headers(token: str | None) -> dict[str, str]:
    if token is None:
        return {}
    return {"Authorization": f"Bearer {token}"}


def sign_raw(
    payload: dict[str, Any],
    *,
    secret: str | None = None,
    algorithm: str | None = None,
) -> str:
    """用配置密钥（或指定密钥/算法）签发原始 token，用于非法/过期 token 测试。"""
    settings = get_settings()
    return pyjwt.encode(
        payload,
        key=secret or settings.JWT_SECRET_KEY,
        algorithm=algorithm or settings.JWT_ALGORITHM,
    )


def expired_token_payload(user_id: int | str, tv: Any = 0) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    return {
        "sub": str(user_id),
        "username": "expired",
        "email": "expired@example.com",
        "tv": tv,
        "iat": now - timedelta(minutes=60),
        "exp": now - timedelta(minutes=1),
    }


def sign_expired(
    user_id: int | str,
    tv: Any = 0,
    *,
    secret: str | None = None,
    algorithm: str | None = None,
) -> str:
    return sign_raw(
        expired_token_payload(user_id, tv),
        secret=secret,
        algorithm=algorithm,
    )


async def seed_captcha(redis: Any, code: str = "ABCD", key: str | None = None) -> str:
    key = key or uuid.uuid4().hex
    await redis.set(f"captcha:{key}", code, ex=300)
    return key


async def do_login(
    client: Any,
    redis: Any,
    username: str,
    password: str = "123456",
    *,
    captcha_key: str | None = None,
    captcha_code: str = "ABCD",
    stored_code: str | None = "ABCD",
) -> Any:
    """辅助登录：自动写入验证码并 POST /auth/login，返回 httpx.Response。"""
    key = captcha_key or uuid.uuid4().hex
    if stored_code is not None:
        await redis.set(f"captcha:{key}", stored_code, ex=300)
    return await client.post(
        "/api/v1/auth/login",
        json={
            "username": username,
            "password": password,
            "captcha_key": key,
            "captcha_code": captcha_code,
        },
    )


async def login_token(
    client: Any,
    redis: Any,
    username: str,
    password: str = "123456",
) -> str:
    resp = await do_login(client, redis, username, password)
    body = assert_api_success(resp)
    return body["data"]["access_token"]


async def get_permission_by_code(session: AsyncSession, code: str) -> Permission | None:
    return await session.scalar(select(Permission).where(Permission.code == code))


async def get_role_by_code(session: AsyncSession, code: str) -> Role | None:
    return await session.scalar(select(Role).where(Role.code == code))


async def get_user_by_username(session: AsyncSession, username: str) -> User | None:
    return await session.scalar(select(User).where(User.username == username))


async def create_role_in_db(
    session: AsyncSession,
    code: str,
    name: str | None = None,
    *,
    permission_codes: Iterable[str] | None = None,
    description: str | None = None,
) -> Role:
    role = Role(code=code, name=name or code, description=description)
    if permission_codes:
        codes = list(permission_codes)
        perms = (
            await session.scalars(select(Permission).where(Permission.code.in_(codes)))
        ).all()
        assert len(perms) == len(set(codes)), f"权限编码不存在: {codes}"
        role.permissions = list(perms)
    session.add(role)
    await session.commit()
    return role


async def create_permission_in_db(
    session: AsyncSession,
    code: str,
    name: str | None = None,
    description: str | None = None,
) -> Permission:
    perm = Permission(code=code, name=name or code, description=description)
    session.add(perm)
    await session.commit()
    return perm


async def create_user_in_db(
    session: AsyncSession,
    username: str,
    *,
    email: str | None = None,
    password_hash: str,
    roles: Iterable[Role] | None = None,
    is_superuser: bool = False,
    is_active: bool = True,
    token_version: int = 0,
) -> User:
    user = User(
        username=username,
        email=email or f"{username}@example.com",
        hashed_password=password_hash,
        is_active=is_active,
        is_superuser=is_superuser,
        token_version=token_version,
    )
    if roles:
        user.roles = list(roles)
    session.add(user)
    await session.commit()
    return user


async def assign_role_permissions(
    session: AsyncSession, role: Role, permission_codes: Iterable[str]
) -> None:
    codes = list(permission_codes)
    perms = (
        await session.scalars(select(Permission).where(Permission.code.in_(codes)))
    ).all()
    assert len(perms) == len(set(codes))
    role.permissions = list(perms)
    await session.commit()


def hash_with_cost(plain: str) -> str:
    """测试辅助：按项目算法生成哈希。"""
    return hash_password(plain)
