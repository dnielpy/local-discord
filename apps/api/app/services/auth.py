import re
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import clock
from app.core.errors import BadRequest, Conflict
from app.core.security import hash_password, new_session_token, verify_password
from app.models import Alert, User
from app.repositories.alerts import AlertRepository
from app.repositories.sessions import SessionRepository
from app.repositories.users import UserRepository
from app.schemas.users import LoginIn, RegisterIn, UnlockRequestIn, UserOut
from app.services.ports import RealtimeGateway
from app.services.presenters import UserPresenter

USERNAME_PATTERN = re.compile(r"^[a-z0-9_.]{2,32}$", re.IGNORECASE)
MAX_FAILED_LOGINS = 5
ADMIN_LOCK_DURATION = timedelta(minutes=15)
MAX_UNLOCK_MESSAGE = 500
LOCKED_MESSAGE = "Cuenta bloqueada por demasiados intentos fallidos."
AVATAR_COLORS = ("#5865F2", "#757E8A", "#3BA55C", "#FAA61A", "#ED4245", "#EB459E")


@dataclass(frozen=True, slots=True)
class LoginFailure:
    message: str
    status_code: int
    locked: bool = False


@dataclass(frozen=True, slots=True)
class LoginSuccess:
    user: UserOut
    token: str


class AuthService:
    def __init__(self, session: AsyncSession, presenter: UserPresenter, gateway: RealtimeGateway) -> None:
        self.users = UserRepository(session)
        self.sessions = SessionRepository(session)
        self.alerts = AlertRepository(session)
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

    async def login(self, data: LoginIn, ip: str) -> LoginSuccess | LoginFailure:
        user = await self.users.get_by_username(data.username.strip()) if data.username else None
        if user is None:
            return LoginFailure("Usuario o contraseña incorrectos.", 401)
        now = clock.now()
        if self.is_locked(user, now):
            return LoginFailure(LOCKED_MESSAGE, 423, locked=True)
        if not verify_password(data.password, user.password_hash):
            return self._record_failure(user, now)
        if user.banned:
            return LoginFailure("Esta cuenta está bloqueada.", 403)
        user.failed_logins = 0
        user.locked_at = None
        await self.users.touch(user.id, ip, now)
        token = await self._open_session(user.id)
        return LoginSuccess(self.presenter.present(user), token)

    def is_locked(self, user: User, now: datetime) -> bool:
        if user.locked_at is None:
            return False
        if self.presenter.is_admin(user) and now - user.locked_at >= ADMIN_LOCK_DURATION:
            user.locked_at = None
            user.failed_logins = 0
            return False
        return True

    async def request_unlock(self, data: UnlockRequestIn, ip: str) -> None:
        user = await self.users.get_by_username(data.username.strip()) if data.username else None
        if user is None or not self.is_locked(user, clock.now()):
            return
        message = data.message.strip()[:MAX_UNLOCK_MESSAGE]
        alert = await self.alerts.open_for_user(user.id)
        if alert is None:
            await self.alerts.add(Alert(user_id=user.id, ip=ip or None, message=message, created_at=clock.now()))
        else:
            alert.message = message
            alert.ip = ip or alert.ip
            alert.created_at = clock.now()
        admins = [other.id for other in await self.users.list_by_creation() if self.presenter.is_admin(other)]
        await self.gateway.send_to_users(admins, {"type": "admin_alert"})

    def _record_failure(self, user: User, now: datetime) -> LoginFailure:
        user.failed_logins += 1
        if user.failed_logins >= MAX_FAILED_LOGINS:
            user.locked_at = now
            return LoginFailure(LOCKED_MESSAGE, 423, locked=True)
        remaining = MAX_FAILED_LOGINS - user.failed_logins
        attempts = "intento" if remaining == 1 else "intentos"
        return LoginFailure(f"Usuario o contraseña incorrectos. Te quedan {remaining} {attempts}.", 401)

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
