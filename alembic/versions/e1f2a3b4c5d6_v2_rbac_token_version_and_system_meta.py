"""V2 RBAC：users 增加 token_version 列并新建 system_meta 表

Revision ID: e1f2a3b4c5d6
Revises: d858feccac09
Create Date: 2026-12-21 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'e1f2a3b4c5d6'
down_revision: Union[str, Sequence[str], None] = 'd858feccac09'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _column_exists(table_name: str, column_name: str) -> bool:
    """检查列是否已存在，保证迁移在重复执行/异常状态下安全。"""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    return column_name in {col['name'] for col in inspector.get_columns(table_name)}


def _table_exists(table_name: str) -> bool:
    """检查表是否已存在，保证迁移可重复执行。"""
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    return table_name in set(inspector.get_table_names())


def upgrade() -> None:
    """Upgrade schema."""
    # users.token_version：凭据版本，非空，存量数据由 server_default 回填为 0
    if not _column_exists('users', 'token_version'):
        with op.batch_alter_table('users') as batch_op:
            batch_op.add_column(
                sa.Column(
                    'token_version',
                    sa.Integer(),
                    nullable=False,
                    server_default=sa.text('0'),
                    comment='凭据版本（修改密码后自增，使旧 token 失效）',
                )
            )

    # system_meta：平台级键值元数据（升级标记 rbac_seed_version）
    if not _table_exists('system_meta'):
        op.create_table(
            'system_meta',
            sa.Column('key', sa.String(length=100), nullable=False, comment='元数据键'),
            sa.Column('value', sa.String(length=500), nullable=False, comment='元数据值'),
            sa.Column(
                'created_at',
                sa.DateTime(),
                server_default=sa.text('CURRENT_TIMESTAMP'),
                nullable=False,
                comment='创建时间',
            ),
            sa.Column(
                'updated_at',
                sa.DateTime(),
                server_default=sa.text('CURRENT_TIMESTAMP'),
                nullable=False,
                comment='更新时间',
            ),
            sa.PrimaryKeyConstraint('key'),
        )


def downgrade() -> None:
    """Downgrade schema."""
    if _table_exists('system_meta'):
        op.drop_table('system_meta')
    if _column_exists('users', 'token_version'):
        with op.batch_alter_table('users') as batch_op:
            batch_op.drop_column('token_version')
