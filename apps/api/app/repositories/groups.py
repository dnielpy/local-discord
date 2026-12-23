from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Group, GroupMember


class GroupRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, group_id: int) -> Group | None:
        return await self.session.get(Group, group_id)

    async def member_ids(self, group_id: int) -> list[int]:
        result = await self.session.execute(
            select(GroupMember.user_id)
            .where(GroupMember.group_id == group_id)
            .order_by(GroupMember.joined_at, GroupMember.user_id)
        )
        return list(result.scalars())

    async def members_by_group(self, group_ids: Sequence[int]) -> dict[int, list[int]]:
        if not group_ids:
            return {}
        result = await self.session.execute(
            select(GroupMember.group_id, GroupMember.user_id)
            .where(GroupMember.group_id.in_(group_ids))
            .order_by(GroupMember.joined_at, GroupMember.user_id)
        )
        members: dict[int, list[int]] = {gid: [] for gid in group_ids}
        for group_id, user_id in result.all():
            members[group_id].append(user_id)
        return members

    async def is_member(self, group_id: int, user_id: int) -> bool:
        result = await self.session.execute(
            select(GroupMember.user_id).where(GroupMember.group_id == group_id, GroupMember.user_id == user_id)
        )
        return result.scalar_one_or_none() is not None

    async def groups_for_user(self, user_id: int) -> Sequence[Group]:
        result = await self.session.execute(
            select(Group).join(GroupMember, GroupMember.group_id == Group.id).where(GroupMember.user_id == user_id)
        )
        return result.scalars().all()

    async def add(self, group: Group) -> Group:
        self.session.add(group)
        await self.session.flush()
        return group

    async def add_members(self, group_id: int, user_ids: Sequence[int], at: datetime) -> None:
        self.session.add_all(GroupMember(group_id=group_id, user_id=uid, joined_at=at) for uid in user_ids)
        await self.session.flush()

    async def remove_member(self, group_id: int, user_id: int) -> None:
        await self.session.execute(
            delete(GroupMember).where(GroupMember.group_id == group_id, GroupMember.user_id == user_id)
        )

    async def delete(self, group: Group) -> None:
        await self.session.delete(group)
        await self.session.flush()

    async def by_ids(self, group_ids: Sequence[int]) -> Sequence[Group]:
        if not group_ids:
            return []
        result = await self.session.execute(select(Group).where(Group.id.in_(group_ids)))
        return result.scalars().all()

    async def count(self) -> int:
        return (await self.session.execute(select(func.count()).select_from(Group))).scalar_one()
