from datetime import datetime

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Session, User


class SessionRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create(self, token: str, user_id: int, at: datetime) -> None:
        self.session.add(Session(token=token, user_id=user_id, created_at=at))
        await self.session.flush()

    async def user_for_token(self, token: str) -> User | None:
        result = await self.session.execute(
            select(User).join(Session, Session.user_id == User.id).where(Session.token == token)
        )
        return result.scalar_one_or_none()

    async def delete(self, token: str) -> None:
        await self.session.execute(delete(Session).where(Session.token == token))

    async def delete_for_user(self, user_id: int) -> None:
        await self.session.execute(delete(Session).where(Session.user_id == user_id))
