from collections.abc import Sequence

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Channel, ChannelKind


class ChannelRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, channel_id: int) -> Channel | None:
        return await self.session.get(Channel, channel_id)

    async def list_ordered(self) -> Sequence[Channel]:
        result = await self.session.execute(select(Channel).order_by(Channel.position, Channel.id))
        return result.scalars().all()

    async def kind_of(self, channel_id: int) -> str | None:
        result = await self.session.execute(select(Channel.kind).where(Channel.id == channel_id))
        return result.scalar_one_or_none()

    async def next_position(self) -> int:
        current = (await self.session.execute(select(func.max(Channel.position)))).scalar_one_or_none()
        return (current or 0) + 1

    async def count(self, kind: ChannelKind | None = None) -> int:
        query = select(func.count()).select_from(Channel)
        if kind is not None:
            query = query.where(Channel.kind == kind)
        return (await self.session.execute(query)).scalar_one()

    async def add(self, channel: Channel) -> Channel:
        self.session.add(channel)
        await self.session.flush()
        return channel

    async def delete(self, channel: Channel) -> None:
        await self.session.delete(channel)
        await self.session.flush()
