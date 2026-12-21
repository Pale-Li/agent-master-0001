from src.utils.password_utils import hash_password, is_password_too_long, verify_password

import pytest


def test_hash_password():
    plain_password = "123456"
    # 即使同一个字符串，每次加密都不一样，防止彩虹表攻击
    # 以前 md5 会被彩虹表攻击； 字符串一样。md5 摘要后的结果也一样
    hashed_password = hash_password(plain_password)
    print(f"加密后的密码: {hashed_password}")
    assert hashed_password is not None


def test_verify_password():
    plain_password = "123456"
    hashed_password = hash_password(plain_password)


    assert verify_password(plain_password, hashed_password) is True


def test_verify_password_returns_false_for_overlong_input():
    """bcrypt 5.x 对 >72 字节输入抛 ValueError，校验函数应安全返回 False。"""
    hashed_password = hash_password("123456")
    assert verify_password("汉" * 25, hashed_password) is False


def test_hash_password_rejects_overlong_password():
    """超过 bcrypt 72 字节上限时哈希函数抛出可读 ValueError 而非未处理异常。"""
    with pytest.raises(ValueError, match="72"):
        hash_password("汉" * 25)


def test_password_tools_handle_unencodable_surrogate():
    """含孤立代理项等无法 UTF-8 编码的密码不应引发未处理 UnicodeEncodeError。"""
    assert is_password_too_long("\ud800abc") is True
    hashed_password = hash_password("123456")
    assert verify_password("\ud800abc", hashed_password) is False
    with pytest.raises(ValueError, match="非法字符"):
        hash_password("\ud800abc")