"""统一业务异常与全局异常处理器。"""

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from loguru import logger
from starlette.exceptions import HTTPException as StarletteHTTPException

# 定义常用的错误码，错误消息
ERROR_CODE_400 = 400
ERROR_MSG_400 = "请求参数错误"

ERROR_CODE_401 = 401
ERROR_MSG_401 = "未登录或 token 已过期"

ERROR_CODE_403 = 403
ERROR_MSG_403 = "无操作权限"

ERROR_CODE_404 = 404
ERROR_MSG_404 = "资源不存在"

ERROR_CODE_500 = 500
ERROR_MSG_500 = "服务器内部错误"

ERR_PERM_NOT_FOUND = 40003
ERR_PERM_NOT_FOUND_MSG = "权限不存在"

# 常见参数校验错误类型的中文提示
_VALIDATION_TYPE_MESSAGES: dict[str, str] = {
    "missing": "不能为空",
    "string_type": "必须为字符串",
    "string_too_short": "长度过短",
    "string_too_long": "长度过长",
    "int_parsing": "必须为整数",
    "int_type": "必须为整数",
    "float_parsing": "必须为数字",
    "float_type": "必须为数字",
    "bool_parsing": "必须为布尔值",
    "bool_type": "必须为布尔值",
    "list_type": "必须为数组",
    "dict_type": "必须为对象",
    "value_error": "格式不正确",
    "greater_than": "小于允许的最小值",
    "less_than": "大于允许的最大值",
    "greater_than_equal": "小于允许的最小值",
    "less_than_equal": "大于允许的最大值",
}


class BizException(Exception):
    """业务异常（默认以 HTTP 200 + 业务 code 返回）"""

    def __init__(self, code: int = 400, message: str = "业务异常"):
        self.code = code
        self.message = message
        super().__init__(message)


def _format_validation_message(exc: RequestValidationError) -> str:
    """将 Pydantic 校验错误整理为可读中文提示（不回显请求中的敏感值）。"""
    details: list[str] = []
    for error in exc.errors():
        loc_parts = [
            str(part)
            for part in error.get("loc", ())
            if part not in ("body", "query", "path", "header", "cookie")
        ]
        field = ".".join(loc_parts) or "参数"
        error_type = str(error.get("type", ""))
        message = _VALIDATION_TYPE_MESSAGES.get(error_type)
        if message is None:
            raw_msg = str(error.get("msg", "参数不合法"))
            message = raw_msg if any("一" <= ch <= "鿿" for ch in raw_msg) else "参数不合法"
        details.append(f"{field} {message}")
    if not details:
        return ERROR_MSG_400
    return f"{ERROR_MSG_400}：" + "；".join(details)


def register_exception_handlers(app: FastAPI) -> None:
    """注册全局异常处理器，统一返回 ``{code, message, data}`` 外层。"""

    @app.exception_handler(BizException)
    async def biz_exception_handler(request: Request, exc: BizException):
        return JSONResponse(
            status_code=200,
            content={"code": exc.code, "message": exc.message, "data": None},
        )

    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(request: Request, exc: RequestValidationError):
        return JSONResponse(
            status_code=200,
            content={
                "code": ERROR_CODE_400,
                "message": _format_validation_message(exc),
                "data": None,
            },
        )

    @app.exception_handler(StarletteHTTPException)
    async def http_exception_handler(request: Request, exc: StarletteHTTPException):
        status_code = exc.status_code
        raw_detail = exc.detail
        detail = raw_detail if isinstance(raw_detail, str) and raw_detail.strip() else ""
        if status_code == ERROR_CODE_401:
            if not detail or detail in {"Not authenticated", "Unauthorized"}:
                detail = ERROR_MSG_401
            return JSONResponse(
                status_code=200,
                content={"code": ERROR_CODE_401, "message": detail, "data": None},
            )
        if status_code == ERROR_CODE_403:
            if not detail or detail in {"Not authenticated", "Forbidden"}:
                detail = ERROR_MSG_403
            return JSONResponse(
                status_code=200,
                content={"code": ERROR_CODE_403, "message": detail, "data": None},
            )
        if not detail or detail == "Not Found":
            detail = ERROR_MSG_404 if status_code == ERROR_CODE_404 else "请求失败"
        elif detail == "Method Not Allowed":
            detail = "请求方法不允许"
        return JSONResponse(
            status_code=status_code,
            content={"code": status_code, "message": detail, "data": None},
        )

    @app.exception_handler(Exception)
    async def global_exception_handler(request: Request, exc: Exception):
        logger.exception(f"Unhandled exception: {exc}")
        return JSONResponse(
            status_code=500,
            content={"code": ERROR_CODE_500, "message": ERROR_MSG_500, "data": None},
        )
