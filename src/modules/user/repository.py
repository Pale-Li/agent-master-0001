from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from src.core.base_repository import BaseRepository
from src.modules.user.model import User

class UserRepository(BaseRepository[User]):
    SEARCH_FIELDS = [
        'username',
        'email'
    ]
    def __init__(self, db: AsyncSession):
        super().__init__(User, db)

    async def get_by_username(self, username: str) -> User | None:
        stmt = select(User).where(User.username == username)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def get_by_email(self, email: str) -> User | None:
        stmt = select(User).where(User.email == email)
        result = await self.db.execute(stmt)
        return result.scalar_one_or_none()

    async def count_active_superusers(self, exclude_user_id: int | None = None) -> int:
        """统计启用中的超级管理员数量（可排除指定用户）。

        在 MySQL 下通过 ``SELECT ... FOR UPDATE`` 锁定命中的启用超管行，
        与删除操作处于同一事务时避免并发删除导致“最后一个启用超管”保护失效；
        SQLite 会忽略行级锁语法，由写事务串行化保证一致性。
        """
        stmt = (
            select(User.id)
            .where(User.is_superuser.is_(True), User.is_active.is_(True))
            .with_for_update()
        )
        if exclude_user_id is not None:
            stmt = stmt.where(User.id != exclude_user_id)
        result = await self.db.execute(stmt)
        return len(result.scalars().all())

    # 分页搜索
    async def search_page(self, offset: int,
                          limit: int,
                          keyword: str | None) -> tuple[list[User], int]:
        return await self.get_page(offset, limit,keyword,self.SEARCH_FIELDS)
