from datetime import datetime

from pydantic import BaseModel


class UserResponse(BaseModel):
    id: int
    name: str
    en_name: str | None = None
    email: str | None = None
    feishu_open_id: str
    department_id: int | None = None
    department_name: str | None = None
    level1_dept_id: int | None = None
    level1_dept_name: str | None = None
    level2_dept_id: int | None = None
    level2_dept_name: str | None = None
    role: str
    avatar_url: str | None = None
    job_title: str | None = None
    created_at: datetime | None = None
    last_login_at: datetime | None = None
    should_show_hctctl_tutorial: bool = False

    model_config = {"from_attributes": True}
