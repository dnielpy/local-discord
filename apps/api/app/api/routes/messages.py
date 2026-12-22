from fastapi import APIRouter, Depends, Query

from app.api.deps import CurrentUser, MessageServiceDep, enforce_ip_ban
from app.schemas.admin import OkResponse
from app.schemas.messages import (
    Inbox,
    MessageCreate,
    MessageEnvelope,
    MessageList,
    MessagePage,
    MessagePatch,
    ReactionIn,
)

router = APIRouter(prefix="/api", tags=["messages"], dependencies=[Depends(enforce_ip_ban)])


@router.get("/messages", response_model=MessagePage, response_model_by_alias=True)
async def list_messages(
    user: CurrentUser,
    service: MessageServiceDep,
    channel: str = Query(""),
    before: int | None = Query(None),
):
    return await service.page(user.id, channel, before)


@router.get("/search", response_model=MessageList, response_model_by_alias=True)
async def search(user: CurrentUser, service: MessageServiceDep, channel: str = Query(""), q: str = Query("")):
    return MessageList(messages=await service.search(user.id, channel, q))


@router.get("/pins", response_model=MessageList, response_model_by_alias=True)
async def pins(user: CurrentUser, service: MessageServiceDep, channel: str = Query("")):
    return MessageList(messages=await service.pinned(user.id, channel))


@router.get("/dms", response_model=Inbox, response_model_by_alias=True)
async def inbox(user: CurrentUser, service: MessageServiceDep):
    return await service.inbox(user.id)


@router.post("/messages", response_model=MessageEnvelope, response_model_by_alias=True)
async def create_message(data: MessageCreate, user: CurrentUser, service: MessageServiceDep):
    return MessageEnvelope(message=await service.create(user.id, data))


@router.patch("/messages/{message_id}", response_model=MessageEnvelope, response_model_by_alias=True)
async def update_message(message_id: int, patch: MessagePatch, user: CurrentUser, service: MessageServiceDep):
    return MessageEnvelope(message=await service.update(user.id, message_id, patch))


@router.delete("/messages/{message_id}", response_model=OkResponse)
async def delete_message(message_id: int, user: CurrentUser, service: MessageServiceDep):
    await service.delete(user.id, message_id)
    return OkResponse()


@router.post("/messages/{message_id}/reactions", response_model=MessageEnvelope, response_model_by_alias=True)
async def toggle_reaction(message_id: int, data: ReactionIn, user: CurrentUser, service: MessageServiceDep):
    return MessageEnvelope(message=await service.toggle_reaction(user.id, message_id, data.emoji))
