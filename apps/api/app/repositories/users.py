from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User


class UserRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, user_id: int) -> User | None:
        return await self.session.get(User, user_id)

    async def get_by_username(self, username: str) -> User | None:
        result = await self.session.execute(select(User).where(func.lower(User.username) == username.lower()))
        return result.scalar_one_or_none()

    async def exists(self, user_id: int) -> bool:
        result = await self.session.execute(select(User.id).where(User.id == user_id))
        return result.scalar_one_or_none() is not None

    async def existing_ids(self, ids: Sequence[int]) -> set[int]:
        if not ids:
            return set()
        result = await self.session.execute(select(User.id).where(User.id.in_(ids)))
        return set(result.scalars())

    async def list_by_display_name(self) -> Sequence[User]:
        result = await self.session.execute(select(User).order_by(func.lower(User.display_name)))
        return result.scalars().all()

    async def list_by_creation(self) -> Sequence[User]:
        result = await self.session.execute(select(User).order_by(User.created_at))
        return result.scalars().all()

    async def add(self, user: User) -> User:
        self.session.add(user)
        await self.session.flush()
        return user

    async def touch(self, user_id: int, ip: str | None, at: datetime) -> None:
        values: dict = {"last_active": at}
        if ip:
            values["last_ip"] = ip
        await self.session.execute(update(User).where(User.id == user_id).values(**values))

    async def mark_offline(self, user_id: int, at: datetime) -> None:
        await self.session.execute(update(User).where(User.id == user_id).values(last_seen=at, last_active=at))

    async def count(self) -> int:
        return (await self.session.execute(select(func.count()).select_from(User))).scalar_one()
