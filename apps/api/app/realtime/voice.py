import time
from dataclasses import dataclass, field
from typing import Any

from app.realtime.client import Client


@dataclass(slots=True)
class VoiceMember:
    client: Client
    muted: bool = False
    deafened: bool = False
    video: bool = False
    joined_at: int = field(default_factory=lambda: int(time.time() * 1000))

    def to_payload(self) -> dict[str, Any]:
        return {
            "userId": self.client.user_id,
            "muted": self.muted,
            "deafened": self.deafened,
            "video": self.video,
            "joinedAt": self.joined_at,
        }


class VoiceRooms:
    def __init__(self) -> None:
        self._rooms: dict[str, dict[int, VoiceMember]] = {}

    def rooms(self) -> dict[str, list[dict[str, Any]]]:
        return {room: self.members_payload(room) for room in self._rooms}

    def members_payload(self, room: str) -> list[dict[str, Any]]:
        return [member.to_payload() for member in self._rooms.get(room, {}).values()]

    def members(self, room: str) -> dict[int, VoiceMember]:
        return self._rooms.get(room, {})

    def member(self, room: str | None, user_id: int) -> VoiceMember | None:
        if room is None:
            return None
        return self._rooms.get(room, {}).get(user_id)

    def room_of(self, user_id: int) -> str | None:
        return next((room for room, members in self._rooms.items() if user_id in members), None)

    def add(self, room: str, client: Client) -> list[int]:
        members = self._rooms.setdefault(room, {})
        peers = list(members)
        members[client.user_id] = VoiceMember(client)
        client.voice_room = room
        return peers

    def remove(self, room: str, user_id: int) -> VoiceMember | None:
        members = self._rooms.get(room)
        if not members:
            return None
        member = members.pop(user_id, None)
        if not members:
            self._rooms.pop(room, None)
        if member:
            member.client.voice_room = None
        return member

    def drop_room(self, room: str) -> list[VoiceMember]:
        members = self._rooms.pop(room, {})
        for member in members.values():
            member.client.voice_room = None
        return list(members.values())
