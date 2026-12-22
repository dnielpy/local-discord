from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ReadState


class ReadStateRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def advance(self, user_id: int, conversation: str, message_id: int, at: datetime) -> bool:
        statement = insert(ReadState).values(
            user_id=user_id, conversation=conversation, message_id=message_id, updated_at=at
        )
        statement = statement.on_conflict_do_update(
            index_elements=["user_id", "conversation"],
            set_={"message_id": func.greatest(ReadState.message_id, message_id), "updated_at": at},
            where=ReadState.message_id < message_id,
        )
        result = await self.session.execute(statement)
        return result.rowcount > 0

    async def for_conversation(self, conversation: str) -> dict[int, int]:
        result = await self.session.execute(
            select(ReadState.user_id, ReadState.message_id).where(ReadState.conversation == conversation)
        )
        return {user_id: message_id for user_id, message_id in result.all()}

    async def delete_conversation(self, conversation: str) -> None:
        await self.session.execute(ReadState.__table__.delete().where(ReadState.conversation == conversation))
