from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.requests import HTTPConnection

from app.api.container import Container
from app.core.errors import BannedAccess, Forbidden, Unauthorized
from app.core.security import normalize_ip
from app.models import User
from app.realtime.outbox import EventOutbox
from app.repositories.bans import BanRepository
from app.services.admin import AdminService
from app.services.auth import AuthService
from app.services.channels import ChannelService
from app.services.deploy import DeployService
from app.services.groups import GroupService
from app.services.messages import MessageService
from app.services.oversight import ChatOversightService
from app.services.users import UserService


@dataclass(slots=True)
class UnitOfWork:
    session: AsyncSession
    events: EventOutbox


def get_container(connection: HTTPConnection) -> Container:
    return connection.app.state.container


ContainerDep = Annotated[Container, Depends(get_container)]


def client_ip(connection: HTTPConnection, container: Container) -> str:
    if container.settings.trust_proxy_headers:
        forwarded = connection.headers.get("x-real-ip")
        if forwarded:
            return normalize_ip(forwarded)
    return normalize_ip(connection.client.host if connection.client else "")


def get_client_ip(request: Request, container: ContainerDep) -> str:
    return client_ip(request, container)


ClientIp = Annotated[str, Depends(get_client_ip)]


async def get_unit_of_work(container: ContainerDep) -> AsyncIterator[UnitOfWork]:
    events = EventOutbox(container.hub)
    async with container.database.session_factory() as session:
        try:
            yield UnitOfWork(session, events)
            await session.commit()
        except BaseException:
            await session.rollback()
            events.discard()
            raise
    await events.flush()


Uow = Annotated[UnitOfWork, Depends(get_unit_of_work, scope="function")]


def session_token(request: Request, container: ContainerDep) -> str | None:
    return request.cookies.get(container.settings.cookie_name)


SessionToken = Annotated[str | None, Depends(session_token)]


def get_auth_service(uow: Uow, container: ContainerDep) -> AuthService:
    return AuthService(uow.session, container.users, uow.events)


AuthServiceDep = Annotated[AuthService, Depends(get_auth_service)]


async def enforce_ip_ban(uow: Uow, container: ContainerDep, ip: ClientIp, token: SessionToken) -> None:
    if not await BanRepository(uow.session).is_banned(ip):
        return
    user = await AuthService(uow.session, container.users, uow.events).resolve(token)
    if user is None or not container.users.is_admin(user):
        raise BannedAccess("Acceso bloqueado por un administrador.")


async def get_current_user(auth: AuthServiceDep, token: SessionToken) -> User:
    user = await auth.resolve(token)
    if user is None:
        raise Unauthorized("No autenticado")
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def get_user_service(uow: Uow, container: ContainerDep) -> UserService:
    return UserService(uow.session, container.users, uow.events, container.settings.upload_dir)


def get_message_service(uow: Uow, container: ContainerDep) -> MessageService:
    return MessageService(uow.session, uow.events, container.settings.upload_dir, container.settings.message_page_size)


def get_channel_service(uow: Uow, container: ContainerDep) -> ChannelService:
    return ChannelService(uow.session, container.users, uow.events)


def get_group_service(uow: Uow, container: ContainerDep) -> GroupService:
    return GroupService(uow.session, container.users, uow.events, container.settings.max_group_size)


def get_admin_service(uow: Uow, container: ContainerDep, user: CurrentUser) -> AdminService:
    service = AdminService(uow.session, container.users, uow.events, container.settings.upload_dir)
    service.require_admin(user)
    return service


def get_oversight_service(uow: Uow, container: ContainerDep, user: CurrentUser) -> ChatOversightService:
    settings = container.settings
    service = ChatOversightService(uow.session, settings.owner_username, settings.message_page_size)
    service.require_owner(user)
    return service


def get_deploy_service(container: ContainerDep, user: CurrentUser) -> DeployService:
    if not container.users.is_admin(user):
        raise Forbidden("Solo para administradores.")
    return DeployService(container.settings.deploy_dir)


UserServiceDep = Annotated[UserService, Depends(get_user_service)]
MessageServiceDep = Annotated[MessageService, Depends(get_message_service)]
ChannelServiceDep = Annotated[ChannelService, Depends(get_channel_service)]
GroupServiceDep = Annotated[GroupService, Depends(get_group_service)]
AdminServiceDep = Annotated[AdminService, Depends(get_admin_service)]
DeployServiceDep = Annotated[DeployService, Depends(get_deploy_service)]
OversightServiceDep = Annotated[ChatOversightService, Depends(get_oversight_service)]
