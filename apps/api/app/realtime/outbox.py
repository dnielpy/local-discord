from collections.abc import Awaitable, Callable, Iterable

from app.realtime.hub import Payload, RealtimeHub

Dispatch = Callable[[], Awaitable[None]]


class EventOutbox:
    def __init__(self, hub: RealtimeHub) -> None:
        self._hub = hub
        self._pending: list[Dispatch] = []

    def online_user_ids(self) -> set[int]:
        return self._hub.online_user_ids()

    async def send_to_user(self, user_id: int, payload: Payload) -> None:
        self._pending.append(lambda: self._hub.send_to_user(user_id, payload))

    async def send_to_users(self, user_ids: Iterable[int], payload: Payload) -> None:
        recipients = list(user_ids)
        self._pending.append(lambda: self._hub.send_to_users(recipients, payload))

    async def broadcast(self, payload: Payload) -> None:
        self._pending.append(lambda: self._hub.broadcast(payload))

    async def disconnect_user(self, user_id: int) -> None:
        self._pending.append(lambda: self._hub.disconnect_user(user_id))

    async def disconnect_ips(self, ips: set[str], exempt_user_ids: set[int]) -> None:
        self._pending.append(lambda: self._hub.disconnect_ips(set(ips), set(exempt_user_ids)))

    async def close_voice_room(self, room: str, reason: str) -> None:
        self._pending.append(lambda: self._hub.close_voice_room(room, reason))

    async def remove_from_voice_room(self, user_id: int, room: str) -> None:
        self._pending.append(lambda: self._hub.remove_from_voice_room(user_id, room))

    async def flush(self) -> None:
        pending, self._pending = self._pending, []
        for dispatch in pending:
            await dispatch()

    def discard(self) -> None:
        self._pending.clear()
