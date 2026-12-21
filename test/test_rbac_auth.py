"""RBAC V2 认证测试：验证码、登录、JWT 配置化、生产启动校验、登录态校验、日志安全。"""

from __future__ import annotations

import io
import re
import time
from pathlib import Path

import jwt as pyjwt
import pytest
from loguru import logger

from src.core.config import (
    DEV_JWT_SECRET_KEY,
    EXAMPLE_JWT_SECRET_KEY,
    INSECURE_JWT_SECRET_KEYS,
    Settings,
    get_settings,
    validate_jwt_settings,
)
from src.utils.jwt_utils import JwtVerifyError, encode_jwt, verify_jwt
from test.rbac_test_utils import (
    assert_api_success,
    assert_biz_error,
    assert_envelope,
    do_login,
    make_token,
    seed_captcha,
    sign_expired,
    sign_raw,
    token_for_user,
)

REPO_ROOT = Path(__file__).resolve().parent.parent
UNAUTHORIZED_MSG = "未登录或 token 已过期"


# ===========================================================================
# 1. 验证码（公开接口）
# ===========================================================================

async def test_health_is_public(api_env):
    resp = await api_env.client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


async def test_get_captcha_public_and_stored_in_redis(api_env):
    resp = await api_env.client.get("/api/v1/captcha")
    body = assert_api_success(resp)
    data = body["data"]
    assert set(data.keys()) == {"key", "image"}
    assert isinstance(data["key"], str) and data["key"]
    assert data["image"].startswith("data:image/png;base64,")
    assert len(data["image"]) > 100

    stored = await api_env.redis.get(f"captcha:{data['key']}")
    assert stored is not None and len(stored) == 4
    ttl = await api_env.redis.ttl(f"captcha:{data['key']}")
    assert 0 < ttl <= 300


async def test_post_captcha_verify_success_consumes_code(api_env):
    key = "captcha-verify-1"
    await api_env.redis.set(f"captcha:{key}", "A1B2", ex=300)
    # 大小写不敏感
    resp = await api_env.client.post(
        "/api/v1/captcha", json={"key": key, "code": "a1b2"}
    )
    body = assert_api_success(resp)
    assert body["data"] is True
    # 验证成功后验证码被删除，重复使用视为不存在/过期
    resp2 = await api_env.client.post(
        "/api/v1/captcha", json={"key": key, "code": "A1B2"}
    )
    assert_biz_error(resp2, 10001, message_contains="验证码")


async def test_post_captcha_wrong_code_returns_10002_and_keeps_key(api_env):
    key = "captcha-verify-wrong"
    await api_env.redis.set(f"captcha:{key}", "ABCD", ex=300)
    resp = await api_env.client.post(
        "/api/v1/captcha", json={"key": key, "code": "ZZZZ"}
    )
    assert_biz_error(resp, 10002, message_contains="验证码错误")
    assert await api_env.redis.get(f"captcha:{key}") == "ABCD"


async def test_post_captcha_missing_key_returns_10001(api_env):
    resp = await api_env.client.post(
        "/api/v1/captcha", json={"key": "not-exist", "code": "ABCD"}
    )
    assert_biz_error(resp, 10001, message_contains="验证码")


# ===========================================================================
# 2. 登录（FR-A1 / FR-A2 / AC-02）
# ===========================================================================

async def test_login_success_returns_bearer_token_with_full_payload(api_env):
    resp = await do_login(api_env.client, api_env.redis, "admin", "123456")
    body = assert_api_success(resp)
    data = body["data"]
    assert set(data.keys()) == {"access_token", "token_type"}
    assert data["token_type"] == "bearer"
    token = data["access_token"]
    assert isinstance(token, str) and token.count(".") == 2

    settings = get_settings()
    payload = pyjwt.decode(
        token,
        settings.JWT_SECRET_KEY,
        algorithms=[settings.JWT_ALGORITHM],
    )
    for claim in ("sub", "username", "email", "exp", "iat", "tv"):
        assert claim in payload, f"JWT 缺少 {claim} 声明"
    assert payload["sub"] == str(api_env.admin_id)
    assert isinstance(payload["sub"], str)
    assert payload["username"] == "admin"
    assert payload["email"] == "admin@example.com"
    assert payload["tv"] == 0 and type(payload["tv"]) is int
    assert isinstance(payload["exp"], int) and isinstance(payload["iat"], int)
    assert payload["exp"] - payload["iat"] == settings.JWT_EXPIRE_MINUTES * 60


async def test_login_updates_last_login(api_env):
    from sqlalchemy import select

    from src.modules.user.model import User

    async with api_env.session_factory() as db:
        before = await db.scalar(select(User).where(User.id == api_env.admin_id))
        assert before.last_login is None
    resp = await do_login(api_env.client, api_env.redis, "admin", "123456")
    assert_api_success(resp)
    async with api_env.session_factory() as db:
        after = await db.scalar(select(User).where(User.id == api_env.admin_id))
        assert after.last_login is not None


async def test_login_captcha_not_found_or_expired(api_env):
    resp = await do_login(
        api_env.client,
        api_env.redis,
        "admin",
        "123456",
        captcha_key="missing-key",
        stored_code=None,
    )
    assert_biz_error(resp, 10001, message_contains="验证码")

    key = "expired-key"
    await api_env.redis.set(f"captcha:{key}", "ABCD", px=1)
    import asyncio

    await asyncio.sleep(0.03)
    resp2 = await do_login(
        api_env.client,
        api_env.redis,
        "admin",
        "123456",
        captcha_key=key,
        stored_code=None,
    )
    assert_biz_error(resp2, 10001, message_contains="验证码")


async def test_login_wrong_captcha_code(api_env):
    resp = await do_login(
        api_env.client,
        api_env.redis,
        "admin",
        "123456",
        stored_code="ABCD",
        captcha_code="WXYZ",
    )
    assert_biz_error(resp, 10002, message_contains="验证码错误")


async def test_login_user_not_exist_returns_10002(api_env):
    resp = await do_login(api_env.client, api_env.redis, "ghost", "123456")
    assert_biz_error(resp, 10002, message_contains="用户不存在")


async def test_login_wrong_password_returns_10003(api_env):
    resp = await do_login(api_env.client, api_env.redis, "admin", "wrong-pass")
    assert_biz_error(resp, 10003, message_contains="密码错误")


async def test_login_overlong_password_returns_10003(api_env):
    """超过 bcrypt 72 字节的密码应归属密码错误 10003，而不是 500。"""
    resp = await do_login(api_env.client, api_env.redis, "admin", "汉" * 25)
    assert_biz_error(resp, 10003, message_contains="密码错误")


async def test_login_disabled_user_returns_10004(api_env, db_session):
    from src.modules.user.model import User

    admin_user = await db_session.get(User, api_env.admin_id)
    disabled = User(
        username="disabled_user",
        email="disabled@example.com",
        hashed_password=admin_user.hashed_password,
        is_active=False,
        is_superuser=False,
    )
    db_session.add(disabled)
    await db_session.commit()

    resp = await do_login(api_env.client, api_env.redis, "disabled_user", "123456")
    assert_biz_error(resp, 10004, message_contains="禁用")


async def test_login_captcha_consumed_after_success(api_env):
    key = "consumed-key"
    resp = await do_login(
        api_env.client, api_env.redis, "admin", "123456", captcha_key=key
    )
    assert_api_success(resp)
    resp2 = await do_login(
        api_env.client,
        api_env.redis,
        "admin",
        "123456",
        captcha_key=key,
        stored_code=None,
    )
    assert_biz_error(resp2, 10001, message_contains="验证码")


async def test_login_validation_error_is_readable_chinese(api_env):
    resp = await api_env.client.post("/api/v1/auth/login", json={})
    body = assert_biz_error(resp, 400)
    assert "不能为空" in body["message"] or "参数" in body["message"]


# ===========================================================================
# 3. JWT 配置化（FR-A2 / AC-12）
# ===========================================================================

def test_settings_production_rejects_insecure_or_empty_secret():
    for bad in ("", "   ", DEV_JWT_SECRET_KEY, EXAMPLE_JWT_SECRET_KEY):
        settings = Settings(
            _env_file=None,
            APP_ENV="production",
            JWT_SECRET_KEY=bad,
        )
        with pytest.raises(ValueError) as exc_info:
            settings.validate_jwt_settings()
        msg = str(exc_info.value)
        assert "JWT_SECRET_KEY" in msg
        assert "生产环境" in msg

    # prod / PRODUCTION 同样视为生产环境
    for env_name in ("prod", "PROD", "Production"):
        settings = Settings(_env_file=None, APP_ENV=env_name)
        with pytest.raises(ValueError):
            settings.validate_jwt_settings()


def test_settings_dev_allows_default_secret():
    settings = Settings(_env_file=None, APP_ENV="development")
    settings.validate_jwt_settings()  # 不抛异常
    assert settings.JWT_SECRET_KEY == DEV_JWT_SECRET_KEY


def test_settings_production_requires_algorithm_and_positive_expire():
    Settings(
        _env_file=None,
        APP_ENV="production",
        JWT_SECRET_KEY="a-strong-production-secret-value",
    ).validate_jwt_settings()

    with pytest.raises(ValueError) as exc_alg:
        Settings(
            _env_file=None,
            APP_ENV="production",
            JWT_SECRET_KEY="a-strong-production-secret-value",
            JWT_ALGORITHM="",
        ).validate_jwt_settings()
    assert "JWT_ALGORITHM" in str(exc_alg.value)

    with pytest.raises(ValueError) as exc_exp:
        Settings(
            _env_file=None,
            APP_ENV="production",
            JWT_SECRET_KEY="a-strong-production-secret-value",
            JWT_EXPIRE_MINUTES=0,
        ).validate_jwt_settings()
    assert "JWT_EXPIRE_MINUTES" in str(exc_exp.value)


def test_module_validate_jwt_settings_entry():
    validate_jwt_settings(
        Settings(
            _env_file=None,
            APP_ENV="dev",
            JWT_SECRET_KEY=EXAMPLE_JWT_SECRET_KEY,
        )
    )
    with pytest.raises(ValueError):
        validate_jwt_settings(
            Settings(_env_file=None, APP_ENV="production", JWT_SECRET_KEY="")
        )


def test_create_app_refuses_startup_in_production_with_bad_secret(monkeypatch):
    from src.main import create_app

    for bad in ("", DEV_JWT_SECRET_KEY, EXAMPLE_JWT_SECRET_KEY):
        monkeypatch.setenv("APP_ENV", "production")
        monkeypatch.setenv("JWT_SECRET_KEY", bad)
        get_settings.cache_clear()
        try:
            with pytest.raises(ValueError) as exc_info:
                create_app()
            assert "JWT_SECRET_KEY" in str(exc_info.value)
        finally:
            get_settings.cache_clear()


async def test_production_disables_docs_redoc_openapi(monkeypatch):
    from httpx import ASGITransport, AsyncClient

    from src.main import create_app

    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("JWT_SECRET_KEY", "prod-unit-test-strong-secret-0123456789")
    get_settings.cache_clear()
    try:
        prod_app = create_app()
        assert prod_app.docs_url is None
        assert prod_app.redoc_url is None
        assert prod_app.openapi_url is None
        transport = ASGITransport(app=prod_app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            for path in ("/docs", "/redoc", "/openapi.json"):
                resp = await client.get(path)
                assert resp.status_code == 404, path
                assert "detail" not in resp.json()
    finally:
        get_settings.cache_clear()


def test_jwt_expire_minutes_config_takes_effect(monkeypatch):
    try:
        monkeypatch.setenv("JWT_EXPIRE_MINUTES", "7")
        get_settings.cache_clear()
        token = encode_jwt({"sub": "1"})
        payload = verify_jwt(token)
        assert payload["exp"] - payload["iat"] == 7 * 60

        monkeypatch.setenv("JWT_EXPIRE_MINUTES", "45")
        get_settings.cache_clear()
        token2 = encode_jwt({"sub": "1"})
        payload2 = verify_jwt(token2)
        assert payload2["exp"] - payload2["iat"] == 45 * 60
    finally:
        get_settings.cache_clear()


def test_jwt_secret_config_takes_effect(monkeypatch):
    try:
        monkeypatch.setenv("JWT_SECRET_KEY", "first-unit-test-secret-0000000001")
        get_settings.cache_clear()
        token1 = encode_jwt({"sub": "1"})
        assert verify_jwt(token1)["sub"] == "1"

        monkeypatch.setenv("JWT_SECRET_KEY", "second-unit-test-secret-000000002")
        get_settings.cache_clear()
        with pytest.raises(JwtVerifyError):
            verify_jwt(token1)
        token2 = encode_jwt({"sub": "2"})
        assert verify_jwt(token2)["sub"] == "2"
    finally:
        get_settings.cache_clear()


def test_jwt_algorithm_config_takes_effect(monkeypatch):
    try:
        monkeypatch.setenv("JWT_ALGORITHM", "HS512")
        monkeypatch.setenv("JWT_SECRET_KEY", "k" * 80)
        get_settings.cache_clear()
        token = encode_jwt({"sub": "1"})
        header = pyjwt.get_unverified_header(token)
        assert header["alg"] == "HS512"
        assert verify_jwt(token)["sub"] == "1"
    finally:
        get_settings.cache_clear()


async def test_login_token_exp_follows_configured_expire_minutes(api_env, monkeypatch):
    try:
        monkeypatch.setenv("JWT_EXPIRE_MINUTES", "11")
        get_settings.cache_clear()
        resp = await do_login(api_env.client, api_env.redis, "admin", "123456")
        body = assert_api_success(resp)
        token = body["data"]["access_token"]
        settings = get_settings()
        payload = pyjwt.decode(
            token,
            settings.JWT_SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
        )
        assert payload["exp"] - payload["iat"] == 11 * 60
    finally:
        get_settings.cache_clear()


# ===========================================================================
# 4. 日志与源码安全（FR-A6 / AC-12）
# ===========================================================================

def test_src_has_no_print_statements():
    offenders: list[str] = []
    for path in (REPO_ROOT / "src").rglob("*.py"):
        text = path.read_text(encoding="utf-8")
        if "print(" in text:
            offenders.append(str(path.relative_to(REPO_ROOT)))
    assert offenders == [], f"src 中不应存在 print 调试输出: {offenders}"


def test_jwt_utils_has_no_hardcoded_secret_literal():
    jwt_utils = REPO_ROOT / "src" / "utils" / "jwt_utils.py"
    text = jwt_utils.read_text(encoding="utf-8")
    assert DEV_JWT_SECRET_KEY not in text
    assert EXAMPLE_JWT_SECRET_KEY not in text
    assert "settings.JWT_SECRET_KEY" in text

    # 全仓库 src 中不得存在 JWT_SECRET_KEY = "字面量" 形式的硬编码密钥
    pattern = re.compile(r"\bJWT_SECRET_KEY\s*(?::\s*str\s*)?=\s*[\"']")
    offenders: list[str] = []
    for path in (REPO_ROOT / "src").rglob("*.py"):
        if pattern.search(path.read_text(encoding="utf-8")):
            offenders.append(str(path.relative_to(REPO_ROOT)))
    assert offenders == [], f"存在硬编码 JWT 密钥: {offenders}"

    assert DEV_JWT_SECRET_KEY in INSECURE_JWT_SECRET_KEYS
    assert EXAMPLE_JWT_SECRET_KEY in INSECURE_JWT_SECRET_KEYS


async def test_runtime_logs_do_not_leak_token_password_or_captcha(api_env):
    buffer = io.StringIO()
    sink_id = logger.add(buffer, level="DEBUG", format="{message}")
    try:
        captcha_code = "Z9Q7"
        resp = await do_login(
            api_env.client,
            api_env.redis,
            "admin",
            "123456",
            captcha_code=captcha_code,
            stored_code=captcha_code,
        )
        body = assert_api_success(resp)
        token = body["data"]["access_token"]

        # 登录失败路径 + 受保护接口 + 非法 token 路径
        await do_login(api_env.client, api_env.redis, "admin", "WRONGPASS-987")
        await api_env.client.get(
            "/api/v1/users/me", headers={"Authorization": f"Bearer {token}"}
        )
        await api_env.client.get(
            "/api/v1/users/me", headers={"Authorization": "Bearer not-a-token"}
        )
    finally:
        logger.remove(sink_id)

    logs = buffer.getvalue()
    assert token not in logs, "日志泄露了明文 JWT token"
    assert "123456" not in logs, "日志泄露了明文密码"
    assert "WRONGPASS-987" not in logs, "日志泄露了错误密码输入"
    assert captcha_code not in logs, "日志泄露了验证码明文"
    assert "Bearer " not in logs, "日志泄露了 Authorization 头"


# ===========================================================================
# 5. 登录态校验（FR-A5 / FR-A2 tv）
# ===========================================================================

async def _assert_unauthorized(resp):
    body = assert_biz_error(resp, 401)
    assert body["message"] == UNAUTHORIZED_MSG
    return body


@pytest.mark.parametrize(
    "path",
    [
        "/api/v1/users/me",
        "/api/v1/users",
        "/api/v1/roles/",
        "/api/v1/permissions/",
        "/api/v1/agents",
    ],
)
async def test_anonymous_requests_return_unified_401(api_env, path):
    resp = await api_env.client.get(path)
    await _assert_unauthorized(resp)


@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Authorization": ""},
        {"Authorization": "Bearer"},
        {"Authorization": "Bearer "},
        {"Authorization": "Bearer    "},
        {"Authorization": "Basic dXNlcjpwYXNz"},
        {"Authorization": "Token abc.def.ghi"},
        {"Authorization": "Bearer not-a-jwt"},
        {"Authorization": "Bearer a.b.c"},
    ],
)
async def test_invalid_authorization_headers_return_unified_401(api_env, headers):
    resp = await api_env.client.get("/api/v1/users/me", headers=headers)
    await _assert_unauthorized(resp)


async def test_tampered_token_returns_401(api_env):
    token = api_env.admin_token
    tampered = token[:-2] + ("aa" if token[-2:] != "aa" else "bb")
    resp = await api_env.client.get(
        "/api/v1/users/me", headers={"Authorization": f"Bearer {tampered}"}
    )
    await _assert_unauthorized(resp)


async def test_token_signed_with_wrong_secret_returns_401(api_env):
    token = sign_raw(
        {
            "sub": str(api_env.admin_id),
            "username": "admin",
            "email": "admin@example.com",
            "tv": 0,
            "exp": int(time.time()) + 3600,
            "iat": int(time.time()),
        },
        secret="a-completely-different-secret-key",
    )
    resp = await api_env.client.get(
        "/api/v1/users/me", headers={"Authorization": f"Bearer {token}"}
    )
    await _assert_unauthorized(resp)


async def test_token_with_wrong_algorithm_returns_401(api_env):
    token = sign_raw(
        {
            "sub": str(api_env.admin_id),
            "username": "admin",
            "email": "admin@example.com",
            "tv": 0,
            "exp": int(time.time()) + 3600,
            "iat": int(time.time()),
        },
        algorithm="HS512",
        secret="k" * 80,
    )
    resp = await api_env.client.get(
        "/api/v1/users/me", headers={"Authorization": f"Bearer {token}"}
    )
    await _assert_unauthorized(resp)


async def test_expired_token_returns_401(api_env):
    token = sign_expired(api_env.admin_id, 0)
    resp = await api_env.client.get(
        "/api/v1/users/me", headers={"Authorization": f"Bearer {token}"}
    )
    await _assert_unauthorized(resp)


async def test_token_for_nonexistent_user_returns_401(api_env):
    token = make_token(999999, username="ghost", email="ghost@example.com", tv=0)
    resp = await api_env.client.get(
        "/api/v1/users/me", headers={"Authorization": f"Bearer {token}"}
    )
    await _assert_unauthorized(resp)


async def test_token_missing_sub_or_non_numeric_sub_returns_401(api_env):
    now = int(time.time())
    payload_no_sub = {
        "username": "admin",
        "email": "admin@example.com",
        "tv": 0,
        "exp": now + 3600,
        "iat": now,
    }
    for payload in (
        payload_no_sub,
        {**payload_no_sub, "sub": "not-an-int"},
        {**payload_no_sub, "sub": None},
    ):
        token = sign_raw(payload)
        resp = await api_env.client.get(
            "/api/v1/users/me", headers={"Authorization": f"Bearer {token}"}
        )
        await _assert_unauthorized(resp)


@pytest.mark.parametrize(
    "tv_value",
    ["0", True, False, 1.0, None, [0], {"v": 0}],
)
async def test_token_invalid_tv_type_or_missing_returns_401(api_env, tv_value):
    token = sign_raw(
        {
            "sub": str(api_env.admin_id),
            "username": "admin",
            "email": "admin@example.com",
            "tv": tv_value,
            "exp": int(time.time()) + 3600,
            "iat": int(time.time()),
        }
    )
    resp = await api_env.client.get(
        "/api/v1/users/me", headers={"Authorization": f"Bearer {token}"}
    )
    await _assert_unauthorized(resp)


async def test_token_missing_tv_claim_returns_401(api_env):
    token = sign_raw(
        {
            "sub": str(api_env.admin_id),
            "username": "admin",
            "email": "admin@example.com",
            "exp": int(time.time()) + 3600,
            "iat": int(time.time()),
        }
    )
    resp = await api_env.client.get(
        "/api/v1/users/me", headers={"Authorization": f"Bearer {token}"}
    )
    await _assert_unauthorized(resp)


async def test_old_token_with_mismatched_tv_returns_401(api_env):
    token = make_token(
        api_env.admin_id,
        username="admin",
        email="admin@example.com",
        tv=2,
    )
    resp = await api_env.client.get(
        "/api/v1/users/me", headers={"Authorization": f"Bearer {token}"}
    )
    await _assert_unauthorized(resp)


async def test_authenticated_request_queries_database_in_realtime(api_env):
    from src.modules.user.model import User

    # 修改用户名后同一 token 立即读取到最新用户信息（证明每次实时查库）
    async with api_env.session_factory() as db:
        user = await db.get(User, api_env.admin_id)
        user.username = "admin_renamed"
        await db.commit()
    resp = await api_env.client.get(
        "/api/v1/users/me", headers=api_env.admin_headers
    )
    body = assert_api_success(resp)
    assert body["data"]["username"] == "admin_renamed"


async def test_disabling_user_invalidates_existing_token_immediately(api_env):
    from sqlalchemy import select

    from src.modules.user.model import User

    async with api_env.session_factory() as db:
        user = await db.scalar(select(User).where(User.username == "operator"))
        user.is_active = False
        await db.commit()

    resp = await api_env.client.get(
        "/api/v1/users/me", headers=api_env.operator_headers
    )
    await _assert_unauthorized(resp)

    # 权限接口同样先返回 401 而非 403
    resp2 = await api_env.client.get(
        "/api/v1/users", headers=api_env.operator_headers
    )
    await _assert_unauthorized(resp2)

    async with api_env.session_factory() as db:
        user = await db.scalar(select(User).where(User.username == "operator"))
        user.is_active = True
        await db.commit()
    resp3 = await api_env.client.get(
        "/api/v1/users/me", headers=api_env.operator_headers
    )
    assert_api_success(resp3)


async def test_deleting_user_invalidates_existing_token_immediately(
    api_env, db_session
):
    from sqlalchemy import select

    from src.modules.user.model import User

    admin_user = await db_session.get(User, api_env.admin_id)
    user = User(
        username="temp_user",
        email="temp@example.com",
        hashed_password=admin_user.hashed_password,
        is_active=True,
        is_superuser=False,
    )
    db_session.add(user)
    await db_session.commit()
    token = token_for_user(user)

    ok = await api_env.client.get(
        "/api/v1/users/me", headers={"Authorization": f"Bearer {token}"}
    )
    assert_api_success(ok)

    async with api_env.session_factory() as db:
        target = await db.scalar(select(User).where(User.username == "temp_user"))
        await db.delete(target)
        await db.commit()

    resp = await api_env.client.get(
        "/api/v1/users/me", headers={"Authorization": f"Bearer {token}"}
    )
    await _assert_unauthorized(resp)


async def test_token_with_old_tv_after_version_bump_then_new_tv_works(api_env):
    from sqlalchemy import select

    from src.modules.user.model import User

    async with api_env.session_factory() as db:
        user = await db.scalar(select(User).where(User.username == "operator"))
        old_token = make_token(
            user.id, username=user.username, email=user.email, tv=user.token_version
        )
        user.token_version = (user.token_version or 0) + 1
        new_token = make_token(
            user.id,
            username=user.username,
            email=user.email,
            tv=user.token_version,
        )
        await db.commit()

    resp_old = await api_env.client.get(
        "/api/v1/users/me", headers={"Authorization": f"Bearer {old_token}"}
    )
    await _assert_unauthorized(resp_old)
    resp_new = await api_env.client.get(
        "/api/v1/users/me", headers={"Authorization": f"Bearer {new_token}"}
    )
    assert_api_success(resp_new)
