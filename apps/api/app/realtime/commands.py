from collections.abc import Awaitable, Callable
from typing import Any

from app.api.container import Container
from app.domain.conversations import ConversationKey
from app.realtime.client import Client
from app.repositories.groups import GroupRepository
from app.repositories.users import UserRepository
from app.services.access import ConversationAccess
from app.services.messages import MessageService

Command = Callable[[Client, dict[str, Any]], Awaitable[None]]


def _as_int(value: Any) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


class SocketCommands:
    def __init__(self, container: Container) -> None:
        self.container = container
        self.hub = container.hub
        self._handlers: dict[str, Command] = {
            "typing": self.typing,
            "voice_join": self.voice_join,
            "voice_leave": self.voice_leave,
            "voice_state": self.voice_state,
            "rtc": self.rtc,
            "ring": self.ring,
            "ring_cancel": self.ring_answer,
            "ring_decline": self.ring_answer,
            "ping": self.ping,
            "read": self.read,
        }

    async def dispatch(self, client: Client, message: Any) -> None:
        if not isinstance(message, dict):
            return
        handler = self._handlers.get(message.get("type"))
        if handler is not None:
            await handler(client, message)

    async def typing(self, client: Client, message: dict[str, Any]) -> None:
        key = ConversationKey.parse(message.get("channel"))
        async with self.container.database.session() as session:
            access = ConversationAccess(session)
            if not await access.can_read(client.user_id, key):
                return
            audience = await access.audience(key)
        payload = {"type": "typing", "channel": str(key), "userId": client.user_id}
        if audience is None:
            await self.hub.broadcast(payload)
        else:
            await self.hub.send_to_users(audience, payload)

    async def voice_join(self, client: Client, message: dict[str, Any]) -> None:
        room = message.get("room")
        key = ConversationKey.parse(room)
        async with self.container.database.session() as session:
            allowed = await ConversationAccess(session).can_join_voice(client.user_id, key)
        if allowed:
            await self.hub.join_voice(client, str(key))

    async def voice_leave(self, client: Client, message: dict[str, Any]) -> None:
        await self.hub.leave_voice(client)

    async def voice_state(self, client: Client, message: dict[str, Any]) -> None:
        await self.hub.update_voice_state(
            client,
            bool(message.get("muted")),
            bool(message.get("deafened")),
            bool(message.get("video")),
        )

    async def rtc(self, client: Client, message: dict[str, Any]) -> None:
        target = _as_int(message.get("to"))
        if target is not None:
            self.hub.relay_signal(client, target, message.get("data"))

    async def ring(self, client: Client, message: dict[str, Any]) -> None:
        video = bool(message.get("video"))
        group_id = _as_int(message.get("group"))
        async with self.container.database.session() as session:
            if message.get("group"):
                groups = GroupRepository(session)
                if group_id is None or not await groups.is_member(group_id, client.user_id):
                    return
                members = [uid for uid in await groups.member_ids(group_id) if uid != client.user_id]
                payload = {
                    "type": "ring",
                    "from": client.user_id,
                    "room": str(ConversationKey.group(group_id)),
                    "group": group_id,
                    "video": video,
                }
                await self.hub.send_to_users(members, payload)
                return
            target = _as_int(message.get("to"))
            if target is None or target == client.user_id or not await UserRepository(session).exists(target):
                return
        room = str(ConversationKey.direct(client.user_id, target))
        await self.hub.send_to_user(target, {"type": "ring", "from": client.user_id, "room": room, "video": video})

    async def ring_answer(self, client: Client, message: dict[str, Any]) -> None:
        target = _as_int(message.get("to"))
        if target is None:
            return
        async with self.container.database.session() as session:
            if await UserRepository(session).exists(target):
                await self.hub.send_to_user(target, {"type": message["type"], "from": client.user_id})
        for other in self.hub.clients_of(client.user_id):
            if other is not client:
                other.send_json({"type": "ring_handled", "from": target})

    async def read(self, client: Client, message: dict[str, Any]) -> None:
        message_id = _as_int(message.get("messageId"))
        if message_id is None:
            return
        settings = self.container.settings
        async with self.container.database.session() as session:
            service = MessageService(session, self.hub, settings.upload_dir, settings.message_page_size)
            await service.mark_read(client.user_id, str(message.get("channel") or ""), message_id)

    async def ping(self, client: Client, message: dict[str, Any]) -> None:
        client.send_json({"type": "pong"})
