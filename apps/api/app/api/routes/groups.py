from fastapi import APIRouter, Depends

from app.api.deps import CurrentUser, GroupServiceDep, enforce_ip_ban
from app.schemas.admin import OkResponse
from app.schemas.groups import GroupCreate, GroupEnvelope, GroupPatch

router = APIRouter(prefix="/api/groups", tags=["groups"], dependencies=[Depends(enforce_ip_ban)])


@router.post("", response_model=GroupEnvelope, response_model_by_alias=True)
async def create_group(data: GroupCreate, user: CurrentUser, service: GroupServiceDep):
    return GroupEnvelope(group=await service.create(user, data))


@router.patch("/{group_id}", response_model=GroupEnvelope, response_model_by_alias=True)
async def update_group(group_id: int, patch: GroupPatch, user: CurrentUser, service: GroupServiceDep):
    return GroupEnvelope(group=await service.update(user, group_id, patch))


@router.post("/{group_id}/leave", response_model=OkResponse)
async def leave_group(group_id: int, user: CurrentUser, service: GroupServiceDep):
    await service.leave(user, group_id)
    return OkResponse()
