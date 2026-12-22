from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import delete, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Ban


class BanRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def is_banned(self, ip: str) -> bool:
        if not ip:
            return False
        result = await self.session.execute(select(Ban.ip).where(Ban.ip == ip))
        return result.scalar_one_or_none() is not None

    async def list_recent(self) -> Sequence[Ban]:
        result = await self.session.execute(select(Ban).order_by(Ban.created_at.desc()))
        return result.scalars().all()

    async def all_ips(self) -> set[str]:
        result = await self.session.execute(select(Ban.ip))
        return set(result.scalars())

    async def add(self, ip: str, user_id: int, at: datetime) -> None:
        await self.session.execute(
            insert(Ban).values(ip=ip, user_id=user_id, created_at=at).on_conflict_do_nothing(index_elements=["ip"])
        )

    async def remove_for_user(self, user_id: int, ips: Sequence[str]) -> None:
        condition = Ban.user_id == user_id
        if ips:
            condition = or_(condition, Ban.ip.in_(ips))
        await self.session.execute(delete(Ban).where(condition))

    async def remove(self, ip: str) -> None:
        await self.session.execute(delete(Ban).where(Ban.ip == ip))
