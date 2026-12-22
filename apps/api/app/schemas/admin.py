from app.schemas.base import CamelModel
from app.schemas.users import UserOut


class AdminUserOut(UserOut):
    register_ip: str | None
    last_ip: str | None
    banned: bool
    online: bool
    last_active: int
    messages: int
    files: int
    media_bytes: int


class BanOut(CamelModel):
    ip: str
    user_id: int | None
    created_at: int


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


class OkResponse(CamelModel):
    ok: bool = True
