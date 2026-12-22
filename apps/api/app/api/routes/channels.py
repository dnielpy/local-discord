from fastapi import APIRouter, Depends

from app.api.deps import ChannelServiceDep, CurrentUser, enforce_ip_ban
from app.schemas.admin import OkResponse
from app.schemas.channels import ChannelCreate, ChannelEnvelope, ChannelPatch

router = APIRouter(prefix="/api/channels", tags=["channels"], dependencies=[Depends(enforce_ip_ban)])


@router.post("", response_model=ChannelEnvelope, response_model_by_alias=True)
async def create_channel(data: ChannelCreate, user: CurrentUser, service: ChannelServiceDep):
    return ChannelEnvelope(channel=await service.create(user, data))


@router.patch("/{channel_id}", response_model=OkResponse)
async def update_channel(channel_id: int, patch: ChannelPatch, user: CurrentUser, service: ChannelServiceDep):
    await service.update(user, channel_id, patch)
    return OkResponse()


@router.delete("/{channel_id}", response_model=OkResponse)
async def delete_channel(channel_id: int, user: CurrentUser, service: ChannelServiceDep):
    await service.delete(user, channel_id)
    return OkResponse()
