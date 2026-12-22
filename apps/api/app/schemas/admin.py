from app.schemas.base import CamelModel
from app.schemas.users import UserOut


class AdminUserOut(UserOut):
    register_ip: str | None
    last_ip: str | None
    banned: bool
    locked: bool
    online: bool
    last_active: int
    messages: int
    files: int
    media_bytes: int


class BanOut(CamelModel):
    ip: str
    user_id: int | None
    created_at: int


class AlertOut(CamelModel):
    id: int
    user_id: int
    username: str
    display_name: str
    ip: str | None
    message: str
    created_at: int


class PasswordResetIn(CamelModel):
    password: str = ""


class AdminTotals(CamelModel):
    users: int
    online: int
    messages: int
    files: int
    media_bytes: int
    disk_bytes: int
    channels: int
    groups: int


class AdminOverview(CamelModel):
    totals: AdminTotals
    users: list[AdminUserOut]
    bans: list[BanOut]
    alerts: list[AlertOut]


class OkResponse(CamelModel):
    ok: bool = True
