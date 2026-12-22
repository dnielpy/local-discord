from fastapi import APIRouter, Depends, Response
from fastapi.responses import JSONResponse

from app.api.container import Container
from app.api.deps import AuthServiceDep, ClientIp, ContainerDep, SessionToken, enforce_ip_ban
from app.schemas.admin import OkResponse
from app.schemas.users import LoginIn, RegisterIn, UnlockRequestIn, UserEnvelope
from app.services.auth import LoginFailure

router = APIRouter(prefix="/api", tags=["auth"], dependencies=[Depends(enforce_ip_ban)])

SESSION_MAX_AGE = 60 * 60 * 24 * 365


def _set_session_cookie(response: Response, container: Container, token: str) -> None:
    response.set_cookie(
        container.settings.cookie_name,
        token,
        max_age=SESSION_MAX_AGE,
        httponly=True,
        samesite="lax",
        secure=container.settings.cookie_secure,
        path="/",
    )


@router.post("/register", response_model=UserEnvelope, response_model_by_alias=True)
async def register(data: RegisterIn, response: Response, auth: AuthServiceDep, container: ContainerDep, ip: ClientIp):
    user, token = await auth.register(data, ip)
    _set_session_cookie(response, container, token)
    return UserEnvelope(user=user)


@router.post("/login", response_model=UserEnvelope, response_model_by_alias=True)
async def login(data: LoginIn, response: Response, auth: AuthServiceDep, container: ContainerDep, ip: ClientIp):
    result = await auth.login(data, ip)
    if isinstance(result, LoginFailure):
        body: dict = {"error": result.message}
        if result.locked:
            body["locked"] = True
        return JSONResponse(body, status_code=result.status_code)
    _set_session_cookie(response, container, result.token)
    return UserEnvelope(user=result.user)


@router.post("/unlock-request", response_model=OkResponse)
async def unlock_request(data: UnlockRequestIn, auth: AuthServiceDep, ip: ClientIp):
    await auth.request_unlock(data, ip)
    return OkResponse()


@router.post("/logout", response_model=OkResponse)
async def logout(response: Response, auth: AuthServiceDep, container: ContainerDep, token: SessionToken):
    await auth.logout(token)
    response.delete_cookie(container.settings.cookie_name, path="/")
    return OkResponse()
