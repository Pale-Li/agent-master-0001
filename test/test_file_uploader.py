# test_file_uploader.py MinIO Python SDK example
import os
import socket

import pytest
from minio import Minio

# 测试凭据、服务地址与源文件均从环境变量读取，禁止在源码中硬编码密钥
MINIO_ENDPOINT = os.getenv("MINIO_TEST_ENDPOINT", "localhost:9000")
MINIO_ACCESS_KEY = os.getenv("MINIO_TEST_ACCESS_KEY")
MINIO_SECRET_KEY = os.getenv("MINIO_TEST_SECRET_KEY")
SOURCE_FILE = os.getenv("MINIO_TEST_SOURCE_FILE")
BUCKET_NAME = os.getenv("MINIO_TEST_BUCKET", "python-test-bucket")


def _tcp_available(host: str, port: int, timeout: float = 0.5) -> bool:
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def test_upload():
    if not MINIO_ACCESS_KEY or not MINIO_SECRET_KEY:
        pytest.skip(
            "未配置 MinIO 测试凭据环境变量（MINIO_TEST_ACCESS_KEY / MINIO_TEST_SECRET_KEY），跳过上传示例测试"
        )
    if not SOURCE_FILE or not os.path.exists(SOURCE_FILE):
        pytest.skip("未配置或不存在 MINIO_TEST_SOURCE_FILE，跳过上传示例测试")
    host, _, port_text = MINIO_ENDPOINT.partition(":")
    port = int(port_text) if port_text.isdigit() else 9000
    if not _tcp_available(host or "localhost", port):
        pytest.skip(f"MinIO 服务未启动（{MINIO_ENDPOINT}），跳过上传示例测试")
    upload()


def upload():
    # Create a client with the MinIO server, its access key and secret key.
    assert MINIO_ACCESS_KEY and MINIO_SECRET_KEY and SOURCE_FILE
    client = Minio(
        MINIO_ENDPOINT,
        access_key=MINIO_ACCESS_KEY,
        secret_key=MINIO_SECRET_KEY,
        secure=False,
    )

    # The destination bucket and filename on the MinIO server
    destination_file = "aaa-test.png"

    # Make the bucket if it doesn't exist.
    found = client.bucket_exists(BUCKET_NAME)
    if not found:
        client.make_bucket(BUCKET_NAME)
        print("Created bucket", BUCKET_NAME)
    else:
        print("Bucket", BUCKET_NAME, "already exists")

    # Upload the file, renaming it in the process
    client.fput_object(
        BUCKET_NAME, destination_file, SOURCE_FILE,
    )
    print(
        SOURCE_FILE, "successfully uploaded as object",
        destination_file, "to bucket", BUCKET_NAME,
    )
