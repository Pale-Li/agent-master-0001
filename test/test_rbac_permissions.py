"""RBAC V2 权限管理接口测试（/api/v1/permissions/*）。"""

from __future__ import annotations

import pytest
from sqlalchemy import func, select

from src.core.permissions import ALLOWED_PERMISSION_ACTIONS, validate_permission_code
from src.modules.permission.model import Permission
from src.modules.role.model import role_permissions
from test.rbac_constants import (
    DEPRECATED_PERMISSION_CODES,
    EXPECTED_PERMISSION_CODES,
)
from test.rbac_test_utils import (
    assert_api_success,
    assert_biz_error,
    create_permission_in_db,
    create_role_in_db,
    create_user_in_db,
    get_permission_by_code,
    make_token,
)


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def _permission_count(env) -> int:
    async with env.session_factory() as db:
        return int(
            await db.scalar(select(func.count()).select_from(Permission)) or 0
        )


# ===========================================================================
# 访问控制矩阵（每个 API 都有用例）
# ===========================================================================

@pytest.mark.parametrize(
    "method,path,payload",
    [
        ("GET", "/api/v1/permissions/", None),
        ("GET", "/api/v1/permissions/search", None),
        ("GET", "/api/v1/permissions/1", None),
        ("POST", "/api/v1/permissions", {"code": "report:list", "name": "报表"}),
        ("PUT", "/api/v1/permissions/1", {"name": "改名"}),
        ("DELETE", "/api/v1/permissions/1", None),
    ],
)
async def test_permission_apis_anonymous_returns_401(api_env, method, path, payload):
    kwargs = {"headers": {}}
    if payload is not None:
        kwargs["json"] = payload
    resp = await api_env.client.request(method, path, **kwargs)
    assert_biz_error(resp, 401)


@pytest.mark.parametrize(
    "method,path,payload",
    [
        ("POST", "/api/v1/permissions", {"code": "report:list", "name": "报表"}),
        ("PUT", "/api/v1/permissions/1", {"name": "改名"}),
        ("DELETE", "/api/v1/permissions/1", None),
    ],
)
async def test_permission_write_apis_operator_forbidden(api_env, method, path, payload):
    kwargs = {"headers": api_env.operator_headers}
    if payload is not None:
        kwargs["json"] = payload
    resp = await api_env.client.request(method, path, **kwargs)
    assert_biz_error(resp, 403, message_contains="无操作权限")


async def test_permission_read_apis_operator_allowed(api_env):
    listing = await api_env.client.get(
        "/api/v1/permissions/", headers=api_env.operator_headers
    )
    items = assert_api_success(listing)["data"]
    assert len(items) == 44
    codes = [p["code"] for p in items]
    assert len(codes) == len(set(codes))
    assert set(codes) == set(EXPECTED_PERMISSION_CODES)
    assert not (set(codes) & set(DEPRECATED_PERMISSION_CODES))
    assert all("*" not in c for c in codes)

    search = await api_env.client.get(
        "/api/v1/permissions/search",
        params={"keyword": "agent"},
        headers=api_env.operator_headers,
    )
    page = assert_api_success(search)["data"]
    assert page["total"] == 6
    assert all(item["code"].startswith("agent:") for item in page["items"])

    detail = await api_env.client.get(
        f"/api/v1/permissions/{items[0]['id']}",
        headers=api_env.operator_headers,
    )
    data = assert_api_success(detail)["data"]
    assert data["code"] == items[0]["code"]


async def test_get_nonexistent_permission_returns_readable_error(api_env):
    resp = await api_env.client.get(
        "/api/v1/permissions/999999", headers=api_env.admin_headers
    )
    assert_biz_error(resp, 40003, message_contains="权限不存在")


# ===========================================================================
# 创建权限与编码校验
# ===========================================================================

@pytest.mark.parametrize(
    "code",
    [
        "report:list",
        "backup_item:create",
        "metric_2:upload",
        "x:test",
        "a0_b:operate",
    ],
)
async def test_create_permission_with_valid_code(api_env, code):
    resp = await api_env.client.post(
        "/api/v1/permissions",
        json={"code": code, "name": "测试权限", "description": "描述"},
        headers=api_env.admin_headers,
    )
    data = assert_api_success(resp)["data"]
    assert data["code"] == code
    assert data["name"] == "测试权限"
    assert data["description"] == "描述"
    assert isinstance(data["id"], int)

    async with api_env.session_factory() as db:
        perm = await get_permission_by_code(db, code)
        assert perm is not None and perm.id == data["id"]


async def test_create_permission_accepts_all_allowed_actions(api_env):
    for action in sorted(ALLOWED_PERMISSION_ACTIONS):
        code = f"custom_resource:{action}"
        resp = await api_env.client.post(
            "/api/v1/permissions",
            json={"code": code, "name": f"动作 {action}"},
            headers=api_env.admin_headers,
        )
        data = assert_api_success(resp)["data"]
        assert data["code"] == code


@pytest.mark.parametrize(
    "bad_code",
    [
        "",
        " ",
        "   ",
        " user:list",
        "user:list ",
        "\tuser:list",
        "user:list\n",
        "userlist",
        "user:list:extra",
        "user::list",
        ":list",
        "user:",
        "User:list",
        "USER:list",
        "1user:list",
        "_user:list",
        "user-1:list",
        "user name:list",
        "user :list",
        "user: list",
        "用户:list",
        "user:read",
        "user:List",
        "user:*",
        "*",
        "user:list*",
        "user:list,agent:list",
        "user:list;",
        "user:list/extra",
    ],
)
async def test_create_permission_rejects_invalid_code_with_readable_chinese(
    api_env, bad_code
):
    before = await _permission_count(api_env)
    resp = await api_env.client.post(
        "/api/v1/permissions",
        json={"code": bad_code, "name": "非法编码"},
        headers=api_env.admin_headers,
    )
    body = assert_biz_error(resp, 400)
    assert body["message"] not in {"", "Invalid", "error"}
    after = await _permission_count(api_env)
    assert after == before, f"非法编码 {bad_code!r} 不应被写入数据库"


def test_validate_permission_code_unit_boundaries():
    for action in ALLOWED_PERMISSION_ACTIONS:
        assert validate_permission_code(f"res_1:{action}") == f"res_1:{action}"
    invalid = ["", " res:list", "Res:list", "res:read", "res:*", "res", "res:x:y"]
    for code in invalid:
        with pytest.raises(ValueError) as exc_info:
            validate_permission_code(code)
        msg = str(exc_info.value)
        assert any("一" <= ch <= "鿿" for ch in msg), msg


async def test_create_permission_duplicate_code_conflict(api_env):
    payload = {"code": "report:list", "name": "报表查看"}
    assert_api_success(
        await api_env.client.post(
            "/api/v1/permissions", json=payload, headers=api_env.admin_headers
        )
    )
    dup = await api_env.client.post(
        "/api/v1/permissions",
        json={"code": "report:list", "name": "重复报表"},
        headers=api_env.admin_headers,
    )
    assert_biz_error(dup, 30001, message_contains=["权限编码", "已存在"])

    dup_builtin = await api_env.client.post(
        "/api/v1/permissions",
        json={"code": "user:list", "name": "重复内置"},
        headers=api_env.admin_headers,
    )
    assert_biz_error(dup_builtin, 30001, message_contains="已存在")


async def test_create_permission_validation_errors_readable(api_env):
    missing = await api_env.client.post(
        "/api/v1/permissions", json={"name": "缺少编码"}, headers=api_env.admin_headers
    )
    assert_biz_error(missing, 400)

    wrong_type = await api_env.client.post(
        "/api/v1/permissions",
        json={"code": 123, "name": "类型错误"},
        headers=api_env.admin_headers,
    )
    body = assert_biz_error(wrong_type, 400)
    assert "code" in body["message"] or "必须" in body["message"]


# ===========================================================================
# 更新 / 删除权限
# ===========================================================================

async def test_update_permission_name_description_only(api_env):
    async with api_env.session_factory() as db:
        perm = await create_permission_in_db(
            db, "report:list", "旧名称", "旧描述"
        )
        perm_id = perm.id

    resp = await api_env.client.put(
        f"/api/v1/permissions/{perm_id}",
        json={
            "code": "hacked:delete",
            "name": "新名称",
            "description": "新描述",
        },
        headers=api_env.admin_headers,
    )
    data = assert_api_success(resp)["data"]
    assert data["code"] == "report:list", "权限编码不可修改"
    assert data["name"] == "新名称"
    assert data["description"] == "新描述"

    resp2 = await api_env.client.put(
        f"/api/v1/permissions/{perm_id}",
        json={"name": "只改名称", "description": None},
        headers=api_env.admin_headers,
    )
    data2 = assert_api_success(resp2)["data"]
    assert data2["name"] == "只改名称"
    assert data2["description"] == "新描述", "description=None 不应覆盖"

    async with api_env.session_factory() as db:
        perm = await db.get(Permission, perm_id)
        assert perm.code == "report:list"
        assert perm.name == "只改名称"


async def test_update_nonexistent_permission_returns_readable_error(api_env):
    resp = await api_env.client.put(
        "/api/v1/permissions/999999",
        json={"name": "不存在"},
        headers=api_env.admin_headers,
    )
    assert_biz_error(resp, 40003, message_contains="权限不存在")


async def test_delete_custom_permission_success(api_env):
    async with api_env.session_factory() as db:
        perm = await create_permission_in_db(db, "report:delete", "报表删除")
        perm_id = perm.id
    resp = await api_env.client.delete(
        f"/api/v1/permissions/{perm_id}", headers=api_env.admin_headers
    )
    assert_api_success(resp)
    async with api_env.session_factory() as db:
        assert await db.get(Permission, perm_id) is None

    missing = await api_env.client.delete(
        f"/api/v1/permissions/{perm_id}", headers=api_env.admin_headers
    )
    assert_biz_error(missing, 40003, message_contains="权限不存在")


async def test_delete_nonexistent_permission_returns_readable_error(api_env):
    resp = await api_env.client.delete(
        "/api/v1/permissions/999999", headers=api_env.admin_headers
    )
    assert_biz_error(resp, 40003, message_contains="权限不存在")


async def test_delete_permission_cascades_role_permissions_and_immediate_loss(
    api_env, default_password_hash
):
    async with api_env.session_factory() as db:
        support_role = await create_role_in_db(
            db, "support_del", "支持删除测试", permission_codes=["user:list"]
        )
        user = await create_user_in_db(
            db,
            "dave",
            password_hash=default_password_hash,
            roles=[support_role],
        )
        token = make_token(user.id, user.username, user.email, user.token_version)
        user_list = await get_permission_by_code(db, "user:list")
        user_list_id = user_list.id

    headers = _auth(token)
    assert_api_success(await api_env.client.get("/api/v1/users", headers=headers))

    async with api_env.session_factory() as db:
        before = await db.scalar(
            select(func.count())
            .select_from(role_permissions)
            .where(role_permissions.c.permission_id == user_list_id)
        )
        assert before >= 2  # 至少 admin / operator 引用

    resp = await api_env.client.delete(
        f"/api/v1/permissions/{user_list_id}", headers=api_env.admin_headers
    )
    assert_api_success(resp)

    async with api_env.session_factory() as db:
        assert await db.get(Permission, user_list_id) is None
        after = await db.scalar(
            select(func.count())
            .select_from(role_permissions)
            .where(role_permissions.c.permission_id == user_list_id)
        )
        assert after == 0

    # 拥有该权限的用户下一次请求立刻失权
    assert_biz_error(
        await api_env.client.get("/api/v1/users", headers=headers),
        403,
        message_contains="无操作权限",
    )
    me = assert_api_success(
        await api_env.client.get("/api/v1/users/me", headers=headers)
    )["data"]
    assert "user:list" not in me["permissions"]
    # 超管不受影响
    assert_api_success(
        await api_env.client.get("/api/v1/users", headers=api_env.admin_headers)
    )
    listing = await api_env.client.get(
        "/api/v1/permissions/", headers=api_env.admin_headers
    )
    assert len(assert_api_success(listing)["data"]) == 43
