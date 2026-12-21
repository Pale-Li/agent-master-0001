from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from src.core.exceptions import BizException
from src.core.permissions import collect_permission_codes
from src.modules.permission.model import Permission
from src.modules.role.repository import RoleRepository
from src.modules.user.model import User
from src.modules.user.repository import UserRepository
from src.modules.user.schema import (
    ChangePasswordRequest,
    RoleSummary,
    UserCreate,
    UserMeRead,
)
from src.utils.password_utils import (
    MAX_PASSWORD_BYTES,
    hash_password,
    is_password_too_long,
    verify_password,
)


class UserService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.repo = UserRepository(db)
        self.role_repo = RoleRepository(db)

    async def create_user(self, data: UserCreate) -> User:
        if await self.repo.get_by_username(data.username):
            raise BizException(code=400, message="用户名已存在")
        if await self.repo.get_by_email(data.email):
            raise BizException(code=400, message="邮箱已存在")
        if is_password_too_long(data.password):
            raise BizException(
                code=400,
                message=f"密码长度不能超过 {MAX_PASSWORD_BYTES} 个字节（约 24 个汉字）",
            )

        user = User(
            username=data.username,
            email=data.email,
            hashed_password=hash_password(data.password),  # 项目开发时用 bcrypt 等加密
        )
        return await self.repo.create(user)

    async def get_user(self, user_id: int) -> User:
        user = await self.repo.get_by_id(user_id)
        if not user:
            raise BizException(code=404, message="用户不存在")
        return user

    async def list_users(self, offset: int = 0, limit: int = 100):
        return await self.repo.get_all(offset=offset, limit=limit)

    async def assign_roles(self, user_id: int, role_ids: list[int]) -> User:
        # 1. 查找用户，不存在抛异常
        user = await self.repo.get_by_id(user_id)
        if not user:
            raise BizException(code=30001, message="用户不存在")

        # 2. 通过 RoleRepository.get_by_ids(role_ids) 批量查询角色（去重后校验）
        unique_role_ids = list(dict.fromkeys(role_ids))
        role_list = await self.role_repo.get_by_ids(unique_role_ids)

        # 3. 校验数量是否匹配
        if len(role_list) != len(unique_role_ids):
            raise BizException(code=30002, message="有部分角色不存在")

        # 4. user.roles = role_list（整体替换）
        user.roles = role_list
        # 5. flush + refresh
        await self.repo.update(user)
        # 6. 返回 user
        return user

    async def get_user_with_roles(self, user_id: int) -> User:
        # 和 get_user 一样，但返回的 User 对象会自动带上 roles
        user = await self.repo.get_by_id(user_id)
        if not user:
            raise BizException(code=404, message="用户不存在")
        return user

    async def get_me(self, user: User) -> UserMeRead:
        """构造当前登录用户信息（角色摘要 + 去重权限编码）。"""
        roles = sorted(user.roles or [], key=lambda role: role.id)
        if user.is_superuser:
            result = await self.db.execute(select(Permission.code))
            permissions = sorted({str(code) for code in result.scalars().all() if code})
        else:
            permissions = collect_permission_codes(user.roles or [])

        return UserMeRead(
            id=user.id,
            username=user.username,
            email=user.email,
            is_active=user.is_active,
            is_superuser=user.is_superuser,
            roles=[RoleSummary.model_validate(role) for role in roles],
            permissions=permissions,
        )

    async def change_password(self, user: User, data: ChangePasswordRequest) -> None:
        """修改当前登录用户密码；成功后递增 token_version 使旧 token 失效。"""
        # 1. 旧密码校验
        if not verify_password(data.old_password, user.hashed_password):
            raise BizException(code=10003, message="原密码错误")

        new_password = data.new_password
        # 2. 新密码规则校验
        if len(new_password) < 6 or len(new_password) > 32:
            raise BizException(code=400, message="新密码长度需为 6–32 位")
        if not new_password.strip():
            raise BizException(code=400, message="新密码不能为纯空白字符")
        if is_password_too_long(new_password):
            raise BizException(
                code=400,
                message=f"新密码长度不能超过 {MAX_PASSWORD_BYTES} 个字节（约 24 个汉字）",
            )
        if new_password == data.old_password:
            raise BizException(code=400, message="新密码不能与原密码相同")

        # 3. 同一事务内更新密码哈希并递增凭据版本
        user.hashed_password = hash_password(new_password)
        user.token_version = (user.token_version or 0) + 1
        await self.repo.update(user)

    async def search_page(self, offset: int,
                          limit: int,
                          keyword: str | None) -> tuple[list[User], int]:
        return await self.repo.search_page(offset, limit, keyword)

    async def delete_user(self, user_id: int, current_user: User) -> None:
        """删除用户，带自身与最后一个启用超管保护。"""
        target = await self.repo.get_by_id(user_id)
        if not target:
            raise BizException(code=404, message="用户不存在")

        if target.id == current_user.id:
            raise BizException(code=400, message="不能删除当前登录用户")

        if target.is_superuser and target.is_active:
            other_active_superusers = await self.repo.count_active_superusers(
                exclude_user_id=target.id
            )
            if other_active_superusers == 0:
                raise BizException(
                    code=400,
                    message="不能删除最后一个启用中的超级管理员",
                )

        await self.repo.delete(target)
