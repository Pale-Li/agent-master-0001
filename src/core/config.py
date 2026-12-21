# 读取环境变量
from functools import lru_cache

from pydantic_settings import BaseSettings

# 本地开发默认密钥（仅用于 dev/test，生产环境使用会被拒绝启动）
DEV_JWT_SECRET_KEY = "dev-insecure-jwt-secret-please-change"
# .env.example 中的示例占位密钥（生产环境同样视为不安全占位值）
EXAMPLE_JWT_SECRET_KEY = "replace-with-your-own-jwt-secret"
# 生产环境禁用密钥集合
INSECURE_JWT_SECRET_KEYS: frozenset[str] = frozenset(
    {DEV_JWT_SECRET_KEY, EXAMPLE_JWT_SECRET_KEY}
)
# 视为生产环境的 APP_ENV 取值
PRODUCTION_APP_ENVS: frozenset[str] = frozenset({"prod", "production"})


class Settings(BaseSettings):
    APP_NAME: str = "MyApp"
    APP_ENV: str = "development"
    APP_DEBUG: bool = True

    DB_HOST: str = "127.0.0.1"
    DB_PORT: int = 3306
    DB_USER: str = "root"
    DB_PASSWORD: str = ""
    DB_NAME: str = "myapp"

    # Redis
    REDIS_HOST: str = "localhost"
    REDIS_PORT: int = 6379
    REDIS_PASSWORD: str = ""
    REDIS_DB: int = 0

    # MinIO
    MINIO_ENDPOINT: str = "localhost:9000"
    MINIO_ACCESS_KEY: str = "minioadmin"
    MINIO_SECRET_KEY: str = "minioadmin"
    MINIO_BUCKET: str = "knowledge-docs"
    MINIO_SECURE: bool = False

    # JWT（生产环境必须通过环境变量注入强密钥）
    JWT_SECRET_KEY: str = DEV_JWT_SECRET_KEY
    JWT_ALGORITHM: str = "HS256"
    JWT_EXPIRE_MINUTES: int = 30

    LOG_LEVEL: str = "DEBUG"
    LOG_DIR: str = "logs"

    @property
    def DATABASE_URL(self) -> str:
        # 本地免 Docker 开发：直接使用 SQLite 文件库，无需安装 MySQL
        return "sqlite+aiosqlite:///./chenguang.db"

    @property
    def is_production(self) -> bool:
        """判断当前是否为生产环境（APP_ENV 为 prod/production）。"""
        return (self.APP_ENV or "").strip().lower() in PRODUCTION_APP_ENVS

    def validate_jwt_settings(self) -> None:
        """校验 JWT 配置；生产环境使用空/占位默认密钥时抛出错误拒绝启动。"""
        if not self.is_production:
            return
        secret = (self.JWT_SECRET_KEY or "").strip()
        if not secret or secret in INSECURE_JWT_SECRET_KEYS:
            raise ValueError(
                "生产环境必须配置安全的 JWT_SECRET_KEY：当前密钥为空或仍为开发/示例占位值，"
                "请通过环境变量注入高强度随机密钥后再启动应用"
            )
        if not (self.JWT_ALGORITHM or "").strip():
            raise ValueError("JWT_ALGORITHM 不能为空")
        if self.JWT_EXPIRE_MINUTES <= 0:
            raise ValueError("JWT_EXPIRE_MINUTES 必须为正整数")

    # 指定环境变量文件
    model_config = {"env_file": ".env", "env_file_encoding": "utf-8"}


def validate_jwt_settings(settings: Settings | None = None) -> None:
    """模块级 JWT 配置校验入口，便于应用工厂与测试直接调用。"""
    target = settings or get_settings()
    target.validate_jwt_settings()


# 保存到内存缓存中。以后直接获取。
@lru_cache  # lru 把对象实例保存到内存中。这是一种单例的实现
def get_settings() -> Settings:
    return Settings()
