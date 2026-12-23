from fastapi import APIRouter, Depends

from app.api.deps import ContainerDep, CurrentUser, UserServiceDep, enforce_ip_ban
from app.schemas.admin import OkResponse
from app.schemas.users import ProfilePatch, UserEnvelope

router = APIRouter(prefix="/api", tags=["users"], dependencies=[Depends(enforce_ip_ban)])


@router.get("/me", response_model=UserEnvelope, response_model_by_alias=True)
async def me(user: CurrentUser, container: ContainerDep):
    return UserEnvelope(user=container.users.present(user))


@router.post("/me/rules", response_model=OkResponse)
async def accept_rules(user: CurrentUser, service: UserServiceDep):
    await service.accept_rules(user)
    return OkResponse()


@router.patch("/me", response_model=UserEnvelope, response_model_by_alias=True)
async def update_me(patch: ProfilePatch, user: CurrentUser, service: UserServiceDep):
    return UserEnvelope(user=await service.update_profile(user, patch))
