from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Alert


class AlertRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def open_for_user(self, user_id: int) -> Alert | None:
        result = await self.session.execute(
            select(Alert).where(Alert.user_id == user_id, Alert.resolved_at.is_(None)).limit(1)
        )
        return result.scalar_one_or_none()

    async def list_open(self) -> Sequence[Alert]:
        result = await self.session.execute(
            select(Alert).where(Alert.resolved_at.is_(None)).order_by(Alert.created_at.desc())
        )
        return result.scalars().all()

    async def get(self, alert_id: int) -> Alert | None:
        return await self.session.get(Alert, alert_id)

    async def add(self, alert: Alert) -> Alert:
        self.session.add(alert)
        await self.session.flush()
        return alert

    async def resolve_for_user(self, user_id: int, at: datetime) -> None:
        await self.session.execute(
            update(Alert).where(Alert.user_id == user_id, Alert.resolved_at.is_(None)).values(resolved_at=at)
        )
