"""密码哈希与校验工具（bcrypt）。

bcrypt 5.x 对超过 72 字节的输入会直接抛出 ``ValueError``。本模块统一在
工具层与业务层做好边界保护：校验函数遇到超长/异常输入时安全返回
``False``，哈希函数在超限时抛出可读的 ``ValueError``，避免接口出现 500。
"""

import bcrypt

# bcrypt 算法对明文密码 UTF-8 编码的最大字节数限制
MAX_PASSWORD_BYTES = 72


def is_password_too_long(plain_password: str) -> bool:
    """判断密码是否超出 bcrypt 的 72 字节上限或包含无法 UTF-8 编码的字符。"""
    try:
        return len(plain_password.encode("utf-8")) > MAX_PASSWORD_BYTES
    except UnicodeEncodeError:
        # 孤立代理项等无法编码的字符同样视为不可用密码（上层返回 400 而非 500）
        return True


# 对密码进行哈希加密
def hash_password(plain_password: str) -> str:
    """明文密码 → bcrypt 哈希。

    Raises:
        ValueError: 密码包含无法编码的非法字符，或 UTF-8 编码后超过 72 字节。
    """
    try:
        encoded = plain_password.encode("utf-8")
    except UnicodeEncodeError as exc:
        raise ValueError("密码包含无法编码的非法字符") from exc
    if len(encoded) > MAX_PASSWORD_BYTES:
        raise ValueError("密码长度不能超过 72 个字节（约 24 个汉字）")
    return bcrypt.hashpw(
        encoded,
        bcrypt.gensalt(),  # 生成盐值
    ).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """校验明文密码是否匹配哈希；超长或格式异常输入安全返回 ``False``。"""
    try:
        if is_password_too_long(plain_password):
            return False
        return bcrypt.checkpw(
            plain_password.encode("utf-8"),
            hashed_password.encode("utf-8"),
        )
    except (ValueError, TypeError):
        return False
