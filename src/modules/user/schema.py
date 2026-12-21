from pydantic import BaseModel, EmailStr

from src.modules.role.schema import RoleRead


class UserCreate(BaseModel):
    username: str
    email: EmailStr
    password: str


class UserRead(BaseModel):
    id: int
    username: str
    email: str
    is_active: bool

    # 从 orm 模型中读取数据时，需要设置 from_attributes=True
    # java 以前的 beanutils.copyProperties 方法
    model_config = {"from_attributes": True}

class UserWithRolesRead(BaseModel):
    id: int
    username: str
    email: str
    is_active: bool
    roles: list[RoleRead] = []     # 从 role 模块导入 RoleRead
    model_config = {"from_attributes": True}

class UserAssignRoles(BaseModel):
    role_ids: list[int]


class RoleSummary(BaseModel):
    """`/users/me` 返回的角色摘要（不含权限明细）。"""

    id: int
    code: str
    name: str
    model_config = {"from_attributes": True}


class UserMeRead(BaseModel):
    """当前登录用户信息，包含角色摘要与去重权限编码集合。"""

    id: int
    username: str
    email: str
    is_active: bool
    is_superuser: bool
    roles: list[RoleSummary] = []
    permissions: list[str] = []
    model_config = {"from_attributes": True}


class ChangePasswordRequest(BaseModel):
    """修改当前登录用户密码请求体。"""

    old_password: str
    new_password: str
