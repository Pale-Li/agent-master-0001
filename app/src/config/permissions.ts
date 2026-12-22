export interface PermissionDef {
  code: string
  name: string
  description: string
  resource: string
  action: string
}

const RAW_CATALOG: Array<[string, string, string]> = [
  ['user:list', '查看用户', '查看用户列表与详情'],
  ['user:create', '创建用户', '创建平台用户'],
  ['user:assign', '分配用户角色', '为用户分配或调整角色'],
  ['user:delete', '删除用户', '删除平台用户'],
  ['role:list', '查看角色', '查看角色列表与详情'],
  ['role:create', '创建角色', '创建自定义角色'],
  ['role:update', '修改角色', '修改角色名称与描述'],
  ['role:delete', '删除角色', '删除非内置角色'],
  ['role:assign', '分配角色权限', '为角色分配权限'],
  ['permission:list', '查看权限', '查看权限列表与详情'],
  ['permission:create', '创建权限', '创建权限项'],
  ['permission:update', '修改权限', '修改权限名称与描述'],
  ['permission:delete', '删除权限', '删除权限项'],
  ['provider:list', '查看供应商', '查看模型供应商列表与详情'],
  ['provider:create', '创建供应商', '接入模型供应商'],
  ['provider:update', '修改供应商', '修改供应商配置'],
  ['provider:delete', '删除供应商', '删除模型供应商'],
  ['provider:test', '测试供应商连接', '测试供应商连接可用性'],
  ['model:list', '查看模型', '查看模型列表与详情'],
  ['model:create', '添加模型', '添加模型'],
  ['model:update', '修改模型', '修改模型配置'],
  ['model:delete', '删除模型', '删除模型'],
  ['prompt:list', '查看 Prompt', '查看 Prompt 列表、详情与版本'],
  ['prompt:create', '创建 Prompt', '创建 Prompt'],
  ['prompt:update', '修改 Prompt', '修改 Prompt'],
  ['prompt:delete', '删除 Prompt', '删除 Prompt'],
  ['prompt:publish', '发布/回滚 Prompt 版本', '发布或回滚 Prompt 版本'],
  ['knowledge:list', '查看知识库/文档/分段', '查看知识库、文档与分段'],
  ['knowledge:create', '创建知识库', '创建知识库'],
  ['knowledge:update', '修改知识库/配置/分段', '修改知识库、配置或分段'],
  ['knowledge:delete', '删除知识库/文档/分段', '删除知识库、文档或分段'],
  ['knowledge:upload', '上传文档/重试处理', '上传文档或重试文档处理'],
  ['knowledge:test', '检索测试', '执行知识库检索测试'],
  ['tool:list', '查看工具', '查看工具列表与详情'],
  ['tool:create', '注册工具', '注册工具'],
  ['tool:update', '修改/启用/禁用工具', '修改、启用或禁用工具'],
  ['tool:delete', '删除工具', '删除工具'],
  ['tool:test', '测试工具', '测试工具执行'],
  ['agent:list', '查看 Agent', '查看 Agent 列表、详情与版本'],
  ['agent:create', '创建 Agent', '创建 Agent'],
  ['agent:update', '修改 Agent', '修改 Agent'],
  ['agent:delete', '删除 Agent', '删除 Agent'],
  ['agent:publish', '发布/回滚 Agent 版本', '发布或回滚 Agent 版本'],
  ['agent:operate', '启动/停止 Agent', '启动或停止 Agent'],
]

export const PERMISSION_CATALOG: PermissionDef[] = RAW_CATALOG.map(
  ([code, name, description]) => {
    const [resource, action] = code.split(':')
    return { code, name, description, resource, action }
  },
)

export const ALL_PERMISSION_CODES: string[] = PERMISSION_CATALOG.map((item) => item.code)

const RESOURCE_LABELS: Record<string, string> = {
  user: '用户管理',
  role: '角色管理',
  permission: '权限管理',
  provider: '模型供应商',
  model: '模型管理',
  prompt: 'Prompt 管理',
  knowledge: '知识库',
  tool: '工具管理',
  agent: 'Agent 管理',
}

export const PERMISSION_GROUPS = Object.keys(RESOURCE_LABELS)
  .map((resource) => ({
    resource,
    label: RESOURCE_LABELS[resource],
    permissions: PERMISSION_CATALOG.filter((item) => item.resource === resource),
  }))
  .filter((group) => group.permissions.length > 0)

export function getPermissionName(code: string): string {
  return PERMISSION_CATALOG.find((item) => item.code === code)?.name ?? code
}
