from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import BigInteger, case, delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Message, Reaction


@dataclass(frozen=True, slots=True)
class ConversationActivity:
    conversation: str
    last_id: int
    last_at: datetime


@dataclass(frozen=True, slots=True)
class AuthorStats:
    messages: int
    files: int
    media_bytes: int
    last_message_at: datetime | None


class MessageRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, message_id: int) -> Message | None:
        return await self.session.get(Message, message_id)

    async def page(self, conversation: str, before: int | None, limit: int) -> list[Message]:
        query = select(Message).where(Message.conversation == conversation)
        if before:
            query = query.where(Message.id < before)
        result = await self.session.execute(query.order_by(Message.id.desc()).limit(limit))
        return list(reversed(result.scalars().all()))

    async def search(self, conversation: str, text: str, limit: int = 25) -> Sequence[Message]:
        pattern = "%" + text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        result = await self.session.execute(
            select(Message)
            .where(Message.conversation == conversation, Message.content.ilike(pattern, escape="\\"))
            .order_by(Message.id.desc())
            .limit(limit)
        )
        return result.scalars().all()

    async def pinned(self, conversation: str) -> Sequence[Message]:
        result = await self.session.execute(
            select(Message)
            .where(Message.conversation == conversation, Message.pinned.is_(True))
            .order_by(Message.id.desc())
        )
        return result.scalars().all()

    async def exists_in(self, message_id: int, conversation: str) -> bool:
        result = await self.session.execute(
            select(Message.id).where(Message.id == message_id, Message.conversation == conversation)
        )
        return result.scalar_one_or_none() is not None

    async def by_ids(self, ids: Sequence[int]) -> Sequence[Message]:
        if not ids:
            return []
        result = await self.session.execute(select(Message).where(Message.id.in_(ids)))
        return result.scalars().all()

    async def add(self, message: Message) -> Message:
        self.session.add(message)
        await self.session.flush()
        return message

    async def delete(self, message: Message) -> None:
        await self.session.delete(message)
        await self.session.flush()

    async def delete_conversation(self, conversation: str) -> None:
        await self.session.execute(delete(Message).where(Message.conversation == conversation))

    async def reactions_for(self, message_ids: Sequence[int]) -> Sequence[Reaction]:
        if not message_ids:
            return []
        result = await self.session.execute(
            select(Reaction).where(Reaction.message_id.in_(message_ids)).order_by(Reaction.created_at, Reaction.user_id)
        )
        return result.scalars().all()

    async def toggle_reaction(self, message_id: int, user_id: int, emoji: str, at: datetime) -> None:
        existing = await self.session.get(Reaction, (message_id, user_id, emoji))
        if existing:
            await self.session.delete(existing)
        else:
            self.session.add(Reaction(message_id=message_id, user_id=user_id, emoji=emoji, created_at=at))
        await self.session.flush()

    async def direct_activity(self, user_id: int) -> list[ConversationActivity]:
        result = await self.session.execute(
            select(Message.conversation, func.max(Message.id), func.max(Message.created_at))
            .where(
                or_(
                    Message.conversation.like(f"d:{user_id}:%"),
                    Message.conversation.like(f"d:%:{user_id}"),
                )
            )
            .group_by(Message.conversation)
            .order_by(func.max(Message.id).desc())
        )
        return [ConversationActivity(conv, last_id, last_at) for conv, last_id, last_at in result.all()]

    async def activity_for(self, conversations: Sequence[str]) -> dict[str, ConversationActivity]:
        if not conversations:
            return {}
        result = await self.session.execute(
            select(Message.conversation, func.max(Message.id), func.max(Message.created_at))
            .where(Message.conversation.in_(conversations))
            .group_by(Message.conversation)
        )
        return {conv: ConversationActivity(conv, last_id, last_at) for conv, last_id, last_at in result.all()}

    async def all_activity(self) -> list[tuple[ConversationActivity, int]]:
        result = await self.session.execute(
            select(Message.conversation, func.max(Message.id), func.max(Message.created_at), func.count())
            .where(
                or_(
                    Message.conversation.like("c:%"), Message.conversation.like("d:%"), Message.conversation.like("g:%")
                )
            )
            .group_by(Message.conversation)
            .order_by(func.max(Message.id).desc())
        )
        return [(ConversationActivity(conv, last_id, last_at), total) for conv, last_id, last_at, total in result.all()]

    async def channel_last_ids(self) -> dict[str, int]:
        result = await self.session.execute(
            select(Message.conversation, func.max(Message.id))
            .where(Message.conversation.like("c:%"))
            .group_by(Message.conversation)
        )
        return {conv: last_id for conv, last_id in result.all()}

    async def stats_by_author(self) -> dict[int, AuthorStats]:
        size = Message.attachment["size"].astext.cast(BigInteger)
        has_attachment = Message.attachment.is_not(None)
        result = await self.session.execute(
            select(
                Message.author_id,
                func.count(),
                func.coalesce(func.sum(case((has_attachment, 1), else_=0)), 0),
                func.coalesce(func.sum(case((has_attachment, size), else_=0)), 0),
                func.max(Message.created_at),
            ).group_by(Message.author_id)
        )
        return {
            author: AuthorStats(int(count), int(files), int(media), last)
            for author, count, files, media, last in result.all()
        }

    async def count(self) -> int:
        return (await self.session.execute(select(func.count()).select_from(Message))).scalar_one()
