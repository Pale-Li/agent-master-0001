"""平台级键值元数据表模型（存放升级标记，如 rbac_seed_version）。"""

from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from src.core.base_model import Base, TimestampMixin


class SystemMeta(Base, TimestampMixin):
    """平台级键值元数据；无自增 id，以 ``key`` 为主键。"""

    __tablename__ = "system_meta"

    key: Mapped[str] = mapped_column(
        String(100), primary_key=True, comment="元数据键"
    )
    value: Mapped[str] = mapped_column(
        String(500), nullable=False, comment="元数据值"
    )
