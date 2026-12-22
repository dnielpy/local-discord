import struct
from collections.abc import Awaitable, Callable, Iterable
from typing import Any

from app.realtime.client import Client
from app.realtime.voice import VoiceRooms

Payload = dict[str, Any]
AudienceResolver = Callable[[str], Awaitable[list[int] | None]]

MEDIA_AUDIO = 1
MEDIA_VIDEO = 2
MAX_AUDIO_FRAME = 4097
MAX_VIDEO_FRAME = 200 * 1024
AUDIO_BACKLOG = 512 * 1024
VIDEO_BACKLOG = 1024 * 1024
BANNED_CLOSE_CODE = 4003


class RealtimeHub:
    def __init__(self, resolve_audience: AudienceResolver) -> None:
        self._clients: dict[int, set[Client]] = {}
        self.voice = VoiceRooms()
        self._resolve_audience = resolve_audience

    def register(self, client: Client) -> bool:
        was_online = bool(self._clients.get(client.user_id))
        self._clients.setdefault(client.user_id, set()).add(client)
        return was_online

    def unregister(self, client: Client) -> bool:
        clients = self._clients.get(client.user_id)
        if clients is None:
            return False
        clients.discard(client)
        if clients:
            return False
        del self._clients[client.user_id]
        return True

    def online_user_ids(self) -> set[int]:
        return {user_id for user_id, clients in self._clients.items() if clients}

    def clients_of(self, user_id: int) -> set[Client]:
        return set(self._clients.get(user_id, ()))

    async def send_to_user(self, user_id: int, payload: Payload) -> None:
        for client in self._clients.get(user_id, ()):
            client.send_json(payload)

    async def send_to_users(self, user_ids: Iterable[int], payload: Payload) -> None:
        for user_id in set(user_ids):
            await self.send_to_user(user_id, payload)

    async def broadcast(self, payload: Payload, *, exclude: Client | None = None) -> None:
        for clients in self._clients.values():
            for client in clients:
                if client is not exclude:
                    client.send_json(payload)

    async def disconnect_user(self, user_id: int) -> None:
        for client in self.clients_of(user_id):
            client.send_json({"type": "banned"})
            client.close(BANNED_CLOSE_CODE, "banned")

    async def disconnect_ips(self, ips: set[str], exempt_user_ids: set[int]) -> None:
        for user_id, clients in list(self._clients.items()):
            if user_id in exempt_user_ids:
                continue
            for client in list(clients):
                if client.ip in ips:
                    client.close(BANNED_CLOSE_CODE, "banned")

    async def voice_snapshot(self, user_id: int) -> dict[str, list[Payload]]:
        snapshot = {}
        for room, members in self.voice.rooms().items():
            audience = await self._resolve_audience(room)
            if audience is None or user_id in audience:
                snapshot[room] = members
        return snapshot

    async def join_voice(self, client: Client, room: str) -> None:
        await self.leave_voice(client)
        previous = self.voice.room_of(client.user_id)
        if previous is not None:
            member = self.voice.remove(previous, client.user_id)
            if member:
                member.client.send_json({"type": "voice_kicked", "room": previous})
            await self._announce_departure(previous, client.user_id)
        peers = self.voice.add(room, client)
        client.send_json({"type": "voice_joined", "room": room, "peers": peers})
        await self.broadcast_voice_room(room)

    async def leave_voice(self, client: Client) -> None:
        room = client.voice_room
        if room is None:
            return
        member = self.voice.member(room, client.user_id)
        if member is None or member.client is not client:
            client.voice_room = None
            return
        self.voice.remove(room, client.user_id)
        await self._announce_departure(room, client.user_id)

    async def update_voice_state(self, client: Client, muted: bool, deafened: bool, video: bool) -> None:
        member = self.voice.member(client.voice_room, client.user_id)
        if member is None or member.client is not client:
            return
        member.muted, member.deafened, member.video = muted, deafened, video
        await self.broadcast_voice_room(client.voice_room)

    def relay_signal(self, client: Client, target_id: int, data: Any) -> None:
        target = self.voice.member(client.voice_room, target_id)
        if target is not None:
            target.client.send_json({"type": "rtc", "from": client.user_id, "room": client.voice_room, "data": data})

    def relay_media(self, client: Client, raw: bytes) -> None:
        room = client.voice_room
        member = self.voice.member(room, client.user_id)
        if member is None or member.client is not client or len(raw) < 2:
            return
        kind = raw[0]
        if kind == MEDIA_AUDIO:
            if len(raw) > MAX_AUDIO_FRAME or (len(raw) - 1) % 2:
                return
            backlog = AUDIO_BACKLOG
        elif kind == MEDIA_VIDEO:
            if len(raw) > MAX_VIDEO_FRAME:
                return
            backlog = VIDEO_BACKLOG
        else:
            return
        frame = struct.pack(">I", client.user_id) + raw
        for user_id, other in self.voice.members(room).items():
            if user_id != client.user_id:
                other.client.send_binary(frame, backlog)

    async def close_voice_room(self, room: str, reason: str) -> None:
        for member in self.voice.drop_room(room):
            member.client.send_json({"type": "voice_kicked", "room": room, "reason": reason})
        await self.broadcast_voice_room(room)

    async def remove_from_voice_room(self, user_id: int, room: str) -> None:
        member = self.voice.member(room, user_id)
        if member is not None:
            await self.leave_voice(member.client)

    async def broadcast_voice_room(self, room: str, also: Iterable[int] = ()) -> None:
        payload = {"type": "voice_room", "room": room, "members": self.voice.members_payload(room)}
        audience = await self._resolve_audience(room)
        if audience is None:
            await self.broadcast(payload)
        else:
            await self.send_to_users([*audience, *also], payload)

    async def _announce_departure(self, room: str, user_id: int) -> None:
        for member in self.voice.members(room).values():
            member.client.send_json({"type": "voice_peer_left", "room": room, "userId": user_id})
        await self.broadcast_voice_room(room)
