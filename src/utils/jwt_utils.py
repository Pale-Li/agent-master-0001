"""JWT 签发与校验工具（配置驱动）。

密钥、算法与有效期统一从 ``src.core.config.get_settings()`` 读取，
源码中不保存任何密钥字面量，且不输出 token/payload 调试日志。
"""

from datetime import datetime, timedelta, timezone

import jwt
from fastapi.security import OAuth2PasswordBearer

from src.core.config import get_settings


class JwtVerifyError(Exception):
    """JWT 校验失败异常，消息不包含 token 明文。"""


# 配置 OAuth2 Bearer 模式；auto_error=False 以便由 get_current_user 统一返回业务 401
oauth2_scheme = OAuth2PasswordBearer(
    tokenUrl="/api/v1/auth/login",
    auto_error=False,
)


def encode_jwt(payload: dict) -> str:
    """签发 JWT，自动补充 ``exp``（按配置有效期）与 ``iat``。"""
    settings = get_settings()
    payload_copy = payload.copy()
    now = datetime.now(timezone.utc)
    payload_copy["exp"] = now + timedelta(minutes=settings.JWT_EXPIRE_MINUTES)
    payload_copy["iat"] = now

    token: str = jwt.encode(
        payload_copy,
        key=settings.JWT_SECRET_KEY,
        algorithm=settings.JWT_ALGORITHM,
    )
    return token


def verify_jwt(token: str) -> dict:
    """解码并校验 JWT，仅允许配置的算法；失败抛出 ``JwtVerifyError``。"""
    settings = get_settings()
    try:
        payload = jwt.decode(
            token,
            key=settings.JWT_SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
        )
        return payload
    except jwt.ExpiredSignatureError as exc:
        raise JwtVerifyError("token 已过期") from exc
    except jwt.InvalidAlgorithmError as exc:
        raise JwtVerifyError("token 算法不合法") from exc
    except jwt.InvalidTokenError as exc:
        raise JwtVerifyError("非法 token") from exc
    except Exception as exc:  # noqa: BLE001 - 统一收敛为可读校验失败
        raise JwtVerifyError("token 校验失败") from exc
