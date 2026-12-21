"""RBAC V2 用户管理接口测试（/api/v1/users/*）。"""

from __future__ import annotations

import pytest
from sqlalchemy import func, select

from src.modules.role.model import Role, user_roles
from src.modules.user.model import User
from src.utils.password_utils import verify_password
from test.rbac_test_utils import (
    assert_api_success,
    assert_biz_error,
    create_role_in_db,
    create_user_in_db,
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
    is_active: bool = True,
):
    async with env.session_factory() as db:
        return await create_user_in_db(
            db,
            username,
            password_hash=password_hash,
            roles=roles,
            is_superuser=is_superuser,
            is_active=is_active,
        )


def _role_codes(data_or_roles) -> list[str]:
    return sorted(r["code"] for r in data_or_roles)


# ===========================================================================
# 访问控制矩阵（每个 API 都有用例）
# ===========================================================================

@pytest.mark.parametrize(
    "method,path,payload",
    [
        ("GET", "/api/v1/users/search", None),
        ("GET", "/api/v1/users", None),
        ("GET", "/api/v1/users/1", None),
        ("GET", "/api/v1/users/1/roles", None),
        ("POST", "/api/v1/users", None),
        ("PUT", "/api/v1/users/1/roles", {"role_ids": []}),
        ("DELETE", "/api/v1/users/1", None),
    ],
)
async def test_user_apis_anonymous_returns_401(api_env, method, path, payload):
    kwargs = {"headers": {}}
    if payload is not None:
        kwargs["json"] = payload
    resp = await api_env.client.request(method, path, **kwargs)
    assert_biz_error(resp, 401)


@pytest.mark.parametrize(
    "method,path,payload",
    [
        ("POST", "/api/v1/users", {"username": "x", "email": "x@example.com", "password": "123456"}),
        ("PUT", "/api/v1/users/1/roles", {"role_ids": []}),
        ("DELETE", "/api/v1/users/1", None),
    ],
)
async def test_user_write_apis_operator_forbidden(api_env, method, path, payload):
    kwargs = {"headers": api_env.operator_headers}
    if payload is not None:
        kwargs["json"] = payload
    resp = await api_env.client.request(method, path, **kwargs)
    assert_biz_error(resp, 403, message_contains="无操作权限")


# ===========================================================================
# 查询接口
# ===========================================================================

async def test_search_users_with_keyword(api_env):
    resp = await api_env.client.get(
        "/api/v1/users/search",
        params={"keyword": "oper"},
        headers=api_env.operator_headers,
    )
    data = assert_api_success(resp)["data"]
    assert data["total"] == 1
    assert [item["username"] for item in data["items"]] == ["operator"]
    assert data["page"] == 1 and data["page_size"] == 10

    resp_all = await api_env.client.get(
        "/api/v1/users/search", headers=api_env.admin_headers
    )
    data_all = assert_api_success(resp_all)["data"]
    assert data_all["total"] == 2
    assert {u["username"] for u in data_all["items"]} == {"admin", "operator"}


async def test_list_users(api_env):
    resp = await api_env.client.get("/api/v1/users", headers=api_env.operator_headers)
    data = assert_api_success(resp)["data"]
    assert isinstance(data, list)
    assert {u["username"] for u in data} >= {"admin", "operator"}


async def test_get_user_detail(api_env):
    resp = await api_env.client.get(
        f"/api/v1/users/{api_env.admin_id}", headers=api_env.operator_headers
    )
    data = assert_api_success(resp)["data"]
    assert data["id"] == api_env.admin_id
    assert data["username"] == "admin"
    assert data["email"] == "admin@example.com"
    assert data["is_active"] is True
    assert "roles" in data
    assert any(r["code"] == "admin" for r in data["roles"])


async def test_get_user_detail_not_found(api_env):
    resp = await api_env.client.get(
        "/api/v1/users/999999", headers=api_env.operator_headers
    )
    assert_biz_error(resp, 404, message_contains="用户不存在")


async def test_get_user_roles(api_env, default_password_hash):
    resp = await api_env.client.get(
        f"/api/v1/users/{api_env.operator_id}/roles",
        headers=api_env.operator_headers,
    )
    data = assert_api_success(resp)["data"]
    assert [r["code"] for r in data] == ["operator"]

    async with api_env.session_factory() as db:
        user = await create_user_in_db(
            db, "no_role_user", password_hash=default_password_hash
        )
        uid = user.id
    resp_empty = await api_env.client.get(
        f"/api/v1/users/{uid}/roles", headers=api_env.admin_headers
    )
    assert assert_api_success(resp_empty)["data"] == []

    resp_missing = await api_env.client.get(
        "/api/v1/users/999999/roles", headers=api_env.admin_headers
    )
    assert_biz_error(resp_missing, 404, message_contains="用户不存在")


# ===========================================================================
# 创建用户
# ===========================================================================

async def test_create_user_success_and_password_hashed(api_env):
    payload = {
        "username": "newuser",
        "email": "newuser@example.com",
        "password": "secret123",
    }
    resp = await api_env.client.post(
        "/api/v1/users", json=payload, headers=api_env.admin_headers
    )
    data = assert_api_success(resp)["data"]
    assert data["username"] == "newuser"
    assert data["email"] == "newuser@example.com"
    assert data["is_active"] is True

    async with api_env.session_factory() as db:
        user = await db.scalar(select(User).where(User.username == "newuser"))
        assert user is not None
        assert user.hashed_password != "secret123"
        assert verify_password("secret123", user.hashed_password)
        assert user.is_superuser is False
        assert user.token_version == 0

    detail = await api_env.client.get(
        f"/api/v1/users/{data['id']}", headers=api_env.operator_headers
    )
    assert assert_api_success(detail)["data"]["username"] == "newuser"


async def test_create_user_duplicate_username_and_email(api_env):
    payload = {
        "username": "dupe",
        "email": "dupe@example.com",
        "password": "123456",
    }
    assert_api_success(
        await api_env.client.post(
            "/api/v1/users", json=payload, headers=api_env.admin_headers
        )
    )

    dup_username = await api_env.client.post(
        "/api/v1/users",
        json={
            "username": "dupe",
            "email": "other@example.com",
            "password": "123456",
        },
        headers=api_env.admin_headers,
    )
    assert_biz_error(dup_username, 400, message_contains="用户名已存在")

    dup_email = await api_env.client.post(
        "/api/v1/users",
        json={
            "username": "other",
            "email": "dupe@example.com",
            "password": "123456",
        },
        headers=api_env.admin_headers,
    )
    assert_biz_error(dup_email, 400, message_contains="邮箱已存在")


async def test_create_user_validation_errors_readable(api_env):
    invalid_email = await api_env.client.post(
        "/api/v1/users",
        json={"username": "badmail", "email": "not-an-email", "password": "123456"},
        headers=api_env.admin_headers,
    )
    body = assert_biz_error(invalid_email, 400)
    assert "email" in body["message"].lower() or "邮箱" in body["message"]

    missing = await api_env.client.post(
        "/api/v1/users",
        json={"username": "incomplete"},
        headers=api_env.admin_headers,
    )
    assert_biz_error(missing, 400)


async def test_create_user_rejects_password_over_bcrypt_72_bytes(api_env):
    resp = await api_env.client.post(
        "/api/v1/users",
        json={
            "username": "longpass_user",
            "email": "longpass@example.com",
            "password": "汉" * 25,
        },
        headers=api_env.admin_headers,
    )
    body = assert_biz_error(resp, 400, message_contains="72")
    assert "字节" in body["message"]
    async with api_env.session_factory() as db:
        assert await db.scalar(
            select(User).where(User.username == "longpass_user")
        ) is None


async def test_create_user_rejects_unencodable_surrogate_password(api_env):
    """密码含孤立代理项时应返回可读 400，而不是 UnicodeEncodeError 导致 500。"""
    resp = await api_env.client.post(
        "/api/v1/users",
        content=(
            b'{"username":"surrogate_user","email":"surrogate@example.com",'
            b'"password":"\\ud800abcdef"}'
        ),
        headers={**api_env.admin_headers, "Content-Type": "application/json"},
    )
    assert_biz_error(resp, 400)
    async with api_env.session_factory() as db:
        assert await db.scalar(
            select(User).where(User.username == "surrogate_user")
        ) is None


async def test_user_with_only_create_permission_can_create_but_not_list(
    api_env, default_password_hash
):
    async with api_env.session_factory() as db:
        creator_role = await create_role_in_db(
            db, "creator", "创建者", permission_codes=["user:create"]
        )
        user = await create_user_in_db(
            db,
            "creator_user",
            password_hash=default_password_hash,
            roles=[creator_role],
        )
        token = make_token(user.id, user.username, user.email, user.token_version)

    ok = await api_env.client.post(
        "/api/v1/users",
        json={
            "username": "created_by_creator",
            "email": "created_by_creator@example.com",
            "password": "123456",
        },
        headers=_auth(token),
    )
    assert_api_success(ok)

    forbidden = await api_env.client.get("/api/v1/users", headers=_auth(token))
    assert_biz_error(forbidden, 403, message_contains="无操作权限")


# ===========================================================================
# 分配角色
# ===========================================================================

async def test_assign_roles_success_and_overwrite_semantics(
    api_env, default_password_hash
):
    async with api_env.session_factory() as db:
        custom_role = await create_role_in_db(db, "custom_r", "自定义角色")
        target = await create_user_in_db(
            db, "target_user", password_hash=default_password_hash
        )
        target_id = target.id
        custom_role_id = custom_role.id

    resp = await api_env.client.put(
        f"/api/v1/users/{target_id}/roles",
        json={"role_ids": [api_env.operator_role_id, custom_role_id, custom_role_id]},
        headers=api_env.admin_headers,
    )
    data = assert_api_success(resp)["data"]
    assert _role_codes(data["roles"]) == ["custom_r", "operator"]

    async with api_env.session_factory() as db:
        rows = (
            await db.execute(
                select(user_roles.c.role_id).where(
                    user_roles.c.user_id == target_id
                )
            )
        ).scalars().all()
        assert sorted(rows) == sorted([api_env.operator_role_id, custom_role_id])

    # 覆盖式更新：仅保留 custom_r
    resp2 = await api_env.client.put(
        f"/api/v1/users/{target_id}/roles",
        json={"role_ids": [custom_role_id]},
        headers=api_env.admin_headers,
    )
    data2 = assert_api_success(resp2)["data"]
    assert _role_codes(data2["roles"]) == ["custom_r"]

    # 空列表清空角色
    resp3 = await api_env.client.put(
        f"/api/v1/users/{target_id}/roles",
        json={"role_ids": []},
        headers=api_env.admin_headers,
    )
    assert assert_api_success(resp3)["data"]["roles"] == []


async def test_assign_roles_nonexistent_user_or_role(api_env, default_password_hash):
    async with api_env.session_factory() as db:
        target = await create_user_in_db(
            db, "assign_target", password_hash=default_password_hash
        )
        target_id = target.id

    bad_user = await api_env.client.put(
        "/api/v1/users/999999/roles",
        json={"role_ids": [api_env.operator_role_id]},
        headers=api_env.admin_headers,
    )
    assert_biz_error(bad_user, 30001, message_contains="用户不存在")

    bad_role = await api_env.client.put(
        f"/api/v1/users/{target_id}/roles",
        json={"role_ids": [api_env.operator_role_id, 999999]},
        headers=api_env.admin_headers,
    )
    assert_biz_error(bad_role, 30002, message_contains="角色不存在")

    async with api_env.session_factory() as db:
        count = await db.scalar(
            select(func.count())
            .select_from(user_roles)
            .where(user_roles.c.user_id == target_id)
        )
        assert count == 0


async def test_role_assignment_takes_effect_immediately_without_relogin(
    api_env, default_password_hash
):
    async with api_env.session_factory() as db:
        bob = await create_user_in_db(
            db, "bob", password_hash=default_password_hash
        )
        bob_token = make_token(bob.id, bob.username, bob.email, bob.token_version)
        bob_id = bob.id

    # 初始无角色 -> 403，/me permissions 为空
    assert_biz_error(
        await api_env.client.get("/api/v1/users", headers=_auth(bob_token)), 403
    )
    me0 = assert_api_success(
        await api_env.client.get("/api/v1/users/me", headers=_auth(bob_token))
    )["data"]
    assert me0["permissions"] == []

    # 管理员分配 operator 角色
    assert_api_success(
        await api_env.client.put(
            f"/api/v1/users/{bob_id}/roles",
            json={"role_ids": [api_env.operator_role_id]},
            headers=api_env.admin_headers,
        )
    )
    # 无需重新登录，同一 token 下一步立即放行
    assert_api_success(
        await api_env.client.get("/api/v1/users", headers=_auth(bob_token))
    )
    me1 = assert_api_success(
        await api_env.client.get("/api/v1/users/me", headers=_auth(bob_token))
    )["data"]
    assert len(me1["permissions"]) == 9

    # 收回角色后立即 403
    assert_api_success(
        await api_env.client.put(
            f"/api/v1/users/{bob_id}/roles",
            json={"role_ids": []},
            headers=api_env.admin_headers,
        )
    )
    assert_biz_error(
        await api_env.client.get("/api/v1/users", headers=_auth(bob_token)),
        403,
        message_contains="无操作权限",
    )


# ===========================================================================
# 删除用户与保护规则
# ===========================================================================

async def test_delete_user_cannot_delete_self(api_env):
    resp = await api_env.client.delete(
        f"/api/v1/users/{api_env.admin_id}", headers=api_env.admin_headers
    )
    assert_biz_error(resp, 400, message_contains=["不能删除", "当前登录用户"])

    async with api_env.session_factory() as db:
        assert await db.get(User, api_env.admin_id) is not None


async def test_delete_user_cannot_delete_last_active_superuser(
    api_env, default_password_hash
):
    async with api_env.session_factory() as db:
        manager_role = await create_role_in_db(
            db, "user_manager", "用户管理员", permission_codes=["user:delete"]
        )
        deleter = await create_user_in_db(
            db,
            "deleter",
            password_hash=default_password_hash,
            roles=[manager_role],
        )
        deleter_token = make_token(
            deleter.id, deleter.username, deleter.email, deleter.token_version
        )
        deleter_id = deleter.id

    # 当前仅 admin 一个启用中的超管，不能删除
    resp = await api_env.client.delete(
        f"/api/v1/users/{api_env.admin_id}", headers=_auth(deleter_token)
    )
    assert_biz_error(resp, 400, message_contains=["最后一个", "超级管理员"])

    async with api_env.session_factory() as db:
        assert await db.get(User, api_env.admin_id) is not None
        assert await db.get(User, deleter_id) is not None

    # 删除自己同样受自身保护
    resp_self = await api_env.client.delete(
        f"/api/v1/users/{deleter_id}", headers=_auth(deleter_token)
    )
    assert_biz_error(resp_self, 400, message_contains="不能删除当前登录用户")


async def test_delete_superuser_allowed_when_another_active_superuser_exists(
    api_env, default_password_hash
):
    async with api_env.session_factory() as db:
        manager_role = await create_role_in_db(
            db, "user_manager2", "用户管理员", permission_codes=["user:delete"]
        )
        deleter = await create_user_in_db(
            db,
            "deleter2",
            password_hash=default_password_hash,
            roles=[manager_role],
        )
        deleter_token = make_token(
            deleter.id, deleter.username, deleter.email, deleter.token_version
        )
        admin2 = await create_user_in_db(
            db,
            "admin2",
            password_hash=default_password_hash,
            is_superuser=True,
            roles=[await db.scalar(select(Role).where(Role.code == "admin"))],
        )
        admin2_id = admin2.id
        admin2_token = make_token(
            admin2.id, admin2.username, admin2.email, admin2.token_version
        )

    assert_api_success(
        await api_env.client.get("/api/v1/users/me", headers=_auth(admin2_token))
    )
    resp = await api_env.client.delete(
        f"/api/v1/users/{admin2_id}", headers=_auth(deleter_token)
    )
    assert_api_success(resp)

    async with api_env.session_factory() as db:
        assert await db.get(User, admin2_id) is None
        rows = (
            await db.execute(
                select(user_roles.c.role_id).where(user_roles.c.user_id == admin2_id)
            )
        ).all()
        assert rows == []

    # 被删除用户的 token 立即失效；原 admin 仍存在
    assert_biz_error(
        await api_env.client.get("/api/v1/users/me", headers=_auth(admin2_token)), 401
    )
    async with api_env.session_factory() as db:
        assert await db.get(User, api_env.admin_id) is not None


async def test_delete_non_superuser_cascades_user_roles(
    api_env, default_password_hash
):
    async with api_env.session_factory() as db:
        custom_role = await create_role_in_db(db, "temp_role", "临时角色")
        target = await create_user_in_db(
            db,
            "to_delete",
            password_hash=default_password_hash,
            roles=[custom_role],
        )
        target_id = target.id
        target_token = make_token(
            target.id, target.username, target.email, target.token_version
        )

    async with api_env.session_factory() as db:
        count_before = await db.scalar(
            select(func.count())
            .select_from(user_roles)
            .where(user_roles.c.user_id == target_id)
        )
        assert count_before == 1

    resp = await api_env.client.delete(
        f"/api/v1/users/{target_id}", headers=api_env.admin_headers
    )
    assert_api_success(resp)

    async with api_env.session_factory() as db:
        assert await db.get(User, target_id) is None
        count_after = await db.scalar(
            select(func.count())
            .select_from(user_roles)
            .where(user_roles.c.user_id == target_id)
        )
        assert count_after == 0
        # 角色与角色权限不受影响
        role = await db.scalar(select(Role).where(Role.code == "temp_role"))
        assert role is not None

    assert_biz_error(
        await api_env.client.get("/api/v1/users/me", headers=_auth(target_token)), 401
    )


async def test_delete_inactive_superuser_allowed(api_env, default_password_hash):
    async with api_env.session_factory() as db:
        inactive_super = await create_user_in_db(
            db,
            "inactive_super",
            password_hash=default_password_hash,
            is_superuser=True,
            is_active=False,
        )
        uid = inactive_super.id
    resp = await api_env.client.delete(
        f"/api/v1/users/{uid}", headers=api_env.admin_headers
    )
    assert_api_success(resp)


async def test_delete_nonexistent_user_returns_readable_error(api_env):
    resp = await api_env.client.delete(
        "/api/v1/users/999999", headers=api_env.admin_headers
    )
    assert_biz_error(resp, 404, message_contains="用户不存在")
