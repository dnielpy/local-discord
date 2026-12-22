import re
import secrets

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import clock
from app.core.errors import BadRequest, Conflict, Forbidden, Unauthorized
from app.core.security import hash_password, new_session_token, verify_password
from app.models import User
from app.repositories.sessions import SessionRepository
from app.repositories.users import UserRepository
from app.schemas.users import LoginIn, RegisterIn, UserOut
from app.services.ports import RealtimeGateway
from app.services.presenters import UserPresenter

USERNAME_PATTERN = re.compile(r"^[a-z0-9_.]{2,32}$", re.IGNORECASE)
AVATAR_COLORS = ("#5865F2", "#757E8A", "#3BA55C", "#FAA61A", "#ED4245", "#EB459E")


class AuthService:
    def __init__(self, session: AsyncSession, presenter: UserPresenter, gateway: RealtimeGateway) -> None:
        self.users = UserRepository(session)
        self.sessions = SessionRepository(session)
        self.presenter = presenter
        self.gateway = gateway

    async def register(self, data: RegisterIn, ip: str) -> tuple[UserOut, str]:
        if not USERNAME_PATTERN.match(data.username):
            raise BadRequest(
                "El nombre de usuario debe tener de 2 a 32 caracteres: letras, números, punto o guion bajo.",
                field="username",
            )
        if len(data.password) < 6:
            raise BadRequest("La contraseña debe tener al menos 6 caracteres.", field="password")
        if await self.users.get_by_username(data.username):
            raise Conflict("Ese nombre de usuario ya está en uso.", field="username")
        now = clock.now()
        user = await self.users.add(
            User(
                username=data.username,
                display_name=(data.display_name or "").strip()[:32] or data.username,
                password_hash=hash_password(data.password),
                avatar_color=secrets.choice(AVATAR_COLORS),
                about="",
                status="online",
                custom_status="",
                banned=False,
                created_at=now,
                register_ip=ip or None,
                last_ip=ip or None,
                last_active=now,
            )
        )
        token = await self._open_session(user.id)
        public = self.presenter.present(user)
        await self.gateway.broadcast({"type": "user_new", "user": public.to_payload()})
        return public, token

    async def login(self, data: LoginIn, ip: str) -> tuple[UserOut, str]:
        user = await self.users.get_by_username(data.username.strip()) if data.username else None
        if not user or not verify_password(data.password, user.password_hash):
            raise Unauthorized("Usuario o contraseña incorrectos.")
        if user.banned:
            raise Forbidden("Esta cuenta está bloqueada.")
        await self.users.touch(user.id, ip, clock.now())
        token = await self._open_session(user.id)
        return self.presenter.present(user), token

    async def logout(self, token: str | None) -> None:
        if token:
            await self.sessions.delete(token)

    async def resolve(self, token: str | None) -> User | None:
        if not token:
            return None
        user = await self.sessions.user_for_token(token)
        if user is None or user.banned:
            return None
        return user

    async def _open_session(self, user_id: int) -> str:
        token = new_session_token()
        await self.sessions.create(token, user_id, clock.now())
        return token
