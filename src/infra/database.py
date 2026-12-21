from sqlalchemy import event
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from src.core.config import get_settings

settings = get_settings()


def _enable_sqlite_foreign_keys(dbapi_connection, connection_record) -> None:  # noqa: ANN001
    """SQLite 每个新连接开启外键约束，使 ON DELETE CASCADE/SET NULL 生效。"""
    cursor = dbapi_connection.cursor()
    try:
        cursor.execute("PRAGMA foreign_keys=ON")
    finally:
        cursor.close()


def enable_sqlite_foreign_keys(target_engine: AsyncEngine) -> None:
    """为 SQLite 异步引擎注册 ``PRAGMA foreign_keys=ON`` 连接事件。

    非 SQLite 引擎（如 MySQL）直接忽略；重复调用不会重复注册监听器，
    便于测试中创建临时引擎时复用。
    """
    if target_engine.dialect.name != "sqlite":
        return
    sync_engine = target_engine.sync_engine
    if not event.contains(sync_engine, "connect", _enable_sqlite_foreign_keys):
        event.listen(sync_engine, "connect", _enable_sqlite_foreign_keys)


# 1. 创建引擎(连接池)
engine = create_async_engine(
    settings.DATABASE_URL,
    echo=settings.APP_DEBUG, # 调试模式下，会打印出所有的 SQL 语句
    pool_size=10, # 连接池大小
    max_overflow=20, # 超过连接池大小后，最多可以创建的连接数
    pool_timeout=30, # 连接池获取连接的超时时间，单位秒
    pool_recycle=60 * 5, # 连接池连接的最大空闲时间，单位秒
    pool_pre_ping=True, # 连接池在获取连接时，会先测试连接是否可用

)

# SQLite 默认不启用外键约束，需在连接建立时执行 PRAGMA foreign_keys=ON
enable_sqlite_foreign_keys(engine)


# 2. 创建会话工厂
AsyncSessionLocal = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False, # 提交事务后，会话不会过期
)

# 3. 定义异步获取数据库会话连接
async def get_db() -> AsyncSession:
    """ FastAPI 依赖注入，获取数据库会话连接 Depends(get_db) """
    async with AsyncSessionLocal() as session:
        try:
            yield session  # 返回的session别人用
            await session.commit() # 用完后自动提交事务
        except Exception as e:
            await session.rollback() # 出错后回滚事务
            raise e # 抛出异常，让FastAPI处理