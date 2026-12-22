from collections.abc import Sequence

from app.core.clock import to_millis
from app.models import Channel, Group, Message, User
from app.repositories.messages import MessageRepository
from app.schemas.channels import ChannelOut
from app.schemas.groups import GroupOut
from app.schemas.messages import AttachmentOut, MessageOut, ReactionOut, ReplyPreview
from app.schemas.users import UserOut


class UserPresenter:
    def __init__(self, admin_usernames: frozenset[str]) -> None:
        self.admin_usernames = admin_usernames

    def is_admin(self, user: User) -> bool:
        return user.username.lower() in self.admin_usernames

    def present(self, user: User) -> UserOut:
        return UserOut(
            id=user.id,
            username=user.username,
            display_name=user.display_name,
            avatar_color=user.avatar_color,
            avatar=f"/uploads/{user.avatar_path}" if user.avatar_path else None,
            banner_color=user.banner_color or user.avatar_color,
            about=user.about,
            status=user.status,
            custom_status=user.custom_status,
            created_at=to_millis(user.created_at) or 0,
            last_seen=to_millis(user.last_seen),
            is_admin=self.is_admin(user),
        )


def present_channel(channel: Channel) -> ChannelOut:
    return ChannelOut.model_validate(channel)


def present_group(group: Group, members: list[int]) -> GroupOut:
    return GroupOut(
        id=group.id,
        name=group.name,
        owner_id=group.owner_id,
        color=group.color,
        created_at=to_millis(group.created_at) or 0,
        members=members,
    )


class MessagePresenter:
    def __init__(self, messages: MessageRepository) -> None:
        self.messages = messages

    async def present_one(self, message: Message) -> MessageOut:
        return (await self.present([message]))[0]

    async def present(self, rows: Sequence[Message]) -> list[MessageOut]:
        reactions = await self._reactions(rows)
        replies = await self._replies(rows)
        return [
            MessageOut(
                id=row.id,
                channel=row.conversation,
                author_id=row.author_id,
                content=row.content,
                attachment=AttachmentOut.model_validate(row.attachment) if row.attachment else None,
                reply_to=self._reply_for(row, replies),
                pinned=row.pinned,
                edited_at=to_millis(row.edited_at),
                created_at=to_millis(row.created_at) or 0,
                reactions=reactions.get(row.id, []),
            )
            for row in rows
        ]

    async def _reactions(self, rows: Sequence[Message]) -> dict[int, list[ReactionOut]]:
        grouped: dict[int, list[ReactionOut]] = {}
        for reaction in await self.messages.reactions_for([row.id for row in rows]):
            entries = grouped.setdefault(reaction.message_id, [])
            entry = next((e for e in entries if e.emoji == reaction.emoji), None)
            if entry is None:
                entry = ReactionOut(emoji=reaction.emoji, users=[])
                entries.append(entry)
            entry.users.append(reaction.user_id)
        return grouped

    async def _replies(self, rows: Sequence[Message]) -> dict[int, ReplyPreview]:
        ids = list({row.reply_to_id for row in rows if row.reply_to_id})
        return {
            reply.id: ReplyPreview(
                id=reply.id,
                author_id=reply.author_id,
                content=reply.content,
                has_attachment=reply.attachment is not None,
            )
            for reply in await self.messages.by_ids(ids)
        }

    @staticmethod
    def _reply_for(row: Message, replies: dict[int, ReplyPreview]) -> ReplyPreview | None:
        if not row.reply_to_id:
            return None
        return replies.get(row.reply_to_id) or ReplyPreview(id=row.reply_to_id, deleted=True)
