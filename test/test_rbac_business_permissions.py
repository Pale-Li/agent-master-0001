"""业务模块（providers/models/prompts/knowledge-bases/tools/agents）权限行为测试。"""

from __future__ import annotations

import pytest

from test.rbac_test_utils import assert_api_success, assert_biz_error

FORBIDDEN_MSG = "无操作权限"


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def _operator_get_ok(env, path: str, *, params: dict | None = None):
    resp = await env.client.get(
        path, params=params, headers=env.operator_headers
    )
    body = assert_api_success(resp)
    return body["data"]


async def _operator_forbidden(env, method: str, path: str, **kwargs):
    headers = dict(env.operator_headers)
    if "headers" in kwargs:
        headers.update(kwargs.pop("headers"))
    resp = await env.client.request(
        method, path, headers=headers, **kwargs
    )
    return assert_biz_error(resp, 403, message_contains=FORBIDDEN_MSG)


async def test_operator_can_read_all_business_lists_and_details(demo_api_env):
    env = demo_api_env
    providers = await _operator_get_ok(env, "/api/v1/providers")
    assert providers["total"] > 0 and providers["items"]
    models = await _operator_get_ok(env, "/api/v1/models")
    assert models["total"] > 0 and models["items"]
    prompts = await _operator_get_ok(env, "/api/v1/prompts")
    assert prompts["total"] > 0 and prompts["items"]
    kbs = await _operator_get_ok(env, "/api/v1/knowledge-bases")
    assert kbs["total"] > 0 and kbs["items"]
    tools = await _operator_get_ok(env, "/api/v1/tools")
    assert tools["total"] > 0 and tools["items"]
    agents = await _operator_get_ok(env, "/api/v1/agents")
    assert agents["total"] > 0 and agents["items"]

    provider_id = providers["items"][0]["id"]
    model_id = models["items"][0]["id"]
    prompt_id = prompts["items"][0]["id"]
    kb_id = kbs["items"][0]["id"]
    tool_id = tools["items"][0]["id"]
    agent_id = agents["items"][0]["id"]

    assert (await _operator_get_ok(env, f"/api/v1/providers/{provider_id}"))["id"] == provider_id
    assert (await _operator_get_ok(env, f"/api/v1/models/{model_id}"))["id"] == model_id
    assert (await _operator_get_ok(env, f"/api/v1/prompts/{prompt_id}"))["id"] == prompt_id
    prompt_versions = await _operator_get_ok(env, f"/api/v1/prompts/{prompt_id}/versions")
    assert isinstance(prompt_versions, list) and prompt_versions

    kb = await _operator_get_ok(env, f"/api/v1/knowledge-bases/{kb_id}")
    assert kb["id"] == kb_id
    docs = await _operator_get_ok(env, f"/api/v1/knowledge-bases/{kb_id}/documents")
    assert docs["total"] > 0 and docs["items"]
    doc_id = docs["items"][0]["id"]
    doc_segments = await _operator_get_ok(
        env, f"/api/v1/knowledge-bases/{kb_id}/documents/{doc_id}/segments"
    )
    assert doc_segments["total"] > 0
    kb_segments = await _operator_get_ok(env, f"/api/v1/knowledge-bases/{kb_id}/segments")
    assert kb_segments["total"] > 0

    assert (await _operator_get_ok(env, f"/api/v1/tools/{tool_id}"))["id"] == tool_id
    assert (await _operator_get_ok(env, f"/api/v1/agents/{agent_id}"))["id"] == agent_id
    agent_versions = await _operator_get_ok(env, f"/api/v1/agents/{agent_id}/versions")
    assert isinstance(agent_versions, list) and agent_versions


async def test_operator_read_of_nonexistent_resource_is_business_error_not_auth(
    demo_api_env,
):
    env = demo_api_env
    cases = [
        ("/api/v1/providers/999999", 40002),
        ("/api/v1/models/999999", 41003),
        ("/api/v1/prompts/999999", 42001),
        ("/api/v1/knowledge-bases/999999", 43001),
        ("/api/v1/tools/999999", 44002),
        ("/api/v1/agents/999999", 45001),
    ]
    for path, expected_business_code in cases:
        resp = await env.client.get(path, headers=env.operator_headers)
        assert_biz_error(resp, expected_business_code)


async def test_admin_provider_and_model_crud_with_operator_forbidden(demo_api_env):
    env = demo_api_env
    resp = await env.client.post(
        "/api/v1/providers",
        json={
            "name": "TestProvider",
            "type": "openai",
            "endpoint": "https://example.com/v1",
            "api_key": "k",
        },
        headers=env.admin_headers,
    )
    provider = assert_api_success(resp)["data"]
    pid = provider["id"]
    assert provider["name"] == "TestProvider"

    assert (await _operator_get_ok(env, f"/api/v1/providers/{pid}"))["id"] == pid
    await _operator_forbidden(
        env, "PUT", f"/api/v1/providers/{pid}", json={"name": "hacked"}
    )
    await _operator_forbidden(env, "DELETE", f"/api/v1/providers/{pid}")
    await _operator_forbidden(env, "POST", f"/api/v1/providers/{pid}/test")

    test_resp = await env.client.post(
        f"/api/v1/providers/{pid}/test", headers=env.admin_headers
    )
    test_data = assert_api_success(test_resp)["data"]
    assert test_data["success"] is True

    upd = await env.client.put(
        f"/api/v1/providers/{pid}",
        json={"name": "TestProvider2", "description": "updated"},
        headers=env.admin_headers,
    )
    assert assert_api_success(upd)["data"]["name"] == "TestProvider2"

    model_resp = await env.client.post(
        "/api/v1/models",
        json={
            "name": "TestModel",
            "model_id": "test-model-id",
            "provider_id": pid,
        },
        headers=env.admin_headers,
    )
    model = assert_api_success(model_resp)["data"]
    mid = model["id"]
    assert model["provider_id"] == pid

    assert (await _operator_get_ok(env, f"/api/v1/models/{mid}"))["id"] == mid
    await _operator_forbidden(
        env, "PUT", f"/api/v1/models/{mid}", json={"name": "hacked"}
    )
    await _operator_forbidden(env, "DELETE", f"/api/v1/models/{mid}")

    model_upd = await env.client.put(
        f"/api/v1/models/{mid}",
        json={"name": "TestModel2", "capabilities": ["streaming"]},
        headers=env.admin_headers,
    )
    data = assert_api_success(model_upd)["data"]
    assert data["name"] == "TestModel2"
    assert data["capabilities"] == ["streaming"]

    assert_api_success(
        await env.client.delete(
            f"/api/v1/models/{mid}", headers=env.admin_headers
        )
    )
    assert_api_success(
        await env.client.delete(
            f"/api/v1/providers/{pid}", headers=env.admin_headers
        )
    )


async def test_admin_prompt_crud_publish_rollback_with_operator_forbidden(demo_api_env):
    env = demo_api_env
    resp = await env.client.post(
        "/api/v1/prompts",
        json={
            "name": "TestPrompt",
            "content": "Hello {{name}}",
            "description": "desc",
        },
        headers=env.admin_headers,
    )
    prompt = assert_api_success(resp)["data"]
    prompt_id = prompt["id"]

    assert (await _operator_get_ok(env, f"/api/v1/prompts/{prompt_id}"))["id"] == prompt_id
    assert (
        await _operator_get_ok(env, f"/api/v1/prompts/{prompt_id}/versions")
    ) == []

    await _operator_forbidden(env, "PUT", f"/api/v1/prompts/{prompt_id}", json={"name": "x"})
    await _operator_forbidden(
        env, "POST", f"/api/v1/prompts/{prompt_id}/publish", json={"changelog": "x"}
    )
    await _operator_forbidden(
        env, "POST", f"/api/v1/prompts/{prompt_id}/rollback", json={"version_id": 1}
    )
    await _operator_forbidden(env, "DELETE", f"/api/v1/prompts/{prompt_id}")

    upd = await env.client.put(
        f"/api/v1/prompts/{prompt_id}",
        json={"name": "TestPrompt2", "content": "Hello v2"},
        headers=env.admin_headers,
    )
    assert assert_api_success(upd)["data"]["name"] == "TestPrompt2"

    pub = await env.client.post(
        f"/api/v1/prompts/{prompt_id}/publish",
        json={"changelog": "second"},
        headers=env.admin_headers,
    )
    pub_data = assert_api_success(pub)["data"]
    assert pub_data["status"] == "published"
    assert pub_data["version"] == "v0.2"

    versions = await _operator_get_ok(env, f"/api/v1/prompts/{prompt_id}/versions")
    assert len(versions) == 1
    version_id = versions[0]["id"]

    # 修改内容后再回滚到已发布版本
    assert_api_success(
        await env.client.put(
            f"/api/v1/prompts/{prompt_id}",
            json={"content": "modified content"},
            headers=env.admin_headers,
        )
    )
    rollback = await env.client.post(
        f"/api/v1/prompts/{prompt_id}/rollback",
        json={"version_id": version_id},
        headers=env.admin_headers,
    )
    rb_data = assert_api_success(rollback)["data"]
    assert rb_data["content"] == "Hello v2"

    assert_api_success(
        await env.client.delete(
            f"/api/v1/prompts/{prompt_id}", headers=env.admin_headers
        )
    )


async def test_admin_knowledge_base_crud_and_operator_forbidden(demo_api_env):
    env = demo_api_env
    resp = await env.client.post(
        "/api/v1/knowledge-bases",
        json={"name": "TestKB", "description": "desc"},
        headers=env.admin_headers,
    )
    kb = assert_api_success(resp)["data"]
    kb_id = kb["id"]

    assert (await _operator_get_ok(env, f"/api/v1/knowledge-bases/{kb_id}"))["id"] == kb_id
    await _operator_forbidden(env, "PUT", f"/api/v1/knowledge-bases/{kb_id}", json={"name": "x"})
    await _operator_forbidden(
        env, "PUT", f"/api/v1/knowledge-bases/{kb_id}/config", json={"top_k": 3}
    )
    await _operator_forbidden(
        env, "POST", f"/api/v1/knowledge-bases/{kb_id}/retrieval-test", json={"query": "x"}
    )
    await _operator_forbidden(env, "DELETE", f"/api/v1/knowledge-bases/{kb_id}")
    await _operator_forbidden(
        env,
        "POST",
        f"/api/v1/knowledge-bases/{kb_id}/documents",
        files={"file": ("a.txt", b"hello", "text/plain")},
    )
    await _operator_forbidden(
        env, "POST", f"/api/v1/knowledge-bases/{kb_id}/documents/1/retry"
    )

    upd = await env.client.put(
        f"/api/v1/knowledge-bases/{kb_id}",
        json={"name": "TestKB2"},
        headers=env.admin_headers,
    )
    assert assert_api_success(upd)["data"]["name"] == "TestKB2"

    cfg = await env.client.put(
        f"/api/v1/knowledge-bases/{kb_id}/config",
        json={"chunk_size": 300, "top_k": 4},
        headers=env.admin_headers,
    )
    cfg_data = assert_api_success(cfg)["data"]
    assert cfg_data["chunk_size"] == 300 and cfg_data["top_k"] == 4

    # 检索测试接口当前一期实现为占位（返回 None），这里只验证权限放行与非 401/403
    retrieval = await env.client.post(
        f"/api/v1/knowledge-bases/{kb_id}/retrieval-test",
        json={"query": "hello"},
        headers=env.admin_headers,
    )
    assert_api_success(retrieval)

    # 使用演示知识库中的文档/分段验证编辑与删除权限
    kbs = await _operator_get_ok(env, "/api/v1/knowledge-bases")
    seeded_kb_id = next(k["id"] for k in kbs["items"] if k["id"] != kb_id)
    docs = await _operator_get_ok(
        env, f"/api/v1/knowledge-bases/{seeded_kb_id}/documents"
    )
    doc_id = docs["items"][0]["id"]
    segs = await _operator_get_ok(
        env, f"/api/v1/knowledge-bases/{seeded_kb_id}/segments"
    )
    seg_id = segs["items"][0]["id"]

    await _operator_forbidden(
        env,
        "PUT",
        f"/api/v1/knowledge-bases/{seeded_kb_id}/segments/{seg_id}",
        json={"content": "hacked"},
    )
    await _operator_forbidden(
        env,
        "DELETE",
        f"/api/v1/knowledge-bases/{seeded_kb_id}/segments/{seg_id}",
    )
    await _operator_forbidden(
        env,
        "DELETE",
        f"/api/v1/knowledge-bases/{seeded_kb_id}/documents/{doc_id}",
    )

    seg_upd = await env.client.put(
        f"/api/v1/knowledge-bases/{seeded_kb_id}/segments/{seg_id}",
        json={"content": "admin updated"},
        headers=env.admin_headers,
    )
    assert assert_api_success(seg_upd)["data"]["content"] == "admin updated"

    assert_api_success(
        await env.client.delete(
            f"/api/v1/knowledge-bases/{seeded_kb_id}/segments/{seg_id}",
            headers=env.admin_headers,
        )
    )
    assert_api_success(
        await env.client.delete(
            f"/api/v1/knowledge-bases/{kb_id}", headers=env.admin_headers
        )
    )


async def test_admin_tool_crud_and_operator_forbidden(demo_api_env):
    env = demo_api_env
    resp = await env.client.post(
        "/api/v1/tools",
        json={"name": "TestTool", "type": "builtin", "config": {"k": "v"}},
        headers=env.admin_headers,
    )
    tool = assert_api_success(resp)["data"]
    tool_id = tool["id"]

    assert (await _operator_get_ok(env, f"/api/v1/tools/{tool_id}"))["id"] == tool_id
    await _operator_forbidden(env, "PUT", f"/api/v1/tools/{tool_id}", json={"name": "x"})
    await _operator_forbidden(env, "POST", f"/api/v1/tools/{tool_id}/enable")
    await _operator_forbidden(env, "POST", f"/api/v1/tools/{tool_id}/disable")
    await _operator_forbidden(
        env, "POST", f"/api/v1/tools/{tool_id}/test", json={"input": {}}
    )
    await _operator_forbidden(env, "DELETE", f"/api/v1/tools/{tool_id}")

    upd = await env.client.put(
        f"/api/v1/tools/{tool_id}",
        json={"name": "TestTool2", "description": "updated"},
        headers=env.admin_headers,
    )
    assert assert_api_success(upd)["data"]["name"] == "TestTool2"

    enabled = await env.client.post(
        f"/api/v1/tools/{tool_id}/enable", headers=env.admin_headers
    )
    assert assert_api_success(enabled)["data"]["status"] == "enabled"

    disabled = await env.client.post(
        f"/api/v1/tools/{tool_id}/disable", headers=env.admin_headers
    )
    assert assert_api_success(disabled)["data"]["status"] == "disabled"

    tested = await env.client.post(
        f"/api/v1/tools/{tool_id}/test",
        json={"input": {"x": 1}},
        headers=env.admin_headers,
    )
    test_data = assert_api_success(tested)["data"]
    assert test_data["success"] is True

    assert_api_success(
        await env.client.delete(
            f"/api/v1/tools/{tool_id}", headers=env.admin_headers
        )
    )


async def test_admin_agent_crud_lifecycle_and_operator_forbidden(demo_api_env):
    env = demo_api_env
    resp = await env.client.post(
        "/api/v1/agents",
        json={"name": "TestAgent", "type": "conversation", "config": {}},
        headers=env.admin_headers,
    )
    agent = assert_api_success(resp)["data"]
    agent_id = agent["id"]
    assert agent["status"] == "draft"

    assert (await _operator_get_ok(env, f"/api/v1/agents/{agent_id}"))["id"] == agent_id
    await _operator_forbidden(env, "PUT", f"/api/v1/agents/{agent_id}", json={"name": "x"})
    await _operator_forbidden(
        env, "POST", f"/api/v1/agents/{agent_id}/start"
    )
    await _operator_forbidden(env, "POST", f"/api/v1/agents/{agent_id}/stop")
    await _operator_forbidden(
        env,
        "POST",
        f"/api/v1/agents/{agent_id}/publish",
        json={"changelog": "x"},
    )
    await _operator_forbidden(
        env,
        "POST",
        f"/api/v1/agents/{agent_id}/rollback",
        json={"version_id": 1},
    )
    await _operator_forbidden(env, "DELETE", f"/api/v1/agents/{agent_id}")

    upd = await env.client.put(
        f"/api/v1/agents/{agent_id}",
        json={"name": "TestAgent2", "description": "updated"},
        headers=env.admin_headers,
    )
    assert assert_api_success(upd)["data"]["name"] == "TestAgent2"

    started = await env.client.post(
        f"/api/v1/agents/{agent_id}/start", headers=env.admin_headers
    )
    assert assert_api_success(started)["data"]["status"] == "active"

    published = await env.client.post(
        f"/api/v1/agents/{agent_id}/publish",
        json={"changelog": "v0.2"},
        headers=env.admin_headers,
    )
    pub_data = assert_api_success(published)["data"]
    assert pub_data["version"] == "v0.2"

    versions = await _operator_get_ok(env, f"/api/v1/agents/{agent_id}/versions")
    assert len(versions) == 1
    version_id = versions[0]["id"]

    rollback = await env.client.post(
        f"/api/v1/agents/{agent_id}/rollback",
        json={"version_id": version_id},
        headers=env.admin_headers,
    )
    assert assert_api_success(rollback)["data"]["version"] == "v0.2"

    # 发布后 Agent 会重置为 inactive，这里再次启动后验证停止操作
    started_again = await env.client.post(
        f"/api/v1/agents/{agent_id}/start", headers=env.admin_headers
    )
    assert assert_api_success(started_again)["data"]["status"] == "active"

    stopped = await env.client.post(
        f"/api/v1/agents/{agent_id}/stop", headers=env.admin_headers
    )
    assert assert_api_success(stopped)["data"]["status"] == "inactive"

    assert_api_success(
        await env.client.delete(
            f"/api/v1/agents/{agent_id}", headers=env.admin_headers
        )
    )
