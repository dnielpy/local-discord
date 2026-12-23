import re
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import clock
from app.core.errors import BadRequest
from app.core.security import hash_password, verify_password
from app.models import User, UserStatus
from app.repositories.users import UserRepository
from app.schemas.users import ProfilePatch, UserOut
from app.services.ports import RealtimeGateway
from app.services.presenters import UserPresenter

HEX_COLOR = re.compile(r"^#[0-9a-f]{6}$", re.IGNORECASE)
UPLOAD_NAME = re.compile(r"^[a-f0-9]{32}\.(png|jpg|gif|webp|avif)$")


class UserService:
    def __init__(
        self,
        session: AsyncSession,
        presenter: UserPresenter,
        gateway: RealtimeGateway,
        upload_dir: Path,
    ) -> None:
        self.users = UserRepository(session)
        self.presenter = presenter
        self.gateway = gateway
        self.upload_dir = upload_dir

    async def list_public(self) -> list[UserOut]:
        return [self.presenter.present(user) for user in await self.users.list_by_display_name()]

    async def accept_rules(self, user: User) -> None:
        if user.rules_accepted_at is None:
            user.rules_accepted_at = clock.now()

    async def update_profile(self, user: User, patch: ProfilePatch) -> UserOut:
        provided = patch.model_fields_set
        if patch.display_name is not None:
            name = patch.display_name.strip()[:32]
            if not name:
                raise BadRequest("El nombre visible no puede estar vacío.")
            user.display_name = name
        if patch.about is not None:
            user.about = patch.about[:190]
        if patch.custom_status is not None:
            user.custom_status = patch.custom_status[:128]
        if patch.status in {status.value for status in UserStatus}:
            user.status = patch.status
        if patch.banner_color and HEX_COLOR.match(patch.banner_color):
            user.banner_color = patch.banner_color
        if "avatar" in provided:
            self._apply_avatar(user, patch.avatar)
        if patch.new_password is not None:
            self._change_password(user, patch.current_password, patch.new_password)
        public = self.presenter.present(user)
        await self.gateway.broadcast({"type": "user_update", "user": public.to_payload()})
        return public

    def _apply_avatar(self, user: User, avatar: str | None) -> None:
        if avatar is None:
            user.avatar_path = None
        elif UPLOAD_NAME.match(avatar) and (self.upload_dir / avatar).is_file():
            user.avatar_path = avatar

    @staticmethod
    def _change_password(user: User, current: str | None, new: str) -> None:
        if not current or not verify_password(current, user.password_hash):
            raise BadRequest("La contraseña actual no es correcta.")
        if len(new) < 6:
            raise BadRequest("La nueva contraseña debe tener al menos 6 caracteres.")
        user.password_hash = hash_password(new)
