from pydantic import Field

from app.schemas.base import CamelModel


class UserOut(CamelModel):
    id: int
    username: str
    display_name: str
    avatar_color: str
    avatar: str | None
    banner_color: str
    about: str
    status: str
    custom_status: str
    created_at: int
    last_seen: int | None
    is_admin: bool


class UserEnvelope(CamelModel):
    user: UserOut


class RegisterIn(CamelModel):
    username: str = ""
    password: str = ""
    display_name: str | None = None


class LoginIn(CamelModel):
    username: str = ""
    password: str = ""


class UnlockRequestIn(CamelModel):
    username: str = ""
    message: str = ""


class ProfilePatch(CamelModel):
    display_name: str | None = None
    about: str | None = None
    custom_status: str | None = None
    status: str | None = None
    banner_color: str | None = None
    avatar: str | None = Field(default=None)
    current_password: str | None = None
    new_password: str | None = None
