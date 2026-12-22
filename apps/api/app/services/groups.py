import secrets
from collections.abc import Iterable

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import clock
from app.core.errors import BadRequest, Forbidden, NotFound
from app.domain.conversations import ConversationKey
from app.models import Group, User
from app.repositories.groups import GroupRepository
from app.repositories.messages import MessageRepository
from app.repositories.read_states import ReadStateRepository
from app.repositories.users import UserRepository
from app.schemas.groups import GroupCreate, GroupOut, GroupPatch
from app.services.ports import RealtimeGateway
from app.services.presenters import UserPresenter, present_group

GROUP_COLORS = ("#5865F2", "#3BA55C", "#FAA61A", "#ED4245", "#EB459E", "#00A8FC", "#9B59B6")


class GroupService:
    def __init__(
        self,
        session: AsyncSession,
        presenter: UserPresenter,
        gateway: RealtimeGateway,
        max_size: int,
    ) -> None:
        self.groups = GroupRepository(session)
        self.users = UserRepository(session)
        self.messages = MessageRepository(session)
        self.reads = ReadStateRepository(session)
        self.presenter = presenter
        self.gateway = gateway
        self.max_size = max_size

    async def list_for(self, user_id: int) -> list[GroupOut]:
        groups = await self.groups.groups_for_user(user_id)
        members = await self.groups.members_by_group([group.id for group in groups])
        return [present_group(group, members[group.id]) for group in groups]

    async def create(self, owner: User, data: GroupCreate) -> GroupOut:
        candidates = list(dict.fromkeys(uid for uid in data.members if uid != owner.id))
        existing = await self.users.existing_ids(candidates)
        invited = [uid for uid in candidates if uid in existing]
        if not invited:
            raise BadRequest("Elige al menos a una persona.")
        if len(invited) > self.max_size - 1:
            raise BadRequest(f"Un grupo puede tener hasta {self.max_size} personas.")
        now = clock.now()
        group = await self.groups.add(
            Group(name=data.name.strip()[:100], owner_id=owner.id, color=secrets.choice(GROUP_COLORS), created_at=now)
        )
        await self.groups.add_members(group.id, [owner.id, *invited], now)
        public = await self._present(group)
        await self._notify(public)
        return public

    async def update(self, user: User, group_id: int, patch: GroupPatch) -> GroupOut:
        group = await self._membership(user, group_id)
        if patch.name is not None:
            group.name = patch.name.strip()[:100]
        if patch.add:
            await self._add_members(group, patch.add)
        if "remove" in patch.model_fields_set and patch.remove is not None:
            return await self._remove_member(user, group, patch.remove)
        public = await self._present(group)
        await self._notify(public)
        return public

    async def leave(self, user: User, group_id: int) -> None:
        group = await self._membership(user, group_id)
        await self.groups.remove_member(group.id, user.id)
        room = str(ConversationKey.group(group.id))
        await self.gateway.remove_from_voice_room(user.id, room)
        remaining = await self.groups.member_ids(group.id)
        if not remaining:
            await self.messages.delete_conversation(room)
            await self.reads.delete_conversation(room)
            await self.groups.delete(group)
            await self.gateway.send_to_user(user.id, {"type": "group", "group": None, "id": group_id})
            return
        if group.owner_id == user.id:
            group.owner_id = remaining[0]
        await self._notify(await self._present(group), also=[user.id])

    async def _add_members(self, group: Group, requested: Iterable[int]) -> None:
        current = await self.groups.member_ids(group.id)
        wanted = [uid for uid in dict.fromkeys(requested) if uid not in current]
        existing = await self.users.existing_ids(wanted)
        new_ids = [uid for uid in wanted if uid in existing]
        if len(current) + len(new_ids) > self.max_size:
            raise BadRequest(f"Un grupo puede tener hasta {self.max_size} personas.")
        if new_ids:
            await self.groups.add_members(group.id, new_ids, clock.now())

    async def _remove_member(self, actor: User, group: Group, target: int) -> GroupOut:
        if group.owner_id != actor.id and not self.presenter.is_admin(actor):
            raise Forbidden("Solo el propietario puede quitar personas.")
        if target != group.owner_id:
            await self.groups.remove_member(group.id, target)
        public = await self._present(group)
        await self._notify(public, also=[target])
        return public

    async def _membership(self, user: User, group_id: int) -> Group:
        group = await self.groups.get(group_id)
        if group is None or not await self.groups.is_member(group_id, user.id):
            raise NotFound("No existe")
        return group

    async def _present(self, group: Group) -> GroupOut:
        return present_group(group, await self.groups.member_ids(group.id))

    async def _notify(self, group: GroupOut, also: Iterable[int] = ()) -> None:
        payload = group.to_payload()
        for user_id in dict.fromkeys([*group.members, *also]):
            visible = payload if user_id in group.members else None
            await self.gateway.send_to_user(user_id, {"type": "group", "group": visible, "id": group.id})
