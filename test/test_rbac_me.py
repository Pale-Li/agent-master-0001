"""RBAC V2 当前用户接口测试：GET /users/me 与 PUT /users/me/password。"""

from __future__ import annotations

from types import SimpleNamespace

import pytest
from sqlalchemy import select

from src.modules.user.model import User
from src.utils.password_utils import verify_password
from test.rbac_constants import EXPECTED_PERMISSION_CODES, OPERATOR_PERMISSION_CODES
from test.rbac_test_utils import (
    assert_api_success,
    assert_biz_error,
    create_role_in_db,
    create_user_in_db,
    do_login,
    get_role_by_code,
    login_token,
    make_token,
)


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def _make_user(
    env,
    username: str,
    password_hash: str,
    *,
    roles=None,
    is_superuser: bool = False,
) -> SimpleNamespace:
    async with env.session_factory() as db:
        user = await create_user_in_db(
            db,
            username,
            password_hash=password_hash,
            roles=roles,
            is_superuser=is_superuser,
        )
        return SimpleNamespace(
            id=user.id,
            username=user.username,
            email=user.email,
            token_version=user.token_version,
        )


# ===========================================================================
# GET /users/me
# ===========================================================================

async def test_me_admin_returns_all_44_permissions_and_superuser(api_env):
    resp = await api_env.client.get(
        "/api/v1/users/me", headers=api_env.admin_headers
    )
    body = assert_api_success(resp)
    data = body["data"]
    assert data["id"] == api_env.admin_id
    assert data["username"] == "admin"
    assert data["email"] == "admin@example.com"
    assert data["is_active"] is True
    assert data["is_superuser"] is True
    assert data["roles"] == [
        {"id": api_env.admin_role_id, "code": "admin", "name": "管理员"}
    ]
    assert len(data["permissions"]) == 44
    assert len(set(data["permissions"])) == 44, "permissions 不应有重复"
    assert set(data["permissions"]) == set(EXPECTED_PERMISSION_CODES)


async def test_me_operator_returns_9_readonly_permissions(api_env):
    resp = await api_env.client.get(
        "/api/v1/users/me", headers=api_env.operator_headers
    )
    data = assert_api_success(resp)["data"]
    assert data["id"] == api_env.operator_id
    assert data["username"] == "operator"
    assert data["email"] == "operator@example.com"
    assert data["is_active"] is True
    assert data["is_superuser"] is False
    assert data["roles"] == [
        {"id": api_env.operator_role_id, "code": "operator", "name": "运营人员"}
    ]
    assert len(data["permissions"]) == 9
    assert len(set(data["permissions"])) == 9
    assert set(data["permissions"]) == set(OPERATOR_PERMISSION_CODES)


async def test_me_role_summary_does_not_expose_permission_details(api_env):
    data = assert_api_success(
        await api_env.client.get("/api/v1/users/me", headers=api_env.admin_headers)
    )["data"]
    for role in data["roles"]:
        assert set(role.keys()) == {"id", "code", "name"}


async def test_me_compatible_fields_present(api_env):
    data = assert_api_success(
        await api_env.client.get("/api/v1/users/me", headers=api_env.admin_headers)
    )["data"]
    for field in (
        "id",
        "username",
        "email",
        "is_active",
        "is_superuser",
        "roles",
        "permissions",
    ):
        assert field in data


async def test_me_user_without_roles_has_empty_permissions_and_is_accessible(
    api_env, default_password_hash
):
    user = await _make_user(api_env, "noroles", default_password_hash)
    token = make_token(user.id, user.username, user.email, user.token_version)

    resp = await api_env.client.get("/api/v1/users/me", headers=_auth(token))
    data = assert_api_success(resp)["data"]
    assert data["is_superuser"] is False
    assert data["roles"] == []
    assert data["permissions"] == []

    # 登录即可访问 /users/me，但无权访问 user:list 接口
    forbidden = await api_env.client.get("/api/v1/users", headers=_auth(token))
    assert_biz_error(forbidden, 403, message_contains="无操作权限")


async def test_me_permissions_are_union_deduplicated_across_roles(
    api_env, default_password_hash
):
    async with api_env.session_factory() as db:
        operator_role = await get_role_by_code(db, "operator")
        overlap_role = await create_role_in_db(
            db,
            "overlap",
            "重叠权限角色",
            permission_codes=["user:list", "user:create"],
        )
        user = await create_user_in_db(
            db,
            "multi_role",
            password_hash=default_password_hash,
            roles=[operator_role, overlap_role],
        )
        user_id = user.id
        username, email, tv = user.username, user.email, user.token_version

    token = make_token(user_id, username, email, tv)
    data = assert_api_success(
        await api_env.client.get("/api/v1/users/me", headers=_auth(token))
    )["data"]
    assert len(data["permissions"]) == len(set(data["permissions"]))
    assert set(data["permissions"]) == set(OPERATOR_PERMISSION_CODES) | {"user:create"}
    assert len(data["permissions"]) == 10
    assert {r["code"] for r in data["roles"]} == {"operator", "overlap"}


async def test_me_role_with_no_permissions_returns_empty(api_env, default_password_hash):
    async with api_env.session_factory() as db:
        empty_role = await create_role_in_db(db, "empty_role", "空权限角色")
        user = await create_user_in_db(
            db,
            "empty_perm_user",
            password_hash=default_password_hash,
            roles=[empty_role],
        )
        token = make_token(user.id, user.username, user.email, user.token_version)

    data = assert_api_success(
        await api_env.client.get("/api/v1/users/me", headers=_auth(token))
    )["data"]
    assert data["permissions"] == []
    assert [r["code"] for r in data["roles"]] == ["empty_role"]


async def test_me_realtime_reflects_permission_changes_without_relogin(api_env):
    data = assert_api_success(
        await api_env.client.get("/api/v1/users/me", headers=api_env.operator_headers)
    )["data"]
    assert "agent:list" in data["permissions"]

    # 管理员移除 operator 角色的 agent:list 权限
    async with api_env.session_factory() as db:
        from src.modules.permission.model import Permission

        role = await get_role_by_code(db, "operator")
        agent_list = await db.scalar(
            select(Permission).where(Permission.code == "agent:list")
        )
        role.permissions = [p for p in role.permissions if p.id != agent_list.id]
        await db.commit()

    resp = await api_env.client.get("/api/v1/agents", headers=api_env.operator_headers)
    assert_biz_error(resp, 403, message_contains="无操作权限")

    data2 = assert_api_success(
        await api_env.client.get("/api/v1/users/me", headers=api_env.operator_headers)
    )["data"]
    assert "agent:list" not in data2["permissions"]
    assert len(data2["permissions"]) == 8


# ===========================================================================
# PUT /users/me/password
# ===========================================================================

async def test_change_password_requires_login(api_env):
    resp = await api_env.client.put(
        "/api/v1/users/me/password",
        json={"old_password": "123456", "new_password": "newpass123"},
    )
    assert_biz_error(resp, 401)


async def test_change_password_success_updates_hash_and_token_version(
    api_env, default_password_hash
):
    user = await _make_user(api_env, "alice", default_password_hash)
    old_token = make_token(user.id, user.username, user.email, user.token_version)
    resp = await api_env.client.put(
        "/api/v1/users/me/password",
        headers=_auth(old_token),
        json={"old_password": "123456", "new_password": "newpass123"},
    )
    body = assert_api_success(resp)
    assert body["data"] is True
    assert "成功" in body["message"]

    async with api_env.session_factory() as db:
        db_user = await db.get(User, user.id)
        assert db_user.token_version == 1
        assert verify_password("newpass123", db_user.hashed_password)
        assert not verify_password("123456", db_user.hashed_password)

    # 旧 token 立即失效
    resp_old = await api_env.client.get(
        "/api/v1/users/me", headers=_auth(old_token)
    )
    assert_biz_error(resp_old, 401)

    # 旧密码登录失败 10003
    resp_old_login = await do_login(
        api_env.client, api_env.redis, "alice", "123456"
    )
    assert_biz_error(resp_old_login, 10003, message_contains="密码错误")

    # 新密码登录成功且新 token 可访问
    resp_new_login = await do_login(
        api_env.client, api_env.redis, "alice", "newpass123"
    )
    new_token = assert_api_success(resp_new_login)["data"]["access_token"]
    me = await api_env.client.get("/api/v1/users/me", headers=_auth(new_token))
    me_data = assert_api_success(me)["data"]
    assert me_data["username"] == "alice"


async def test_change_password_login_only_user_without_permissions(
    api_env, default_password_hash
):
    user = await _make_user(api_env, "noperms", default_password_hash)
    token = make_token(user.id, user.username, user.email, user.token_version)
    resp = await api_env.client.put(
        "/api/v1/users/me/password",
        headers=_auth(token),
        json={"old_password": "123456", "new_password": "newpass1"},
    )
    assert_api_success(resp)


async def test_change_password_wrong_old_password_returns_10003(api_env, default_password_hash):
    user = await _make_user(api_env, "bob", default_password_hash)
    token = make_token(user.id, user.username, user.email, user.token_version)
    resp = await api_env.client.put(
        "/api/v1/users/me/password",
        headers=_auth(token),
        json={"old_password": "wrong-old", "new_password": "newpass1"},
    )
    assert_biz_error(resp, 10003, message_contains="原密码错误")

    async with api_env.session_factory() as db:
        db_user = await db.get(User, user.id)
        assert db_user.token_version == 0
        assert verify_password("123456", db_user.hashed_password)


@pytest.mark.parametrize(
    "old_password,new_password",
    [
        ("wrong-old", "123"),
        ("wrong-old", "wrong-old"),
        ("wrong-old", "a" * 33),
        ("wrong-old", "      "),
    ],
)
async def test_change_password_old_password_check_has_priority(
    api_env, default_password_hash, old_password, new_password
):
    user = await _make_user(api_env, "priority_user", default_password_hash)
    token = make_token(user.id, user.username, user.email, user.token_version)
    resp = await api_env.client.put(
        "/api/v1/users/me/password",
        headers=_auth(token),
        json={"old_password": old_password, "new_password": new_password},
    )
    assert_biz_error(resp, 10003, message_contains="原密码错误")


@pytest.mark.parametrize(
    "new_password,should_succeed",
    [
        ("a" * 5, False),
        ("a" * 6, True),
        ("a" * 32, True),
        ("a" * 33, False),
    ],
)
async def test_change_password_length_boundaries(
    api_env, default_password_hash, new_password, should_succeed
):
    user = await _make_user(api_env, "len_user", default_password_hash)
    token = make_token(user.id, user.username, user.email, user.token_version)
    resp = await api_env.client.put(
        "/api/v1/users/me/password",
        headers=_auth(token),
        json={"old_password": "123456", "new_password": new_password},
    )
    if should_succeed:
        assert_api_success(resp)
        async with api_env.session_factory() as db:
            db_user = await db.get(User, user.id)
            assert db_user.token_version == 1
            assert verify_password(new_password, db_user.hashed_password)
    else:
        body = assert_biz_error(resp, 400)
        assert "6" in body["message"] or "长度" in body["message"]
        async with api_env.session_factory() as db:
            db_user = await db.get(User, user.id)
            assert db_user.token_version == 0
            assert verify_password("123456", db_user.hashed_password)


async def test_change_password_rejects_whitespace_only(api_env, default_password_hash):
    user = await _make_user(api_env, "blank_user", default_password_hash)
    token = make_token(user.id, user.username, user.email, user.token_version)
    resp = await api_env.client.put(
        "/api/v1/users/me/password",
        headers=_auth(token),
        json={"old_password": "123456", "new_password": "      "},
    )
    assert_biz_error(resp, 400, message_contains="空白")


async def test_change_password_rejects_same_as_old(api_env, default_password_hash):
    user = await _make_user(api_env, "same_user", default_password_hash)
    token = make_token(user.id, user.username, user.email, user.token_version)
    resp = await api_env.client.put(
        "/api/v1/users/me/password",
        headers=_auth(token),
        json={"old_password": "123456", "new_password": "123456"},
    )
    assert_biz_error(resp, 400, message_contains="相同")


async def test_change_password_rejects_new_password_over_bcrypt_72_bytes(
    api_env, default_password_hash
):
    """25 个汉字为 75 字节（字符数在 6–32 内但超过 bcrypt 72 字节上限）。"""
    user = await _make_user(api_env, "long_byte_user", default_password_hash)
    token = make_token(user.id, user.username, user.email, user.token_version)
    resp = await api_env.client.put(
        "/api/v1/users/me/password",
        headers=_auth(token),
        json={"old_password": "123456", "new_password": "汉" * 25},
    )
    body = assert_biz_error(resp, 400, message_contains="72")
    assert "字节" in body["message"]
    async with api_env.session_factory() as db:
        db_user = await db.get(User, user.id)
        assert db_user.token_version == 0
        assert verify_password("123456", db_user.hashed_password)


async def test_change_password_overlong_old_password_returns_10003(
    api_env, default_password_hash
):
    """原密码超过 bcrypt 72 字节时应返回 10003，而不是未处理 500。"""
    user = await _make_user(api_env, "long_old_user", default_password_hash)
    token = make_token(user.id, user.username, user.email, user.token_version)
    resp = await api_env.client.put(
        "/api/v1/users/me/password",
        headers=_auth(token),
        json={"old_password": "汉" * 25, "new_password": "newpass1"},
    )
    assert_biz_error(resp, 10003, message_contains="原密码错误")


async def test_change_password_invalidates_all_old_tokens_including_same_second(
    api_env, default_password_hash
):
    user = await _make_user(api_env, "same_sec_user", default_password_hash)
    # 使用真实登录接口签发 token（与改密可能发生在同一秒内）
    token_from_login = await login_token(
        api_env.client, api_env.redis, "same_sec_user", "123456"
    )
    token_from_same_tv = make_token(
        user.id, user.username, user.email, user.token_version
    )

    resp = await api_env.client.put(
        "/api/v1/users/me/password",
        headers=_auth(token_from_login),
        json={"old_password": "123456", "new_password": "newpass456"},
    )
    assert_api_success(resp)

    # 同秒签发的旧 token 与同 tv 的旧 token 均立即失效
    for stale in (token_from_login, token_from_same_tv):
        stale_resp = await api_env.client.get(
            "/api/v1/users/me", headers=_auth(stale)
        )
        assert_biz_error(stale_resp, 401)


async def test_change_password_twice_increments_version_and_invalidates_previous_token(
    api_env, default_password_hash
):
    user = await _make_user(api_env, "twice_user", default_password_hash)
    token0 = await login_token(
        api_env.client, api_env.redis, "twice_user", "123456"
    )
    r1 = await api_env.client.put(
        "/api/v1/users/me/password",
        headers=_auth(token0),
        json={"old_password": "123456", "new_password": "newpass1"},
    )
    assert_api_success(r1)
    token1 = await login_token(
        api_env.client, api_env.redis, "twice_user", "newpass1"
    )
    r2 = await api_env.client.put(
        "/api/v1/users/me/password",
        headers=_auth(token1),
        json={"old_password": "newpass1", "new_password": "newpass2"},
    )
    assert_api_success(r2)
    assert_biz_error(
        await api_env.client.get("/api/v1/users/me", headers=_auth(token1)), 401
    )
    async with api_env.session_factory() as db:
        db_user = await db.get(User, user.id)
        assert db_user.token_version == 2
        assert verify_password("newpass2", db_user.hashed_password)


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"old_password": "123456"},
        {"new_password": "newpass1"},
        {"old_password": 123, "new_password": "newpass1"},
        {"old_password": None, "new_password": "newpass1"},
        {"old_password": "123456", "new_password": 123},
        {"old_password": ["123456"], "new_password": "newpass1"},
    ],
)
async def test_change_password_validation_errors_are_readable(
    api_env, default_password_hash, payload
):
    user = await _make_user(api_env, "invalid_pwd_user", default_password_hash)
    token = make_token(user.id, user.username, user.email, user.token_version)
    resp = await api_env.client.put(
        "/api/v1/users/me/password",
        headers=_auth(token),
        json=payload,
    )
    body = assert_biz_error(resp, 400)
    assert "123456" not in body["message"]
    assert "newpass1" not in body["message"]