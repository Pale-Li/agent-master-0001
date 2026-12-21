"""SQLite 外键级联测试（PRAGMA foreign_keys=ON 下的 ON DELETE CASCADE / SET NULL）。"""

from __future__ import annotations

from sqlalchemy import func, select, text

from src.modules.agent.model import Agent, AgentVersion
from src.modules.knowledge.model import Document, KnowledgeBase, Segment
from src.modules.model.model import LLMModel
from src.modules.permission.model import Permission
from src.modules.prompt.model import Prompt, PromptVersion
from src.modules.provider.model import ModelProvider
from src.modules.role.model import Role, role_permissions, user_roles
from src.modules.user.model import User


async def _count(db, stmt) -> int:
    return int(await db.scalar(stmt) or 0)


async def test_sqlite_foreign_keys_enabled(isolated_db):
    async with isolated_db.engine.connect() as conn:
        assert await conn.scalar(text("PRAGMA foreign_keys")) == 1


async def test_delete_role_cascades_user_roles_and_role_permissions(isolated_db):
    async with isolated_db.session_factory() as db:
        perm = Permission(code="cascade:list", name="级联权限")
        role = Role(code="cascade_role", name="级联角色")
        role.permissions = [perm]
        user = User(
            username="cascade_user",
            email="cascade_user@example.com",
            hashed_password="x",
        )
        user.roles = [role]
        db.add_all([perm, role, user])
        await db.commit()
        role_id, user_id, perm_id = role.id, user.id, perm.id

    async with isolated_db.session_factory() as db:
        assert await _count(
            db,
            select(func.count())
            .select_from(user_roles)
            .where(user_roles.c.role_id == role_id),
        ) == 1
        assert await _count(
            db,
            select(func.count())
            .select_from(role_permissions)
            .where(role_permissions.c.role_id == role_id),
        ) == 1

    async with isolated_db.engine.begin() as conn:
        await conn.execute(text("DELETE FROM roles WHERE id = :rid"), {"rid": role_id})

    async with isolated_db.session_factory() as db:
        assert await db.get(Role, role_id) is None
        assert await _count(
            db,
            select(func.count())
            .select_from(user_roles)
            .where(user_roles.c.role_id == role_id),
        ) == 0
        assert await _count(
            db,
            select(func.count())
            .select_from(role_permissions)
            .where(role_permissions.c.role_id == role_id),
        ) == 0
        # 用户与权限保留
        assert await db.get(User, user_id) is not None
        assert await db.get(Permission, perm_id) is not None


async def test_delete_permission_cascades_role_permissions(isolated_db):
    async with isolated_db.session_factory() as db:
        perm = Permission(code="cascade2:list", name="级联权限2")
        role = Role(code="cascade_role2", name="级联角色2")
        role.permissions = [perm]
        user = User(
            username="cascade_user2",
            email="cascade_user2@example.com",
            hashed_password="x",
        )
        user.roles = [role]
        db.add_all([perm, role, user])
        await db.commit()
        role_id, user_id, perm_id = role.id, user.id, perm.id

    async with isolated_db.engine.begin() as conn:
        await conn.execute(
            text("DELETE FROM permissions WHERE id = :pid"), {"pid": perm_id}
        )

    async with isolated_db.session_factory() as db:
        assert await db.get(Permission, perm_id) is None
        assert await _count(
            db,
            select(func.count())
            .select_from(role_permissions)
            .where(role_permissions.c.permission_id == perm_id),
        ) == 0
        # 角色与用户角色关系保留
        assert await db.get(Role, role_id) is not None
        assert await _count(
            db,
            select(func.count())
            .select_from(user_roles)
            .where(user_roles.c.user_id == user_id),
        ) == 1


async def test_delete_user_cascades_user_roles(isolated_db):
    async with isolated_db.session_factory() as db:
        role = Role(code="cascade_role3", name="级联角色3")
        user = User(
            username="cascade_user3",
            email="cascade_user3@example.com",
            hashed_password="x",
        )
        user.roles = [role]
        db.add_all([role, user])
        await db.commit()
        role_id, user_id = role.id, user.id

    async with isolated_db.engine.begin() as conn:
        await conn.execute(text("DELETE FROM users WHERE id = :uid"), {"uid": user_id})

    async with isolated_db.session_factory() as db:
        assert await db.get(User, user_id) is None
        assert await _count(
            db,
            select(func.count())
            .select_from(user_roles)
            .where(user_roles.c.user_id == user_id),
        ) == 0
        assert await db.get(Role, role_id) is not None


async def test_business_fk_cascades_and_set_null(isolated_db):
    async with isolated_db.session_factory() as db:
        # 1) 供应商 -> 模型 (CASCADE)
        provider = ModelProvider(
            name="p1", type="openai", status="connected", endpoint="https://e"
        )
        db.add(provider)
        await db.flush()
        model = LLMModel(
            name="m1", model_id="cascade-model-1", provider_id=provider.id
        )
        db.add(model)
        await db.flush()

        # 2) 模型 -> Agent (SET NULL)
        provider2 = ModelProvider(
            name="p2", type="openai", status="connected", endpoint="https://e2"
        )
        db.add(provider2)
        await db.flush()
        model2 = LLMModel(
            name="m2", model_id="cascade-model-2", provider_id=provider2.id
        )
        db.add(model2)
        await db.flush()
        agent_with_model = Agent(
            name="a-model", type="conversation", model_id=model2.id
        )
        db.add(agent_with_model)
        await db.flush()

        # 3) Prompt -> PromptVersion (CASCADE)
        prompt = Prompt(name="cascade-prompt", content="hi")
        db.add(prompt)
        await db.flush()
        db.add(
            PromptVersion(
                prompt_id=prompt.id, version="v1.0", content="hi", is_current=True
            )
        )

        # 4) Agent -> AgentVersion (CASCADE)
        agent = Agent(name="cascade-agent", type="conversation")
        db.add(agent)
        await db.flush()
        db.add(
            AgentVersion(
                agent_id=agent.id, version="v0.1", config={}, is_current=True
            )
        )

        # 5) 知识库 -> 文档 -> 分段 (CASCADE)
        kb1 = KnowledgeBase(name="cascade-kb-1")
        kb2 = KnowledgeBase(name="cascade-kb-2")
        db.add_all([kb1, kb2])
        await db.flush()
        doc1 = Document(
            knowledge_base_id=kb1.id, file_name="d1.txt", file_type="txt"
        )
        doc2 = Document(
            knowledge_base_id=kb2.id, file_name="d2.txt", file_type="txt"
        )
        db.add_all([doc1, doc2])
        await db.flush()
        seg1 = Segment(
            knowledge_base_id=kb1.id,
            document_id=doc1.id,
            position=1,
            content="seg1",
        )
        seg2 = Segment(
            knowledge_base_id=kb2.id,
            document_id=doc2.id,
            position=1,
            content="seg2",
        )
        db.add_all([seg1, seg2])
        await db.commit()

        ids = {
            "provider": provider.id,
            "model": model.id,
            "provider2": provider2.id,
            "model2": model2.id,
            "agent_with_model": agent_with_model.id,
            "prompt": prompt.id,
            "agent": agent.id,
            "kb1": kb1.id,
            "kb2": kb2.id,
            "doc1": doc1.id,
            "doc2": doc2.id,
            "seg1": seg1.id,
            "seg2": seg2.id,
        }

    # 删除供应商 -> 关联模型级联删除
    async with isolated_db.engine.begin() as conn:
        await conn.execute(
            text("DELETE FROM model_providers WHERE id = :id"),
            {"id": ids["provider"]},
        )
    async with isolated_db.session_factory() as db:
        assert await db.get(LLMModel, ids["model"]) is None

    # 删除模型 -> Agent.model_id 置空
    async with isolated_db.engine.begin() as conn:
        await conn.execute(
            text("DELETE FROM models WHERE id = :id"), {"id": ids["model2"]}
        )
    async with isolated_db.session_factory() as db:
        agent = await db.get(Agent, ids["agent_with_model"])
        assert agent is not None
        assert agent.model_id is None

    # 删除 Prompt -> PromptVersion 级联删除
    async with isolated_db.engine.begin() as conn:
        await conn.execute(
            text("DELETE FROM prompts WHERE id = :id"), {"id": ids["prompt"]}
        )
        await conn.execute(
            text("DELETE FROM agents WHERE id = :id"), {"id": ids["agent"]}
        )
    async with isolated_db.session_factory() as db:
        assert await _count(
            db,
            select(func.count())
            .select_from(PromptVersion)
            .where(PromptVersion.prompt_id == ids["prompt"]),
        ) == 0
        assert await _count(
            db,
            select(func.count())
            .select_from(AgentVersion)
            .where(AgentVersion.agent_id == ids["agent"]),
        ) == 0

    # 删除文档 -> 该文档分段级联删除，知识库保留
    async with isolated_db.engine.begin() as conn:
        await conn.execute(
            text("DELETE FROM documents WHERE id = :id"), {"id": ids["doc1"]}
        )
    async with isolated_db.session_factory() as db:
        assert await db.get(Segment, ids["seg1"]) is None
        assert await db.get(Document, ids["doc1"]) is None
        assert await db.get(KnowledgeBase, ids["kb1"]) is not None

    # 删除知识库 -> 文档与分段级联删除
    async with isolated_db.engine.begin() as conn:
        await conn.execute(
            text("DELETE FROM knowledge_bases WHERE id = :id"), {"id": ids["kb2"]}
        )
    async with isolated_db.session_factory() as db:
        assert await db.get(Document, ids["doc2"]) is None
        assert await db.get(Segment, ids["seg2"]) is None
        assert await db.get(KnowledgeBase, ids["kb2"]) is None
