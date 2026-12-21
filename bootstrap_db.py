"""数据库引导脚本（SQLite，无需 Docker）

由 start.bat 调用，负责把本地数据库调整到可用状态。自动处理以下几种情况：

1. 数据库文件不存在     -> 建表 + 灌入 V2 演示数据 + 标记迁移版本为最新
2. 缺少迁移版本表       -> 无业务数据：备份并删除旧库后按情况 1 重建；
                           有存量数据：先 stamp 到 V1 末端，再 upgrade head 应用 V2 结构迁移，
                           最后执行 V2 RBAC 增量升级
3. 有迁移版本表         -> 执行 alembic upgrade head，随后执行 V2 RBAC 增量升级
4. 迁移失败（脏状态）   -> 备份旧库后重建

只依赖标准库，可在虚拟环境未激活时由 start.bat 用解释器直接调用。
"""
from __future__ import annotations

import sqlite3
import subprocess
import sys
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DB_FILE = ROOT / "chenguang.db"
PY = sys.executable

# V1 迁移链末端 revision，也是 V2 新增迁移的 down_revision
V1_HEAD_REVISION = "d858feccac09"

# 判断“是否存在业务数据”时检查的业务表
BUSINESS_TABLES: tuple[str, ...] = (
    "users",
    "roles",
    "permissions",
    "model_providers",
    "models",
    "prompts",
    "knowledge_bases",
    "tools",
    "agents",
)

# 情况 2（有存量数据但缺 alembic_version）升级前校验的一期（V1 末端）必要表
V1_REQUIRED_TABLES: tuple[str, ...] = (
    "users",
    "roles",
    "permissions",
    "user_roles",
    "role_permissions",
    "model_providers",
    "models",
    "prompts",
    "prompt_versions",
    "knowledge_bases",
    "documents",
    "segments",
    "tools",
    "agents",
    "agent_versions",
)

# 关键表必要列校验（缺失即视为旧库结构与 V1 末端偏差，中止升级并保留原库）
V1_REQUIRED_COLUMNS: dict[str, tuple[str, ...]] = {
    "users": (
        "id",
        "username",
        "email",
        "hashed_password",
        "is_active",
        "is_superuser",
        "last_login",
        "created_at",
        "updated_at",
    ),
    "roles": ("id", "code", "name", "description", "created_at", "updated_at"),
    "permissions": ("id", "code", "name", "description", "created_at", "updated_at"),
    "user_roles": ("user_id", "role_id"),
    "role_permissions": ("role_id", "permission_id"),
}


def log(msg: str) -> None:
    print(f"       {msg}", flush=True)


def run(*args: str, check: bool = True) -> subprocess.CompletedProcess:
    return subprocess.run([PY, *args], cwd=ROOT, check=check)


def table_exists(name: str) -> bool:
    if not DB_FILE.exists():
        return False
    conn = sqlite3.connect(DB_FILE)
    try:
        return (
            conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (name,)
            ).fetchone()
            is not None
        )
    finally:
        conn.close()


def has_business_data() -> bool:
    """判断库里是否已有业务数据（任一业务表存在记录即认为已初始化/有存量数据）。"""
    if not DB_FILE.exists():
        return False
    conn = sqlite3.connect(DB_FILE)
    try:
        existing_tables = {
            row[0]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            ).fetchall()
        }
        for table in BUSINESS_TABLES:
            if table not in existing_tables:
                continue
            count = conn.execute(f'SELECT COUNT(*) FROM "{table}"').fetchone()[0] or 0
            if count > 0:
                return True
        return False
    finally:
        conn.close()


def validate_v1_schema() -> list[str]:
    """校验存量库是否具备 V1 末端必要表与关键列，返回可读问题列表。

    缺失时调用方应输出中文错误并中止升级，保留原数据库不做静默重建。
    """
    errors: list[str] = []
    if not DB_FILE.exists():
        return ["数据库文件不存在"]
    conn = sqlite3.connect(DB_FILE)
    try:
        tables = {
            row[0]
            for row in conn.execute(
                "SELECT name FROM sqlite_master WHERE type='table'"
            ).fetchall()
        }
        for table in V1_REQUIRED_TABLES:
            if table not in tables:
                errors.append(f"缺少必要数据表：{table}")
        for table, required_columns in V1_REQUIRED_COLUMNS.items():
            if table not in tables:
                continue
            existing_columns = {
                row[1] for row in conn.execute(f'PRAGMA table_info("{table}")')
            }
            for column in required_columns:
                if column not in existing_columns:
                    errors.append(f"数据表 {table} 缺少必要列：{column}")
    finally:
        conn.close()
    return errors


def _backup_db_file() -> Path | None:
    """将当前数据库文件重命名为带时间戳的备份文件，返回备份路径。"""
    if not DB_FILE.exists():
        return None
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    backup = ROOT / f"chenguang.db.bak_{stamp}"
    try:
        DB_FILE.replace(backup)
        log(f"旧库已备份为 {backup.name}")
        return backup
    except OSError as exc:
        log(f"备份失败（{exc}），直接删除旧库")
        DB_FILE.unlink(missing_ok=True)
        return None


def build_fresh() -> None:
    """建立全新的库：ORM 建表 + V2 演示数据 + 标记迁移版本为 head"""
    log("创建数据表并写入演示数据 ...")
    run("init_data.py")
    run("-m", "alembic", "stamp", "head")
    log("数据库初始化完成")


def backup_and_remove_db() -> None:
    """备份并删除旧数据库文件，随后按全新环境重建。"""
    backup = _backup_db_file()
    if backup is None and DB_FILE.exists():
        DB_FILE.unlink(missing_ok=True)
    build_fresh()


def rebuild_from_backup() -> None:
    """迁移失败时备份旧库并重建"""
    _backup_db_file()
    build_fresh()


def run_rbac_upgrade() -> None:
    """执行 V2 RBAC 增量升级（幂等，受 system_meta.rbac_seed_version 闸门控制）。"""
    log("执行 V2 RBAC 数据增量升级 ...")
    run("init_data.py", "--rbac-upgrade")
    log("V2 RBAC 数据升级完成")


def main() -> int:
    # 情况 1：全新环境
    if not DB_FILE.exists():
        log("未发现数据库文件，开始初始化 ...")
        build_fresh()
        return 0

    # 情况 2：有库但缺迁移版本表（旧 init_data.py 的 create_all 不会写入该表）
    if not table_exists("alembic_version"):
        if not has_business_data():
            log("缺少迁移版本表且无业务数据，备份旧库后重新初始化 ...")
            backup_and_remove_db()
            return 0

        log("缺少迁移版本表但存在存量数据，按 V1→V2 路径升级 ...")
        schema_errors = validate_v1_schema()
        if schema_errors:
            log("存量库结构与一期（V1）末端不一致，已中止升级并保留原数据库（未做任何修改）：")
            for err in schema_errors:
                log(f"  - {err}")
            return 1
        stamp = run("-m", "alembic", "stamp", V1_HEAD_REVISION, check=False)
        if stamp.returncode != 0:
            log("数据库迁移基线标记失败，数据库处于不一致状态")
            rebuild_from_backup()
            return 0
        upgrade = run("-m", "alembic", "upgrade", "head", check=False)
        if upgrade.returncode != 0:
            log("迁移执行失败，数据库处于不一致状态")
            rebuild_from_backup()
            return 0
        run_rbac_upgrade()
        return 0

    # 情况 3：正常升级
    result = run("-m", "alembic", "upgrade", "head", check=False)
    if result.returncode == 0:
        log("数据库结构已是最新版本")
        run_rbac_upgrade()
        return 0

    # 情况 4：升级失败，说明库结构与迁移记录不一致
    log("迁移执行失败，数据库处于不一致状态")
    rebuild_from_backup()
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except subprocess.CalledProcessError as exc:
        print(f"[错误] 命令执行失败: {exc}", file=sys.stderr)
        sys.exit(1)
    except Exception as exc:  # noqa: BLE001
        print(f"[错误] 数据库初始化失败: {exc}", file=sys.stderr)
        sys.exit(1)
