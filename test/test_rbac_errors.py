"""统一错误响应测试（FR-B6：HTTP 200 + {code, message, data} 外层，可读中文）。"""

from __future__ import annotations

from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from pydantic import BaseModel
from starlette.exceptions import HTTPException as StarletteHTTPException

from src.core.exceptions import BizException, register_exception_handlers
from test.rbac_test_utils import assert_biz_error, assert_envelope, assert_readable_chinese


class _Payload(BaseModel):
    name: str
    password: str


def _make_error_app() -> FastAPI:
    app = FastAPI()
    register_exception_handlers(app)

    @app.get("/biz-400")
    async def biz_400():
        raise BizException(code=400, message="参数不合法")

    @app.get("/biz-401")
    async def biz_401():
        raise BizException(code=401, message="未登录或 token 已过期")

    @app.get("/biz-403")
    async def biz_403():
        raise BizException(code=403, message="无操作权限")

    @app.get("/http-401-default")
    async def http_401_default():
        raise StarletteHTTPException(status_code=401, detail="Not authenticated")

    @app.get("/http-401-custom")
    async def http_401_custom():
        raise StarletteHTTPException(status_code=401, detail="自定义未登录提示")

    @app.get("/http-403-default")
    async def http_403_default():
        raise StarletteHTTPException(status_code=403, detail="Forbidden")

    @app.get("/http-403-custom")
    async def http_403_custom():
        raise StarletteHTTPException(status_code=403, detail="自定义无权限提示")

    @app.get("/http-404")
    async def http_404():
        raise StarletteHTTPException(status_code=404, detail="Not Found")

    @app.get("/http-405")
    async def http_405():
        raise StarletteHTTPException(status_code=405, detail="Method Not Allowed")

    @app.post("/validate")
    async def validate(data: _Payload):
        return {"name": data.name}

    return app


async def test_biz_exception_responses_are_unified():
    app = _make_error_app()
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        for path, code, message in (
            ("/biz-400", 400, "参数不合法"),
            ("/biz-401", 401, "未登录或 token 已过期"),
            ("/biz-403", 403, "无操作权限"),
        ):
            resp = await client.get(path)
            assert resp.status_code == 200
            body = resp.json()
            assert_envelope(body)
            assert body == {"code": code, "message": message, "data": None}
            assert "detail" not in body


async def test_starlette_http_exception_401_403_are_unified_outer():
    app = _make_error_app()
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        cases = [
            ("/http-401-default", 401, "未登录或 token 已过期"),
            ("/http-401-custom", 401, "自定义未登录提示"),
            ("/http-403-default", 403, "无操作权限"),
            ("/http-403-custom", 403, "自定义无权限提示"),
        ]
        for path, code, message in cases:
            resp = await client.get(path)
            assert resp.status_code == 200, path
            body = resp.json()
            assert_envelope(body)
            assert body["code"] == code
            assert body["message"] == message
            assert body["data"] is None
            assert "detail" not in body


async def test_starlette_http_exception_other_status_unified():
    app = _make_error_app()
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        resp_404 = await client.get("/not-found-route")
        assert resp_404.status_code == 404
        body_404 = resp_404.json()
        assert_envelope(body_404)
        assert body_404["code"] == 404
        assert body_404["message"] == "资源不存在"
        assert body_404["data"] is None

        resp_405 = await client.post("/http-404")
        assert resp_405.status_code == 405
        body_405 = resp_405.json()
        assert_envelope(body_405)
        assert body_405["code"] == 405
        assert body_405["message"] == "请求方法不允许"
        assert body_405["data"] is None


async def test_request_validation_error_is_http_200_code_400_readable_chinese():
    app = _make_error_app()
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        missing = await client.post("/validate", json={})
        assert missing.status_code == 200
        body = missing.json()
        assert_envelope(body)
        assert body["code"] == 400
        assert body["data"] is None
        assert_readable_chinese(body["message"])
        assert "name" in body["message"]
        assert "不能为空" in body["message"]

        wrong_type = await client.post(
            "/validate", json={"name": "ok", "password": 123456789}
        )
        assert wrong_type.status_code == 200
        body2 = wrong_type.json()
        assert_envelope(body2)
        assert body2["code"] == 400
        assert body2["data"] is None
        assert "password" in body2["message"]
        assert "必须为字符串" in body2["message"]
        assert "123456789" not in body2["message"], "错误提示不应回显敏感输入"

        invalid_json = await client.post(
            "/validate",
            content=b"{not-json",
            headers={"Content-Type": "application/json"},
        )
        assert invalid_json.status_code == 200
        body3 = invalid_json.json()
        assert_envelope(body3)
        assert body3["code"] == 400
        assert body3["data"] is None
        assert_readable_chinese(body3["message"])


async def test_global_app_401_403_unified_outer(api_env):
    anon = await api_env.client.get("/api/v1/users")
    assert_biz_error(anon, 401)

    forbidden = await api_env.client.post(
        "/api/v1/users",
        json={
            "username": "x",
            "email": "x@example.com",
            "password": "123456",
        },
        headers=api_env.operator_headers,
    )
    assert_biz_error(forbidden, 403, message_contains="无操作权限")


async def test_global_app_validation_errors_body_query_path(api_env):
    body_resp = await api_env.client.post(
        "/api/v1/users", json={}, headers=api_env.admin_headers
    )
    body = assert_biz_error(body_resp, 400)
    assert "不能为空" in body["message"]

    wrong_type = await api_env.client.post(
        "/api/v1/users",
        json={"username": "u", "email": "u@example.com", "password": 987654321},
        headers=api_env.admin_headers,
    )
    body2 = assert_biz_error(wrong_type, 400)
    assert "password" in body2["message"]
    assert "987654321" not in body2["message"]

    query_resp = await api_env.client.get(
        "/api/v1/users/search",
        params={"page": 0},
        headers=api_env.admin_headers,
    )
    body3 = assert_biz_error(query_resp, 400)
    assert "page" in body3["message"]

    path_resp = await api_env.client.get(
        "/api/v1/users/not-an-int", headers=api_env.admin_headers
    )
    body4 = assert_biz_error(path_resp, 400)
    assert "user_id" in body4["message"]
    assert "整数" in body4["message"]


async def test_global_app_unmatched_route_and_method_not_allowed(api_env):
    not_found = await api_env.client.get(
        "/api/v1/definitely-not-exists", headers=api_env.admin_headers
    )
    assert not_found.status_code == 404
    body = not_found.json()
    assert_envelope(body)
    assert body == {"code": 404, "message": "资源不存在", "data": None}

    method = await api_env.client.post(
        "/health", headers=api_env.admin_headers
    )
    assert method.status_code == 405
    body2 = method.json()
    assert_envelope(body2)
    assert body2["code"] == 405
    assert body2["message"] == "请求方法不允许"
    assert body2["data"] is None
