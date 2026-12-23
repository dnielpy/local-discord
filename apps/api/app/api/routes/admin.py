from fastapi import APIRouter, Depends

from app.api.deps import AdminServiceDep, ClientIp, CurrentUser, DeployServiceDep, OversightServiceDep, enforce_ip_ban
from app.schemas.admin import AdminOverview, OkResponse, PasswordResetIn
from app.schemas.deploy import DeployStatus
from app.schemas.messages import MessagePage
from app.schemas.oversight import ChatList

router = APIRouter(prefix="/api/admin", tags=["admin"], dependencies=[Depends(enforce_ip_ban)])


@router.get("/overview", response_model=AdminOverview, response_model_by_alias=True)
async def overview(service: AdminServiceDep):
    return await service.overview()


@router.post("/users/{user_id}/ban", response_model=OkResponse)
async def ban_user(user_id: int, user: CurrentUser, service: AdminServiceDep, ip: ClientIp):
    await service.ban(user, user_id, ip)
    return OkResponse()


@router.post("/users/{user_id}/unban", response_model=OkResponse)
async def unban_user(user_id: int, service: AdminServiceDep):
    await service.unban(user_id)
    return OkResponse()


@router.delete("/bans/{ip}", response_model=OkResponse)
async def remove_ip_ban(ip: str, service: AdminServiceDep):
    await service.remove_ip_ban(ip)
    return OkResponse()


@router.post("/users/{user_id}/password", response_model=OkResponse)
async def reset_password(user_id: int, data: PasswordResetIn, service: AdminServiceDep):
    await service.reset_password(user_id, data.password)
    return OkResponse()


@router.post("/alerts/{alert_id}/dismiss", response_model=OkResponse)
async def dismiss_alert(alert_id: int, service: AdminServiceDep):
    await service.dismiss_alert(alert_id)
    return OkResponse()


@router.get("/deploy", response_model=DeployStatus, response_model_by_alias=True)
async def deploy_status(service: DeployServiceDep):
    return await service.status()


@router.post("/deploy", response_model=DeployStatus, response_model_by_alias=True)
async def start_deploy(user: CurrentUser, service: DeployServiceDep):
    return await service.request(user)


@router.get("/chats", response_model=ChatList, response_model_by_alias=True)
async def list_chats(service: OversightServiceDep):
    return await service.list_chats()


@router.get("/chats/{conversation}/messages", response_model=MessagePage, response_model_by_alias=True)
async def chat_messages(conversation: str, service: OversightServiceDep, before: int | None = None):
    return await service.page(conversation, before)
