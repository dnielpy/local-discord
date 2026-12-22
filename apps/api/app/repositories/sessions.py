from datetime import datetime

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import hash_session_token
from app.models import Session, User


class SessionRepository:
    """Takes raw cookie tokens and stores or looks up only their hashes."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create(self, token: str, user_id: int, at: datetime) -> None:
        self.session.add(Session(token_hash=hash_session_token(token), user_id=user_id, created_at=at))
        await self.session.flush()

    async def user_for_token(self, token: str) -> User | None:
        query = select(User).join(Session, Session.user_id == User.id)
        result = await self.session.execute(query.where(Session.token_hash == hash_session_token(token)))
        return result.scalar_one_or_none()

    async def delete(self, token: str) -> None:
        await self.session.execute(delete(Session).where(Session.token_hash == hash_session_token(token)))

    async def delete_for_user(self, user_id: int) -> None:
        await self.session.execute(delete(Session).where(Session.user_id == user_id))
