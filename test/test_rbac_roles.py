"""RBAC V2 角色管理接口测试（/api/v1/roles/*）。"""

from __future__ import annotations

import pytest
from sqlalchemy import func, select

from src.modules.permission.model import Permission
from src.modules.role.model import Role, role_permissions, user_roles
from test.rbac_constants import EXPECTED_PERMISSION_CODES, OPERATOR_PERMISSION_CODES
from test.rbac_test_utils import (
    assert_api_success,
    assert_biz_error,
    create_role_in_db,
    create_user_in_db,
    get_permission_by_code,
    get_role_by_code,
    make_token,
)


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def _perm_ids(env, codes: list[str]) -> list[int]:
    async with env.session_factory() as db:
        result = await db.scalars(select(Permission).where(Permission.code.in_(codes)))
        perms = {p.code: p.id for p in result.all()}
        assert set(perms) == set(codes)
        return [perms[c] for c in codes]


# ===========================================================================
# 访问控制矩阵（每个 API 都有用例）
# ===========================================================================

@pytest.mark.parametrize(
    "method,path,payload",
    [
        ("GET", "/api/v1/roles/search", None),
        ("GET", "/api/v1/roles/", None),
        ("GET", "/api/v1/roles/1", None),
        ("POST", "/api/v1/roles", {"code": "x", "name": "X"}),
        ("PUT", "/api/v1/roles/1", {"name": "X"}),
        ("DELETE", "/api/v1/roles/1", None),
        ("PUT", "/api/v1/roles/1/permissions", {"permission_ids": []}),
    ],
)
async def test_role_apis_anonymous_returns_401(api_env, method, path, payload):
    kwargs = {"headers": {}}
    if payload is not None:
        kwargs["json"] = payload
    resp = await api_env.client.request(method, path, **kwargs)
    assert_biz_error(resp, 401)


@pytest.mark.parametrize(
    "method,path,payload",
    [
        ("POST", "/api/v1/roles", {"code": "x", "name": "X"}),
        ("PUT", "/api/v1/roles/1", {"name": "X"}),
        ("DELETE", "/api/v1/roles/1", None),
        ("PUT", "/api/v1/roles/1/permissions", {"permission_ids": []}),
    ],
)
async def test_role_write_apis_operator_forbidden(api_env, method, path, payload):
    kwargs = {"headers": api_env.operator_headers}
    if payload is not None:
        kwargs["json"] = payload
    resp = await api_env.client.request(method, path, **kwargs)
    assert_biz_error(resp, 403, message_contains="无操作权限")


async def test_role_read_apis_operator_allowed(api_env):
    search = await api_env.client.get(
        "/api/v1/roles/search", headers=api_env.operator_headers
    )
    assert assert_api_success(search)["data"]["total"] >= 2

    listing = await api_env.client.get(
        "/api/v1/roles/", headers=api_env.operator_headers
    )
    codes = {r["code"] for r in assert_api_success(listing)["data"]}
    assert {"admin", "operator"} <= codes

    detail = await api_env.client.get(
        f"/api/v1/roles/{api_env.admin_role_id}",
        headers=api_env.operator_headers,
    )
    data = assert_api_success(detail)["data"]
    assert data["code"] == "admin"
    assert len(data["permissions"]) == 44
    assert {p["code"] for p in data["permissions"]} == set(EXPECTED_PERMISSION_CODES)


async def test_role_search_keyword_and_admin_allowed(api_env):
    resp = await api_env.client.get(
        "/api/v1/roles/search",
        params={"keyword": "oper"},
        headers=api_env.admin_headers,
    )
    data = assert_api_success(resp)["data"]
    assert data["total"] == 1
    assert data["items"][0]["code"] == "operator"


async def test_get_role_detail_operator_permissions(api_env):
    resp = await api_env.client.get(
        f"/api/v1/roles/{api_env.operator_role_id}",
        headers=api_env.operator_headers,
    )
    data = assert_api_success(resp)["data"]
    assert data["code"] == "operator"
    assert data["name"] == "运营人员"
    assert {p["code"] for p in data["permissions"]} == set(OPERATOR_PERMISSION_CODES)


async def test_get_nonexistent_role_returns_readable_404(api_env):
    resp = await api_env.client.get(
        "/api/v1/roles/999999", headers=api_env.admin_headers
    )
    assert_biz_error(resp, 404, message_contains=["角色", "不存在"])


# ===========================================================================
# 创建 / 更新 / 删除角色
# ===========================================================================

async def test_create_role_success_and_duplicate_code(api_env):
    resp = await api_env.client.post(
        "/api/v1/roles",
        json={"code": "auditor", "name": "审计员", "description": "查看审计日志"},
        headers=api_env.admin_headers,
    )
    data = assert_api_success(resp)["data"]
    assert data["code"] == "auditor"
    assert data["name"] == "审计员"
    assert data["description"] == "查看审计日志"
    assert data["permissions"] == []

    async with api_env.session_factory() as db:
        role = await get_role_by_code(db, "auditor")
        assert role is not None

    dup = await api_env.client.post(
        "/api/v1/roles",
        json={"code": "auditor", "name": "重复角色"},
        headers=api_env.admin_headers,
    )
    assert_biz_error(dup, 400, message_contains=["角色编码", "已存在"])

    dup_admin = await api_env.client.post(
        "/api/v1/roles",
        json={"code": "admin", "name": "重复管理员"},
        headers=api_env.admin_headers,
    )
    assert_biz_error(dup_admin, 400, message_contains="已存在")


async def test_create_role_validation_errors_readable(api_env):
    resp = await api_env.client.post(
        "/api/v1/roles", json={"code": "missing_name"}, headers=api_env.admin_headers
    )
    assert_biz_error(resp, 400)


async def test_update_role_only_name_and_description(api_env):
    async with api_env.session_factory() as db:
        role = await create_role_in_db(
            db, "hr_viewer", "人事查看", description="初始描述"
        )
        role_id = role.id

    resp = await api_env.client.put(
        f"/api/v1/roles/{role_id}",
        json={"code": "hacked", "name": "新名称"},
        headers=api_env.admin_headers,
    )
    data = assert_api_success(resp)["data"]
    assert data["code"] == "hr_viewer", "角色 code 不可通过更新接口修改"
    assert data["name"] == "新名称"
    assert data["description"] == "初始描述", "未传 description 不应被覆盖"

    resp2 = await api_env.client.put(
        f"/api/v1/roles/{role_id}",
        json={"description": "新描述", "name": None},
        headers=api_env.admin_headers,
    )
    data2 = assert_api_success(resp2)["data"]
    assert data2["name"] == "新名称", "name=None 不应覆盖"
    assert data2["description"] == "新描述"

    resp3 = await api_env.client.put(
        f"/api/v1/roles/{role_id}",
        json={"name": None, "description": None},
        headers=api_env.admin_headers,
    )
    data3 = assert_api_success(resp3)["data"]
    assert data3["name"] == "新名称"
    assert data3["description"] == "新描述"

    async with api_env.session_factory() as db:
        role = await db.get(Role, role_id)
        assert role.code == "hr_viewer"
        assert role.name == "新名称"
        assert role.description == "新描述"


async def test_update_nonexistent_role_returns_readable_404(api_env):
    resp = await api_env.client.put(
        "/api/v1/roles/999999",
        json={"name": "不存在"},
        headers=api_env.admin_headers,
    )
    assert_biz_error(resp, 404, message_contains=["角色", "不存在"])


async def test_delete_admin_role_rejected(api_env):
    resp = await api_env.client.delete(
        f"/api/v1/roles/{api_env.admin_role_id}", headers=api_env.admin_headers
    )
    assert_biz_error(resp, 400, message_contains=["内置", "不可删除"])

    async with api_env.session_factory() as db:
        assert await db.get(Role, api_env.admin_role_id) is not None


async def test_delete_nonexistent_role_returns_readable_404(api_env):
    resp = await api_env.client.delete(
        "/api/v1/roles/999999", headers=api_env.admin_headers
    )
    assert_biz_error(resp, 404, message_contains=["角色", "不存在"])


async def test_delete_custom_role_cascades_user_roles_and_role_permissions(
    api_env, default_password_hash
):
    async with api_env.session_factory() as db:
        temp_role = await create_role_in_db(
            db,
            "temp_delete_role",
            "待删除角色",
            permission_codes=["user:list", "agent:list"],
        )
        role_id = temp_role.id
        user = await create_user_in_db(
            db,
            "role_holder",
            password_hash=default_password_hash,
            roles=[temp_role],
        )
        user_id = user.id
        token = make_token(user.id, user.username, user.email, user.token_version)

    # 用户通过该角色获得权限
    assert_api_success(await api_env.client.get("/api/v1/users", headers=_auth(token)))

    async with api_env.session_factory() as db:
        ur_before = await db.scalar(
            select(func.count())
            .select_from(user_roles)
            .where(user_roles.c.role_id == role_id)
        )
        rp_before = await db.scalar(
            select(func.count())
            .select_from(role_permissions)
            .where(role_permissions.c.role_id == role_id)
        )
        assert ur_before == 1 and rp_before == 2

    resp = await api_env.client.delete(
        f"/api/v1/roles/{role_id}", headers=api_env.admin_headers
    )
    assert_api_success(resp)

    async with api_env.session_factory() as db:
        assert await db.get(Role, role_id) is None
        ur_after = await db.scalar(
            select(func.count())
            .select_from(user_roles)
            .where(user_roles.c.role_id == role_id)
        )
        rp_after = await db.scalar(
            select(func.count())
            .select_from(role_permissions)
            .where(role_permissions.c.role_id == role_id)
        )
        assert ur_after == 0
        assert rp_after == 0

    # 用户立即失权，/users/me 不再包含该角色
    assert_biz_error(
        await api_env.client.get("/api/v1/users", headers=_auth(token)), 403
    )
    me = assert_api_success(
        await api_env.client.get("/api/v1/users/me", headers=_auth(token))
    )["data"]
    assert me["roles"] == []
    assert me["permissions"] == []


# ===========================================================================
# 分配角色权限
# ===========================================================================

async def test_assign_permissions_validation_errors(api_env):
    perm_ids = await _perm_ids(api_env, ["user:list"])

    bad_role = await api_env.client.put(
        "/api/v1/roles/999999/permissions",
        json={"permission_ids": perm_ids},
        headers=api_env.admin_headers,
    )
    assert_biz_error(bad_role, 404, message_contains=["角色", "不存在"])

    async with api_env.session_factory() as db:
        role = await create_role_in_db(db, "assign_test_role", "分配测试")
        role_id = role.id

    bad_perm = await api_env.client.put(
        f"/api/v1/roles/{role_id}/permissions",
        json={"permission_ids": [perm_ids[0], 999999]},
        headers=api_env.admin_headers,
    )
    assert_biz_error(bad_perm, 400, message_contains=["无效", "权限"])

    async with api_env.session_factory() as db:
        count = await db.scalar(
            select(func.count())
            .select_from(role_permissions)
            .where(role_permissions.c.role_id == role_id)
        )
        assert count == 0


async def test_assign_permissions_overwrite_semantics(api_env):
    async with api_env.session_factory() as db:
        role = await create_role_in_db(db, "overwrite_role", "覆盖测试")
        role_id = role.id
    ids = await _perm_ids(api_env, ["user:list", "agent:list", "tool:list"])

    resp = await api_env.client.put(
        f"/api/v1/roles/{role_id}/permissions",
        json={"permission_ids": [ids[0], ids[1], ids[0]]},
        headers=api_env.admin_headers,
    )
    data = assert_api_success(resp)["data"]
    assert {p["code"] for p in data["permissions"]} == {"user:list", "agent:list"}

    # 覆盖式更新：只保留 tool:list
    resp2 = await api_env.client.put(
        f"/api/v1/roles/{role_id}/permissions",
        json={"permission_ids": [ids[2]]},
        headers=api_env.admin_headers,
    )
    data2 = assert_api_success(resp2)["data"]
    assert [p["code"] for p in data2["permissions"]] == ["tool:list"]

    resp3 = await api_env.client.put(
        f"/api/v1/roles/{role_id}/permissions",
        json={"permission_ids": []},
        headers=api_env.admin_headers,
    )
    assert assert_api_success(resp3)["data"]["permissions"] == []

    async with api_env.session_factory() as db:
        count = await db.scalar(
            select(func.count())
            .select_from(role_permissions)
            .where(role_permissions.c.role_id == role_id)
        )
        assert count == 0


async def test_role_permission_changes_take_effect_realtime(
    api_env, default_password_hash
):
    async with api_env.session_factory() as db:
        support_role = await create_role_in_db(
            db,
            "support",
            "支持人员",
            permission_codes=["user:list"],
        )
        support_id = support_role.id
        user = await create_user_in_db(
            db,
            "carol",
            password_hash=default_password_hash,
            roles=[support_role],
        )
        carol_id, carol_name, carol_email, carol_tv = (
            user.id,
            user.username,
            user.email,
            user.token_version,
        )
    token = make_token(carol_id, carol_name, carol_email, carol_tv)
    headers = _auth(token)

    assert_api_success(await api_env.client.get("/api/v1/users", headers=headers))
    assert_biz_error(
        await api_env.client.get("/api/v1/agents", headers=headers), 403
    )

    # 给角色增加 agent:list（无需重新登录）
    ids = await _perm_ids(api_env, ["user:list", "agent:list"])
    assert_api_success(
        await api_env.client.put(
            f"/api/v1/roles/{support_id}/permissions",
            json={"permission_ids": ids},
            headers=api_env.admin_headers,
        )
    )
    assert_api_success(await api_env.client.get("/api/v1/users", headers=headers))
    assert_api_success(await api_env.client.get("/api/v1/agents", headers=headers))

    # 移除 user:list（无需重新登录，下一次请求立即 403）
    agent_only = await _perm_ids(api_env, ["agent:list"])
    assert_api_success(
        await api_env.client.put(
            f"/api/v1/roles/{support_id}/permissions",
            json={"permission_ids": agent_only},
            headers=api_env.admin_headers,
        )
    )
    assert_biz_error(
        await api_env.client.get("/api/v1/users", headers=headers), 403
    )
    assert_api_success(await api_env.client.get("/api/v1/agents", headers=headers))

    me = assert_api_success(await api_env.client.get("/api/v1/users/me", headers=headers))["data"]
    assert me["permissions"] == ["agent:list"]


async def test_multiple_roles_permission_union_exact_match(
    api_env, default_password_hash
):
    async with api_env.session_factory() as db:
        role_users = await create_role_in_db(
            db, "only_user_list", "只看用户", permission_codes=["user:list"]
        )
        role_roles = await create_role_in_db(
            db, "only_role_list", "只看角色", permission_codes=["role:list"]
        )
        user = await create_user_in_db(
            db,
            "union_user",
            password_hash=default_password_hash,
            roles=[role_users, role_roles],
        )
        token = make_token(user.id, user.username, user.email, user.token_version)

    headers = _auth(token)
    assert_api_success(await api_env.client.get("/api/v1/users", headers=headers))
    assert_api_success(await api_env.client.get("/api/v1/roles/", headers=headers))
    # 精确匹配：拥有 user:list 不代表拥有 user:create
    assert_biz_error(
        await api_env.client.post(
            "/api/v1/users",
            json={
                "username": "not_allowed",
                "email": "not_allowed@example.com",
                "password": "123456",
            },
            headers=headers,
        ),
        403,
        message_contains="无操作权限",
    )
    assert_biz_error(await api_env.client.get("/api/v1/agents", headers=headers), 403)
    me = assert_api_success(await api_env.client.get("/api/v1/users/me", headers=headers))["data"]
    assert me["permissions"] == ["role:list", "user:list"]


async def test_superuser_bypasses_permission_codes_even_without_role_permissions(
    api_env, default_password_hash
):
    from src.modules.role.model import user_roles

    async with api_env.session_factory() as db:
        role = await create_role_in_db(db, "no_perm_role", "无权限角色")
        super_user = await create_user_in_db(
            db,
            "super_no_perms",
            password_hash=default_password_hash,
            roles=[role],
            is_superuser=True,
        )
        uid, uname, uemail, utv = (
            super_user.id,
            super_user.username,
            super_user.email,
            super_user.token_version,
        )
    token = make_token(uid, uname, uemail, utv)
    headers = _auth(token)
    me = assert_api_success(await api_env.client.get("/api/v1/users/me", headers=headers))["data"]
    assert me["is_superuser"] is True
    assert len(me["permissions"]) == 44
    # 超管无对应权限编码也可访问所有受保护接口
    assert_api_success(await api_env.client.get("/api/v1/users", headers=headers))
    assert_api_success(
        await api_env.client.post(
            "/api/v1/roles",
            json={"code": "created_by_super", "name": "超管创建"},
            headers=headers,
        )
    )
    assert_api_success(await api_env.client.get("/api/v1/permissions/", headers=headers))
    # 避免未使用告警
    assert user_roles is not None
    async with api_env.session_factory() as db:
        assert await db.scalar(
            select(func.count())
            .select_from(user_roles)
            .where(user_roles.c.role_id == role.id)
        ) == 1
