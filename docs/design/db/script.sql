-- ============================================================================
-- 辰光 Agent 平台数据库建库/建表脚本（MySQL 8.0）
-- 文件：docs/design/db/script.sql
-- 需求依据：docs/prd/PROJECT_SPEC_V2.md、docs/design/plans/*.md
-- 说明：
--   1. 生产/上线目标数据库为 MySQL 8.0（InnoDB + utf8mb4）；当前开发阶段本地
--      使用 SQLite（chenguang.db），由 SQLAlchemy ORM 与 Alembic 迁移维护同构表结构。
--   2. 本脚本为全量 V2 结构（含 users.token_version 与 system_meta）。
--   3. 本脚本仅用于空库首次建表（全量 V2 结构）；脚本内含前置检查，
--      若 chenguang 库中已存在任何表（如 V1 存量库或已初始化库）会立即报错中止，
--      不会覆盖或修改存量库。存量库结构升级请使用项目 Alembic 迁移与 bootstrap_db.py。
--   4. 如需重建，请先备份并手动执行：DROP DATABASE IF EXISTS `chenguang`;
--   5. 初始化数据请随后执行同目录 init_data.sql。
-- ============================================================================

SET NAMES utf8mb4;
SET @OLD_FOREIGN_KEY_CHECKS = @@FOREIGN_KEY_CHECKS;
SET FOREIGN_KEY_CHECKS = 0;

CREATE DATABASE IF NOT EXISTS `chenguang`
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_0900_ai_ci;

-- 空库安全闸门：目标库中若已存在任何表则立即报错中止，避免误改存量库
SET @cg_existing_tables := (
  SELECT COUNT(*) FROM information_schema.TABLES
  WHERE TABLE_SCHEMA = 'chenguang'
);
SET @cg_guard_sql := IF(
  @cg_existing_tables = 0,
  'SELECT 1',
  'SELECT * FROM `__chenguang_script_requires_empty_database__`'
);
PREPARE cg_guard_stmt FROM @cg_guard_sql;
EXECUTE cg_guard_stmt;
DEALLOCATE PREPARE cg_guard_stmt;

USE `chenguang`;

-- ----------------------------
-- Table: users (用户表)
-- ----------------------------
CREATE TABLE IF NOT EXISTS `users` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '用户ID，主键自增',
  `username` VARCHAR(50) NOT NULL COMMENT '用户名，全局唯一',
  `email` VARCHAR(100) NOT NULL COMMENT '邮箱，全局唯一',
  `hashed_password` VARCHAR(255) NOT NULL COMMENT 'bcrypt 密码哈希',
  `is_active` TINYINT(1) NOT NULL DEFAULT 1 COMMENT '是否启用：1 启用，0 禁用',
  `is_superuser` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否超级管理员：1 是，0 否',
  `last_login` DATETIME COMMENT '最后登录时间',
  `token_version` INT NOT NULL DEFAULT 0 COMMENT 'V2 凭据版本，改密时 +1',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_users_username` (`username`),
  UNIQUE KEY `uk_users_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='用户表';

-- ----------------------------
-- Table: roles (角色表)
-- ----------------------------
CREATE TABLE IF NOT EXISTS `roles` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '角色ID，主键自增',
  `code` VARCHAR(100) NOT NULL COMMENT '角色编码，全局唯一且不可修改',
  `name` VARCHAR(100) NOT NULL COMMENT '角色名称',
  `description` VARCHAR(200) COMMENT '角色描述',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_roles_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='角色表';

-- ----------------------------
-- Table: permissions (权限表)
-- ----------------------------
CREATE TABLE IF NOT EXISTS `permissions` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '权限ID，主键自增',
  `code` VARCHAR(100) NOT NULL COMMENT '权限编码（资源:操作），全局唯一且不可修改',
  `name` VARCHAR(100) NOT NULL COMMENT '权限名称',
  `description` VARCHAR(200) COMMENT '权限描述',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_permissions_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='权限表';

-- ----------------------------
-- Table: user_roles (用户-角色关联表)
-- ----------------------------
CREATE TABLE IF NOT EXISTS `user_roles` (
  `user_id` BIGINT NOT NULL COMMENT '用户ID',
  `role_id` BIGINT NOT NULL COMMENT '角色ID',
  PRIMARY KEY (`user_id`, `role_id`),
  CONSTRAINT `fk_user_roles_user` FOREIGN KEY (`user_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_user_roles_role` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='用户-角色关联表';

-- ----------------------------
-- Table: role_permissions (角色-权限关联表)
-- ----------------------------
CREATE TABLE IF NOT EXISTS `role_permissions` (
  `role_id` BIGINT NOT NULL COMMENT '角色ID',
  `permission_id` BIGINT NOT NULL COMMENT '权限ID',
  PRIMARY KEY (`role_id`, `permission_id`),
  CONSTRAINT `fk_role_permissions_role` FOREIGN KEY (`role_id`) REFERENCES `roles` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_role_permissions_permission` FOREIGN KEY (`permission_id`) REFERENCES `permissions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='角色-权限关联表';

-- ----------------------------
-- Table: system_meta (平台级键值元数据表（V2 新增）)
-- ----------------------------
CREATE TABLE IF NOT EXISTS `system_meta` (
  `key` VARCHAR(100) NOT NULL COMMENT '元数据键，如 rbac_seed_version',
  `value` VARCHAR(500) NOT NULL COMMENT '元数据值，如 2',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='平台级键值元数据表（V2 新增）';

-- ----------------------------
-- Table: model_providers (模型供应商表)
-- ----------------------------
CREATE TABLE IF NOT EXISTS `model_providers` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '供应商ID，主键自增',
  `name` VARCHAR(100) NOT NULL COMMENT '供应商名称',
  `type` VARCHAR(50) NOT NULL COMMENT '供应商类型：openai/anthropic/aliyun/azure/local/custom',
  `status` VARCHAR(50) NOT NULL DEFAULT 'disconnected' COMMENT '连接状态：connected/disconnected/error',
  `endpoint` VARCHAR(500) NOT NULL COMMENT 'API 端点地址',
  `api_key` TEXT COMMENT 'API 密钥（应用层加密存储，不返回前端）',
  `description` VARCHAR(500) COMMENT '供应商描述',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='模型供应商表';

-- ----------------------------
-- Table: models (大语言模型表)
-- ----------------------------
CREATE TABLE IF NOT EXISTS `models` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '模型ID，主键自增',
  `name` VARCHAR(100) NOT NULL COMMENT '模型显示名称',
  `model_id` VARCHAR(100) NOT NULL COMMENT '模型标识符，全局唯一',
  `provider_id` BIGINT NOT NULL COMMENT '所属供应商ID',
  `capabilities` VARCHAR(500) COMMENT '能力标签，逗号分隔：function_call,vision,streaming',
  `context_length` INT NOT NULL DEFAULT 4096 COMMENT '上下文窗口大小',
  `status` VARCHAR(50) NOT NULL DEFAULT 'available' COMMENT '状态：available/unavailable/rate_limited',
  `input_price` DECIMAL(10,6) NOT NULL DEFAULT 0 COMMENT '输入价格（每 1K tokens）',
  `output_price` DECIMAL(10,6) NOT NULL DEFAULT 0 COMMENT '输出价格（每 1K tokens）',
  `currency` VARCHAR(10) NOT NULL DEFAULT 'USD' COMMENT '货币单位',
  `is_default` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否默认模型：1 是，0 否',
  `description` TEXT COMMENT '模型描述',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_models_model_id` (`model_id`),
  CONSTRAINT `fk_models_provider` FOREIGN KEY (`provider_id`) REFERENCES `model_providers` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='大语言模型表';

-- ----------------------------
-- Table: prompts (Prompt 模板表)
-- ----------------------------
CREATE TABLE IF NOT EXISTS `prompts` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT 'Prompt ID，主键自增',
  `name` VARCHAR(200) NOT NULL COMMENT 'Prompt 名称',
  `description` VARCHAR(500) COMMENT '描述',
  `category` VARCHAR(50) NOT NULL DEFAULT 'general' COMMENT '分类',
  `tags` JSON COMMENT '标签数组（JSON）',
  `content` TEXT NOT NULL COMMENT 'Prompt 正文内容',
  `variables` JSON COMMENT '变量定义数组（JSON）',
  `version` VARCHAR(50) NOT NULL DEFAULT 'v0.1' COMMENT '当前版本号',
  `status` VARCHAR(50) NOT NULL DEFAULT 'draft' COMMENT '状态：draft/published',
  `created_by` VARCHAR(100) COMMENT '创建者',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='Prompt 模板表';

-- ----------------------------
-- Table: prompt_versions (Prompt 版本快照表)
-- ----------------------------
CREATE TABLE IF NOT EXISTS `prompt_versions` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '版本ID，主键自增',
  `prompt_id` BIGINT NOT NULL COMMENT '所属 Prompt ID',
  `version` VARCHAR(50) NOT NULL COMMENT '版本号',
  `content` TEXT NOT NULL COMMENT '该版本内容快照',
  `changelog` VARCHAR(500) COMMENT '变更说明',
  `is_current` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否当前版本：1 是，0 否',
  `published_by` VARCHAR(100) COMMENT '发布者',
  `published_at` DATETIME COMMENT '发布时间',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_prompt_versions_prompt` FOREIGN KEY (`prompt_id`) REFERENCES `prompts` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='Prompt 版本快照表';

-- ----------------------------
-- Table: knowledge_bases (知识库表)
-- ----------------------------
CREATE TABLE IF NOT EXISTS `knowledge_bases` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '知识库ID，主键自增',
  `name` VARCHAR(200) NOT NULL COMMENT '知识库名称',
  `description` VARCHAR(500) COMMENT '描述',
  `status` VARCHAR(50) NOT NULL DEFAULT 'empty' COMMENT '状态：empty/ready/indexing/error',
  `document_count` INT NOT NULL DEFAULT 0 COMMENT '文档数量（由 Service 维护）',
  `segment_count` INT NOT NULL DEFAULT 0 COMMENT '分段数量（由 Service 维护）',
  `embedding_model` VARCHAR(100) NOT NULL DEFAULT 'text-embedding-ada-002' COMMENT '向量化模型',
  `chunk_method` VARCHAR(20) NOT NULL DEFAULT 'fixed' COMMENT '分段方式：fixed/sentence/paragraph',
  `chunk_size` INT NOT NULL DEFAULT 500 COMMENT '分段大小（tokens）',
  `chunk_overlap` INT NOT NULL DEFAULT 50 COMMENT '重叠大小（tokens）',
  `retrieval_strategy` VARCHAR(20) NOT NULL DEFAULT 'hybrid' COMMENT '检索策略：vector/fulltext/hybrid',
  `top_k` INT NOT NULL DEFAULT 5 COMMENT '返回结果数',
  `similarity_threshold` FLOAT NOT NULL DEFAULT 0.7 COMMENT '相似度阈值',
  `created_by` VARCHAR(100) COMMENT '创建者',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='知识库表';

-- ----------------------------
-- Table: documents (知识库文档表)
-- ----------------------------
CREATE TABLE IF NOT EXISTS `documents` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '文档ID，主键自增',
  `knowledge_base_id` BIGINT NOT NULL COMMENT '所属知识库ID',
  `file_name` VARCHAR(500) NOT NULL COMMENT '文件名',
  `file_type` VARCHAR(50) NOT NULL COMMENT '文件类型：pdf/doc/docx/txt/md/html/csv/xls/xlsx',
  `file_size` VARCHAR(50) COMMENT '文件大小（展示字符串）',
  `minio_path` VARCHAR(1000) COMMENT 'MinIO 存储路径',
  `status` VARCHAR(50) NOT NULL DEFAULT 'pending' COMMENT '处理状态：pending/processing/completed/failed',
  `segment_count` INT NOT NULL DEFAULT 0 COMMENT '分段数量',
  `word_count` INT NOT NULL DEFAULT 0 COMMENT '字数',
  `error_message` TEXT COMMENT '错误信息',
  `uploaded_by` VARCHAR(100) COMMENT '上传者',
  `processed_at` DATETIME COMMENT '处理完成时间',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_documents_knowledge_base` FOREIGN KEY (`knowledge_base_id`) REFERENCES `knowledge_bases` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='知识库文档表';

-- ----------------------------
-- Table: segments (文档分段表)
-- ----------------------------
CREATE TABLE IF NOT EXISTS `segments` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '分段ID，主键自增',
  `knowledge_base_id` BIGINT NOT NULL COMMENT '所属知识库ID（冗余外键）',
  `document_id` BIGINT NOT NULL COMMENT '所属文档ID',
  `position` INT NOT NULL COMMENT '在文档中的位置序号',
  `content` TEXT NOT NULL COMMENT '分段内容',
  `word_count` INT NOT NULL DEFAULT 0 COMMENT '字数',
  `token_count` INT NOT NULL DEFAULT 0 COMMENT 'Token 数',
  `hit_count` INT NOT NULL DEFAULT 0 COMMENT '检索命中次数',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_segments_knowledge_base` FOREIGN KEY (`knowledge_base_id`) REFERENCES `knowledge_bases` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_segments_document` FOREIGN KEY (`document_id`) REFERENCES `documents` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='文档分段表';

-- ----------------------------
-- Table: tools (工具表)
-- ----------------------------
CREATE TABLE IF NOT EXISTS `tools` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '工具ID，主键自增',
  `name` VARCHAR(200) NOT NULL COMMENT '工具名称，全局唯一',
  `description` TEXT COMMENT '工具描述',
  `type` VARCHAR(50) NOT NULL COMMENT '工具类型：builtin/http_api/custom_function',
  `status` VARCHAR(50) NOT NULL DEFAULT 'disabled' COMMENT '状态：enabled/disabled/error',
  `config` JSON COMMENT '工具配置（因类型而异）',
  `function_definition` JSON COMMENT 'Function Calling 定义（OpenAI 格式）',
  `call_count_7d` INT NOT NULL DEFAULT 0 COMMENT '近 7 天调用次数',
  `success_rate` DECIMAL(5,2) NOT NULL DEFAULT 0 COMMENT '成功率 %',
  `avg_latency` INT NOT NULL DEFAULT 0 COMMENT '平均延迟 ms',
  `created_by` VARCHAR(100) COMMENT '创建者',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_tools_name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='工具表';

-- ----------------------------
-- Table: agents (Agent 表)
-- ----------------------------
CREATE TABLE IF NOT EXISTS `agents` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT 'Agent ID，主键自增',
  `name` VARCHAR(200) NOT NULL COMMENT 'Agent 名称',
  `description` TEXT COMMENT '描述',
  `type` VARCHAR(50) NOT NULL COMMENT '类型：conversation/tool/analysis/creative/workflow',
  `status` VARCHAR(50) NOT NULL DEFAULT 'draft' COMMENT '状态：active/inactive/error/draft',
  `model_id` BIGINT COMMENT '关联的模型ID，删除模型时置空',
  `config` JSON COMMENT 'Agent 完整配置（model/prompt/rag/tools/advanced）',
  `success_rate` DECIMAL(5,2) NOT NULL DEFAULT 0 COMMENT '成功率 %',
  `call_count_7d` INT NOT NULL DEFAULT 0 COMMENT '近 7 天调用次数',
  `version` VARCHAR(50) NOT NULL DEFAULT 'v0.1' COMMENT '当前版本号',
  `created_by` VARCHAR(100) COMMENT '创建者',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_agents_model` FOREIGN KEY (`model_id`) REFERENCES `models` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='Agent 表';

-- ----------------------------
-- Table: agent_versions (Agent 版本快照表)
-- ----------------------------
CREATE TABLE IF NOT EXISTS `agent_versions` (
  `id` BIGINT NOT NULL AUTO_INCREMENT COMMENT '版本ID，主键自增',
  `agent_id` BIGINT NOT NULL COMMENT '所属 Agent ID',
  `version` VARCHAR(50) NOT NULL COMMENT '版本号',
  `config` JSON COMMENT '该版本的配置快照',
  `changelog` VARCHAR(500) COMMENT '变更说明',
  `is_current` TINYINT(1) NOT NULL DEFAULT 0 COMMENT '是否当前版本：1 是，0 否',
  `published_by` VARCHAR(100) COMMENT '发布者',
  `published_at` DATETIME COMMENT '发布时间',
  `created_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  `updated_at` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '更新时间',
  PRIMARY KEY (`id`),
  CONSTRAINT `fk_agent_versions_agent` FOREIGN KEY (`agent_id`) REFERENCES `agents` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci COMMENT='Agent 版本快照表';

SET FOREIGN_KEY_CHECKS = @OLD_FOREIGN_KEY_CHECKS;
