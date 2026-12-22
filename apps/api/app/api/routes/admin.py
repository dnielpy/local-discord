from fastapi import APIRouter, Depends

from app.api.deps import AdminServiceDep, ClientIp, CurrentUser, enforce_ip_ban
from app.schemas.admin import AdminOverview, OkResponse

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
