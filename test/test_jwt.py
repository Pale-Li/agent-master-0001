from src.utils.jwt_utils import encode_jwt, verify_jwt

import pytest


def test_encode_jwt():
    payload = {"id": 123, "username": "leifengyang"}
    token = encode_jwt(payload)
    print(f"token: {token}")
    assert token is not None

def test_verify_jwt():
    payload = {"sub": "123", "username": "leifengyang"}
    token = encode_jwt(payload)
    payload2 = verify_jwt(token)
    print(f"payload: {payload2}")
    assert payload2 is not None
    assert payload2["sub"] == "123"
    assert payload2["username"] == "leifengyang"

def test_my_token():
    # V2 起 JWT 密钥可配置，原硬编码密钥签发的静态 token 已失效；
    # 改为基于 encode_jwt 构造等价载荷（V2 规范要求 sub 为用户 ID 字符串），保留既有断言意图。
    payload = {"sub": "2", "username": "leifengyang", "email": "lfy@example.com"}
    token = encode_jwt(payload)
    payload2 = verify_jwt(token)
    print(f"payload: {payload2}")
    assert payload2 is not None
    assert payload2["sub"] == "2"
    assert payload2["username"] == "leifengyang"
    assert payload2["email"] == "lfy@example.com"

