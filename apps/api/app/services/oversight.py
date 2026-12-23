from sqlalchemy.ext.asyncio import AsyncSession

from app.core.clock import to_millis
from app.core.errors import BadRequest, Forbidden
from app.domain.conversations import ConversationKey, ConversationKind
from app.models import User
from app.repositories.channels import ChannelRepository
from app.repositories.groups import GroupRepository
from app.repositories.messages import ConversationActivity, MessageRepository
from app.repositories.users import UserRepository
from app.schemas.messages import MessagePage
from app.schemas.oversight import ChatList, ChatSummaryOut
from app.services.presenters import MessagePresenter

READABLE_KINDS = frozenset({ConversationKind.CHANNEL, ConversationKind.DIRECT, ConversationKind.GROUP})


class ChatOversightService:
    def __init__(self, session: AsyncSession, owner_username: str, page_size: int) -> None:
        self.messages = MessageRepository(session)
        self.channels = ChannelRepository(session)
        self.groups = GroupRepository(session)
        self.users = UserRepository(session)
        self.presenter = MessagePresenter(self.messages)
        self.owner_username = owner_username.lower()
        self.page_size = page_size

    def require_owner(self, user: User) -> None:
        if user.username.lower() != self.owner_username:
            raise Forbidden("Solo la cuenta principal de administración puede ver todos los chats.")

    async def list_chats(self) -> ChatList:
        activity = await self.messages.all_activity()
        keys = [(ConversationKey.parse(item.conversation), item, total) for item, total in activity]
        group_ids = [key.target_id for key, _, _ in keys if key and key.kind is ConversationKind.GROUP]
        groups = {group.id: group for group in await self.groups.by_ids(group_ids)}
        members = await self.groups.members_by_group(list(groups))
        channels = {channel.id: channel for channel in await self.channels.list_ordered()}
        users = {user.id: user for user in await self.users.list_by_creation()}
        chats = []
        for key, item, total in keys:
            if key is None or key.kind not in READABLE_KINDS:
                continue
            summary = self._summarize(key, item, total, channels, groups, members, users)
            if summary:
                chats.append(summary)
        return ChatList(chats=chats)

    async def page(self, raw_key: str, before: int | None) -> MessagePage:
        key = ConversationKey.parse(raw_key)
        if key is None or key.kind not in READABLE_KINDS:
            raise BadRequest("Conversación no válida.")
        rows = await self.messages.page(str(key), before, self.page_size)
        return MessagePage(messages=await self.presenter.present(rows), has_more=len(rows) == self.page_size)

    def _summarize(self, key, item: ConversationActivity, total: int, channels, groups, members, users):
        base = {
            "conversation": str(key),
            "kind": key.kind.name.lower(),
            "message_count": total,
            "last_at": to_millis(item.last_at) or 0,
        }
        if key.kind is ConversationKind.CHANNEL:
            channel = channels.get(key.target_id)
            title = f"#{channel.name}" if channel else "#canal borrado"
            return ChatSummaryOut(title=title, participants=[], **base)
        if key.kind is ConversationKind.GROUP:
            group = groups.get(key.target_id)
            if group is None:
                return None
            return ChatSummaryOut(title=group.name, participants=members.get(group.id, []), color=group.color, **base)
        names = [users[i].display_name if i in users else "Usuario borrado" for i in key.ids]
        return ChatSummaryOut(title=" y ".join(names), participants=list(key.ids), **base)
