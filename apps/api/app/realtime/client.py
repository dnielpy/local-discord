import asyncio
import contextlib
import json
from dataclasses import dataclass
from typing import Any

from fastapi import WebSocket
from starlette.websockets import WebSocketState


@dataclass(frozen=True, slots=True)
class _Close:
    code: int
    reason: str


class Client:
    def __init__(self, websocket: WebSocket, user_id: int, ip: str) -> None:
        self.websocket = websocket
        self.user_id = user_id
        self.ip = ip
        self.voice_room: str | None = None
        self.pending_bytes = 0
        self.closed = False
        self._queue: asyncio.Queue[str | bytes | _Close] = asyncio.Queue()

    def send_json(self, payload: dict[str, Any]) -> None:
        if self.closed:
            return
        text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
        self._enqueue(text, len(text))

    def send_binary(self, data: bytes, backlog_limit: int) -> None:
        if self.closed or self.pending_bytes >= backlog_limit:
            return
        self._enqueue(data, len(data))

    def close(self, code: int = 1000, reason: str = "") -> None:
        if self.closed:
            return
        self.closed = True
        self._queue.put_nowait(_Close(code, reason))

    async def run_writer(self) -> None:
        while True:
            item = await self._queue.get()
            if isinstance(item, _Close):
                with contextlib.suppress(Exception):
                    await self.websocket.close(item.code, item.reason)
                return
            self.pending_bytes -= len(item)
            if self.websocket.application_state != WebSocketState.CONNECTED:
                return
            try:
                if isinstance(item, bytes):
                    await self.websocket.send_bytes(item)
                else:
                    await self.websocket.send_text(item)
            except Exception:
                self.closed = True
                return

    def _enqueue(self, item: str | bytes, size: int) -> None:
        self.pending_bytes += size
        self._queue.put_nowait(item)
