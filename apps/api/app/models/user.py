from datetime import datetime
from enum import StrEnum

from sqlalchemy import Boolean, Index, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class UserStatus(StrEnum):
    ONLINE = "online"
    IDLE = "idle"
    DND = "dnd"
    INVISIBLE = "invisible"


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    username: Mapped[str] = mapped_column(String(32))
    display_name: Mapped[str] = mapped_column(String(32))
    password_hash: Mapped[str] = mapped_column(String(200))
    avatar_color: Mapped[str] = mapped_column(String(7))
    avatar_path: Mapped[str | None] = mapped_column(String(64))
    banner_color: Mapped[str | None] = mapped_column(String(7))
    about: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(16), default=UserStatus.ONLINE)
    custom_status: Mapped[str] = mapped_column(String(128), default="")
    register_ip: Mapped[str | None] = mapped_column(String(64))
    last_ip: Mapped[str | None] = mapped_column(String(64))
    banned: Mapped[bool] = mapped_column(Boolean, default=False)
    failed_logins: Mapped[int] = mapped_column(default=0)
    locked_at: Mapped[datetime | None]
    rules_accepted_at: Mapped[datetime | None]
    created_at: Mapped[datetime]
    last_seen: Mapped[datetime | None]
    last_active: Mapped[datetime | None]


Index("uq_users_username_lower", func.lower(User.username), unique=True)
