"""FastAPI 公共依赖：数据库会话、当前登录用户、权限校验与分页参数。"""

from collections.abc import Callable
from typing import Any

from fastapi import Depends
from fastapi.params import Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from src.core.exceptions import (
    BizException,
    ERROR_CODE_401,
    ERROR_CODE_403,
    ERROR_MSG_401,
    ERROR_MSG_403,
)
from src.core.permissions import (
    ALL_PERMISSION_CODES,
    PermissionCode,
    collect_permission_codes,
    validate_permission_code,
)
from src.infra.database import get_db
from src.modules.role.model import Role
from src.modules.user.model import User
from src.utils.jwt_utils import oauth2_scheme, verify_jwt
from loguru import logger


async def get_current_user(
    token: str | None = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
) -> User:
    """从 JWT 中解析当前登录用户。

    校验项：token 存在且可解码、未过期、``sub`` 对应用户存在且启用、
    JWT 载荷 ``tv`` 与用户当前 ``token_version`` 一致。任一失败统一抛出业务 401。
    同时通过 ``selectinload`` 加载用户的角色与权限，供授权判断与 ``/users/me`` 使用。
    """
    if not token or not token.strip():
        raise BizException(code=ERROR_CODE_401, message=ERROR_MSG_401)

    try:
        payload = verify_jwt(token.strip())
        raw_sub = payload.get("sub")
        if raw_sub is None:
            raise ValueError("missing sub")
        user_id = int(raw_sub)
        token_version = payload.get("tv")
    except Exception as exc:  # noqa: BLE001 - 统一收敛为业务 401，不输出 token
        logger.info(f"token 校验失败：{type(exc).__name__}")
        raise BizException(code=ERROR_CODE_401, message=ERROR_MSG_401) from exc

    stmt = (
        select(User)
        .options(selectinload(User.roles).selectinload(Role.permissions))
        .where(User.id == user_id)
    )
    user = (await db.execute(stmt)).scalar_one_or_none()
    if user is None or not user.is_active:
        raise BizException(code=ERROR_CODE_401, message=ERROR_MSG_401)

    # tv 缺失、类型不合法或与当前凭据版本不一致均视为旧 token
    if (
        not isinstance(token_version, int)
        or isinstance(token_version, bool)
        or token_version != user.token_version
    ):
        raise BizException(code=ERROR_CODE_401, message=ERROR_MSG_401)

    return user


def require_permission(code: str | PermissionCode) -> Callable[..., Any]:
    """权限校验依赖工厂。

    返回的依赖函数解析当前用户（复用 ``get_current_user`` 依赖缓存）并判断：
    超管直接放行；普通用户按所有角色权限编码并集精确匹配；
    未命中则抛出 ``BizException(code=403, message="无操作权限")``。

    返回函数上设置 ``__permission_code__`` 属性，便于路由权限矩阵测试内省。
    """
    permission_code = str(code.value) if isinstance(code, PermissionCode) else str(code)
    # 提前校验编码格式与清单归属，防止声明 V2 44 项清单外的权限编码
    validate_permission_code(permission_code)
    catalog_codes = {str(code_item.value) for code_item in ALL_PERMISSION_CODES}
    if permission_code not in catalog_codes:
        raise ValueError(f"权限编码不在 V2 权限清单中：{permission_code}")

    async def permission_checker(
        current_user: User = Depends(get_current_user),
    ) -> User:
        if current_user.is_superuser:
            return current_user
        user_codes = set(collect_permission_codes(current_user.roles))
        if permission_code not in user_codes:
            raise BizException(code=ERROR_CODE_403, message=ERROR_MSG_403)
        return current_user

    setattr(permission_checker, "__permission_code__", permission_code)
    return permission_checker


# api/v1/users?page=1&page_size=10&keyword=张三
# select * from users where name like '%张三%' limit 20,10
class PageParams:
    """通用分页参数，通过 Depends 注入到接口中"""

    def __init__(
        self,
        page: int = Query(1, ge=1, description="页码，从1开始"),
        page_size: int = Query(10, ge=1, le=100, description="每页条数"),
        keyword: str | None = Query(None, description="搜索关键词"),
    ):
        self.page = page
        self.page_size = page_size
        self.keyword = keyword

    # 动态计算 offset 值，用于 SQL 查询中的 LIMIT 子句
    @property
    def offset(self) -> int:
        """计算 SQL OFFSET"""
        return (self.page - 1) * self.page_size
