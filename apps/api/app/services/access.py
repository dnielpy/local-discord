from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.conversations import ConversationKey, ConversationKind
from app.models import CALL_CHANNEL_KINDS, ChannelKind
from app.repositories.channels import ChannelRepository
from app.repositories.groups import GroupRepository
from app.repositories.users import UserRepository


class ConversationAccess:
    def __init__(self, session: AsyncSession) -> None:
        self.channels = ChannelRepository(session)
        self.groups = GroupRepository(session)
        self.users = UserRepository(session)

    async def can_read(self, user_id: int, key: ConversationKey | None) -> bool:
        if key is None:
            return False
        match key.kind:
            case ConversationKind.CHANNEL:
                return await self.channels.kind_of(key.target_id) == ChannelKind.TEXT
            case ConversationKind.DIRECT:
                return await self._is_direct_participant(user_id, key)
            case ConversationKind.GROUP:
                return await self.groups.is_member(key.target_id, user_id)
        return False

    async def can_join_voice(self, user_id: int, key: ConversationKey | None) -> bool:
        if key is None:
            return False
        match key.kind:
            case ConversationKind.VOICE:
                return await self.channels.kind_of(key.target_id) in CALL_CHANNEL_KINDS
            case ConversationKind.DIRECT:
                a, b = key.ids
                return a < b and user_id in key.ids
            case ConversationKind.GROUP:
                return await self.groups.is_member(key.target_id, user_id)
        return False

    async def audience(self, key: ConversationKey) -> list[int] | None:
        match key.kind:
            case ConversationKind.DIRECT:
                return list(dict.fromkeys(key.ids))
            case ConversationKind.GROUP:
                return await self.groups.member_ids(key.target_id)
        return None

    async def _is_direct_participant(self, user_id: int, key: ConversationKey) -> bool:
        a, b = key.ids
        if a == b == user_id:
            return True
        if user_id not in key.ids or a >= b:
            return False
        return await self.users.exists(a) and await self.users.exists(b)
