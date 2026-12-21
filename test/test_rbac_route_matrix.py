"""全模块路由权限矩阵内省与行为测试（AC-01 / AC-05 / AC-08）。"""

from __future__ import annotations

import re

import pytest
from fastapi.routing import APIRoute

from src.core.permissions import ALL_PERMISSION_CODES, validate_permission_code
from src.main import app as fastapi_app
from test.rbac_constants import (
    DEPRECATED_PERMISSION_CODES,
    EXPECTED_PERMISSION_CODES,
    LOGIN,
    OPERATOR_PERMISSION_CODES,
    PERMISSION,
    PUBLIC,
    ROUTE_MATRIX,
)
from test.rbac_test_utils import assert_envelope, assert_readable_chinese

_HTTP_METHODS = {"GET", "POST", "PUT", "DELETE", "PATCH"}
_DOC_PATHS = {"/docs", "/redoc", "/openapi.json", "/docs/oauth2-redirect"}
_PATH_PARAM_RE = re.compile(r"\{[^}]+\}")


def _collect_route_security(route: APIRoute) -> tuple[list[str], bool]:
    """递归内省依赖树，返回 (声明的权限编码列表, 是否依赖 get_current_user)。"""
    codes: list[str] = []
    has_current_user = False

    def walk(dependant) -> None:
        nonlocal has_current_user
        for sub in dependant.dependencies:
            call = sub.call
            name = getattr(call, "__name__", "")
            if name == "get_current_user":
                has_current_user = True
            code = getattr(call, "__permission_code__", None)
            if code:
                codes.append(str(code))
            walk(sub)

    walk(route.dependant)
    return codes, has_current_user


def _actual_routes() -> dict[tuple[str, str], tuple[list[str], bool]]:
    actual: dict[tuple[str, str], tuple[list[str], bool]] = {}
    for route in fastapi_app.routes:
        if not isinstance(route, APIRoute):
            continue
        if route.path in _DOC_PATHS:
            continue
        for method in sorted(route.methods or set()):
            if method not in _HTTP_METHODS:
                continue
            key = (method, route.path)
            assert key not in actual, f"存在重复路由声明: {key}"
            actual[key] = _collect_route_security(route)
    return actual


# ===========================================================================
# 内省测试
# ===========================================================================

def test_route_matrix_matches_prd_exactly():
    actual = _actual_routes()
    expected = set(ROUTE_MATRIX.keys())
    assert set(actual.keys()) == expected, (
        f"未归类路由: {sorted(set(actual) - expected)}；"
        f"矩阵中缺失路由: {sorted(expected - set(actual))}"
    )

    for key, (expected_kind, expected_code) in ROUTE_MATRIX.items():
        codes, has_current_user = actual[key]
        method, path = key
        if expected_kind == PUBLIC:
            assert codes == [], f"{method} {path} 为公开接口但声明了权限 {codes}"
            assert not has_current_user, f"{method} {path} 为公开接口但依赖登录用户"
        elif expected_kind == LOGIN:
            assert has_current_user, f"{method} {path} 为登录即可接口但未依赖登录用户"
            assert codes == [], f"{method} {path} 为登录即可接口但声明了权限 {codes}"
        else:
            assert expected_kind == PERMISSION
            assert has_current_user, f"{method} {path} 缺少登录校验"
            assert codes == [expected_code], (
                f"{method} {path} 期望权限 [{expected_code}]，实际 {codes}"
            )


def test_route_matrix_codes_all_in_catalog_and_no_wildcard():
    matrix_codes = {
        code for kind, code in ROUTE_MATRIX.values() if kind == PERMISSION and code
    }
    assert matrix_codes == set(EXPECTED_PERMISSION_CODES)
    assert matrix_codes == {str(c) for c in ALL_PERMISSION_CODES}
    for code in matrix_codes:
        assert "*" not in code
        assert code not in DEPRECATED_PERMISSION_CODES
        assert validate_permission_code(code) == code
    # 公共 / 登录即可 / 权限编码 三类均有覆盖
    kinds = {kind for kind, _ in ROUTE_MATRIX.values()}
    assert kinds == {PUBLIC, LOGIN, PERMISSION}
    counts = {k: sum(1 for kind, _ in ROUTE_MATRIX.values() if kind == k) for k in kinds}
    assert counts[PUBLIC] == 4
    assert counts[LOGIN] == 2
    assert counts[PERMISSION] == 72


# ===========================================================================
# 行为测试：参数化覆盖全部受保护路由
# ===========================================================================

_ROUTE_ITEMS = [
    pytest.param(method, path, kind, code, id=f"{method} {path}")
    for (method, path), (kind, code) in ROUTE_MATRIX.items()
]

_PROTECTED_ITEMS = [
    p for p in _ROUTE_ITEMS if p.values[2] in (LOGIN, PERMISSION)
]


def _materialize_path(path: str) -> str:
    return _PATH_PARAM_RE.sub("999999", path)


def _is_upload_route(method: str, path: str) -> bool:
    return (
        method == "POST"
        and path.endswith("/documents")
        and "{kb_id}" in path
        and "{doc_id}" not in path
    )


async def _call_route(client, method: str, path: str, headers: dict[str, str] | None = None):
    """以通用请求调用路由（资源 ID 使用不存在的 999999，避免产生业务副作用）。"""
    url = _materialize_path(path)
    kwargs: dict = {}
    if headers is not None:
        kwargs["headers"] = headers
    if _is_upload_route(method, path):
        kwargs["files"] = {"file": ("dummy.txt", b"hello", "text/plain")}
    elif method in {"POST", "PUT", "PATCH"}:
        kwargs["json"] = {}
    return await client.request(method, url, **kwargs)


@pytest.mark.parametrize("method,path,kind,code", _ROUTE_ITEMS)
async def test_anonymous_behavior_per_route(api_env, method, path, kind, code):
    resp = await _call_route(api_env.client, method, path)
    assert resp.status_code == 200
    body = resp.json()
    if (method, path) == ("GET", "/health"):
        # 健康检查按一期约定返回裸 JSON
        assert body == {"status": "ok"}
        return
    assert_envelope(body)

    if kind == PUBLIC:
        # 公开接口不应返回未登录错误
        assert body["code"] != 401, f"公开接口 {method} {path} 返回 401: {body}"
    else:
        assert body["code"] == 401, f"{method} {path} 匿名应返回 401，实际 {body}"
        assert body["data"] is None
        assert_readable_chinese(body["message"])


@pytest.mark.parametrize("method,path,kind,code", _ROUTE_ITEMS)
async def test_operator_behavior_per_route(api_env, method, path, kind, code):
    if kind == PUBLIC:
        pytest.skip("公开接口不涉及 operator 权限判定")

    resp = await _call_route(
        api_env.client, method, path, headers=api_env.operator_headers
    )
    assert resp.status_code == 200, f"{method} {path}: HTTP {resp.status_code}"
    body = resp.json()
    assert_envelope(body)

    if kind == LOGIN:
        # 登录即可接口：operator 已登录，不应出现 401/403
        assert body["code"] not in (401, 403), (
            f"登录即可接口 {method} {path} 拒绝了 operator: {body}"
        )
        return

    if code in OPERATOR_PERMISSION_CODES:
        # 只读权限：放行（资源不存在时允许业务 404，但不得 401/403/500）
        assert body["code"] not in (401, 403), (
            f"operator 拥有 {code}，访问 {method} {path} 不应被拒绝: {body}"
        )
        assert body["code"] != 500
        if body["code"] != 200:
            assert_readable_chinese(body["message"])
    else:
        assert body["code"] == 403, (
            f"operator 无 {code}，访问 {method} {path} 应返回 403，实际 {body}"
        )
        assert body["data"] is None
        assert_readable_chinese(body["message"])
        assert "无操作权限" in body["message"]


@pytest.mark.parametrize("method,path,kind,code", _ROUTE_ITEMS)
async def test_admin_behavior_per_route(api_env, method, path, kind, code):
    resp = await _call_route(
        api_env.client, method, path, headers=api_env.admin_headers
    )
    assert resp.status_code == 200, f"{method} {path}: HTTP {resp.status_code}"
    body = resp.json()
    if (method, path) == ("GET", "/health"):
        assert body == {"status": "ok"}
        return
    assert_envelope(body)
    assert body["code"] not in (401, 403), (
        f"admin 不应被权限拦截 {method} {path}: {body}"
    )
    assert body["code"] != 500, f"admin 访问 {method} {path} 触发服务器错误: {body}"
    if body["code"] != 200:
        assert_readable_chinese(body["message"])


async def test_every_operator_write_route_is_forbidden_and_list_route_allowed(api_env):
    """显式统计：矩阵中所有非只读权限接口对 operator 均 403；所有只读接口均非 403。"""
    write_checked = 0
    read_checked = 0
    for (method, path), (kind, code) in ROUTE_MATRIX.items():
        if kind != PERMISSION:
            continue
        resp = await _call_route(
            api_env.client, method, path, headers=api_env.operator_headers
        )
        body = resp.json()
        if code in OPERATOR_PERMISSION_CODES:
            assert body["code"] not in (401, 403), (method, path, body)
            read_checked += 1
        else:
            assert body["code"] == 403, (method, path, body)
            write_checked += 1
    assert read_checked == 27, read_checked  # 只读接口路由数量
    assert write_checked == 45, write_checked


def test_require_permission_rejects_code_not_in_catalog():
    """运行时保障：格式合法但不在 V2 44 项清单的编码应在构造依赖时立即报错。"""
    from src.core.deps import require_permission

    with pytest.raises(ValueError, match="不在 V2 权限清单"):
        require_permission("report:list")

    with pytest.raises(ValueError):
        require_permission("user:*")
