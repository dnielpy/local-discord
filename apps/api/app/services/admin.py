import asyncio
import os
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession

from app.core import clock
from app.core.errors import BadRequest, Forbidden, NotFound
from app.core.security import hash_password, is_internal_ip
from app.models import User
from app.repositories.alerts import AlertRepository
from app.repositories.bans import BanRepository
from app.repositories.channels import ChannelRepository
from app.repositories.groups import GroupRepository
from app.repositories.messages import AuthorStats, MessageRepository
from app.repositories.sessions import SessionRepository
from app.repositories.users import UserRepository
from app.schemas.admin import AdminOverview, AdminTotals, AdminUserOut, AlertOut, BanOut
from app.services.ports import RealtimeGateway
from app.services.presenters import UserPresenter


class AdminService:
    def __init__(
        self,
        session: AsyncSession,
        presenter: UserPresenter,
        gateway: RealtimeGateway,
        upload_dir: Path,
    ) -> None:
        self.users = UserRepository(session)
        self.sessions = SessionRepository(session)
        self.messages = MessageRepository(session)
        self.channels = ChannelRepository(session)
        self.groups = GroupRepository(session)
        self.bans = BanRepository(session)
        self.alerts = AlertRepository(session)
        self.presenter = presenter
        self.gateway = gateway
        self.upload_dir = upload_dir

    def require_admin(self, user: User) -> None:
        if not self.presenter.is_admin(user):
            raise Forbidden("Solo para administradores.")

    async def overview(self) -> AdminOverview:
        online = self.gateway.online_user_ids()
        stats = await self.messages.stats_by_author()
        bans = await self.bans.list_recent()
        banned_ips = {ban.ip for ban in bans}
        accounts = await self.users.list_by_creation()
        users = [self._admin_user(user, stats.get(user.id), online, banned_ips) for user in accounts]
        by_id = {user.id: user for user in accounts}
        return AdminOverview(
            totals=AdminTotals(
                users=len(users),
                online=sum(1 for user in users if user.online),
                messages=await self.messages.count(),
                files=sum(user.files for user in users),
                media_bytes=sum(user.media_bytes for user in users),
                disk_bytes=await asyncio.to_thread(self._disk_usage),
                channels=await self.channels.count(),
                groups=await self.groups.count(),
            ),
            users=users,
            bans=[
                BanOut(ip=ban.ip, user_id=ban.user_id, created_at=clock.to_millis(ban.created_at) or 0) for ban in bans
            ],
            alerts=[
                AlertOut(
                    id=alert.id,
                    user_id=alert.user_id,
                    username=by_id[alert.user_id].username,
                    display_name=by_id[alert.user_id].display_name,
                    ip=alert.ip,
                    message=alert.message,
                    created_at=clock.to_millis(alert.created_at) or 0,
                )
                for alert in await self.alerts.list_open()
                if alert.user_id in by_id
            ],
        )

    async def ban(self, admin: User, target_id: int, admin_ip: str) -> None:
        target = await self.users.get(target_id)
        if target is None:
            raise NotFound("No existe")
        if target.id == admin.id or self.presenter.is_admin(target):
            raise BadRequest("No puedes banear a un administrador.")
        now = clock.now()
        for ip in {target.register_ip, target.last_ip} - {None}:
            if ip != admin_ip and not is_internal_ip(ip):
                await self.bans.add(ip, target.id, now)
        target.banned = True
        await self.sessions.delete_for_user(target.id)
        await self.gateway.disconnect_user(target.id)
        admin_ids = {user.id for user in await self.users.list_by_creation() if self.presenter.is_admin(user)}
        await self.gateway.disconnect_ips(await self.bans.all_ips(), admin_ids)

    async def unban(self, target_id: int) -> None:
        target = await self.users.get(target_id)
        if target is None:
            raise NotFound("No existe")
        target.banned = False
        await self.bans.remove_for_user(target.id, [ip for ip in (target.register_ip, target.last_ip) if ip])

    async def reset_password(self, target_id: int, password: str) -> None:
        target = await self.users.get(target_id)
        if target is None:
            raise NotFound("No existe")
        if len(password) < 6:
            raise BadRequest("La contraseña debe tener al menos 6 caracteres.", field="password")
        target.password_hash = hash_password(password)
        target.failed_logins = 0
        target.locked_at = None
        await self.sessions.delete_for_user(target.id)
        await self.alerts.resolve_for_user(target.id, clock.now())
        await self.gateway.disconnect_user(target.id)

    async def dismiss_alert(self, alert_id: int) -> None:
        alert = await self.alerts.get(alert_id)
        if alert is None:
            raise NotFound("No existe")
        alert.resolved_at = clock.now()

    async def remove_ip_ban(self, ip: str) -> None:
        await self.bans.remove(ip)

    def _admin_user(
        self, user: User, stats: AuthorStats | None, online: set[int], banned_ips: set[str]
    ) -> AdminUserOut:
        stats = stats or AuthorStats(0, 0, 0, None)
        moments = [clock.to_millis(m) or 0 for m in (user.last_active, user.last_seen, stats.last_message_at)]
        return AdminUserOut(
            **self.presenter.present(user).model_dump(),
            register_ip=user.register_ip,
            last_ip=user.last_ip,
            banned=user.banned or user.register_ip in banned_ips or user.last_ip in banned_ips,
            locked=user.locked_at is not None,
            online=user.id in online,
            last_active=max(moments) or clock.to_millis(user.created_at) or 0,
            messages=stats.messages,
            files=stats.files,
            media_bytes=stats.media_bytes,
        )

    def _disk_usage(self) -> int:
        try:
            return sum(entry.stat().st_size for entry in os.scandir(self.upload_dir) if entry.is_file())
        except FileNotFoundError:
            return 0
