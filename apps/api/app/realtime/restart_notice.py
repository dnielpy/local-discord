import asyncio
import contextlib
import json
from pathlib import Path

from app.core import clock
from app.realtime.hub import RealtimeHub

POLL_SECONDS = 1.0


class RestartNoticeWatcher:
    def __init__(self, status_file: Path, hub: RealtimeHub) -> None:
        self.status_file = status_file
        self.hub = hub
        self.announced_restart_at: int | None = None
        self.task: asyncio.Task | None = None

    def start(self) -> None:
        self.announced_restart_at = self._pending_restart_at()
        self.task = asyncio.create_task(self._run())

    async def stop(self) -> None:
        if self.task:
            self.task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self.task

    def current_notice(self) -> dict | None:
        restart_at = self._pending_restart_at()
        if restart_at is None or restart_at <= clock.to_millis(clock.now()):
            return None
        return {"type": "restart_notice", "restartAt": restart_at}

    async def _run(self) -> None:
        while True:
            await asyncio.sleep(POLL_SECONDS)
            notice = await asyncio.to_thread(self.current_notice)
            if notice and notice["restartAt"] != self.announced_restart_at:
                self.announced_restart_at = notice["restartAt"]
                await self.hub.broadcast(notice)

    def _pending_restart_at(self) -> int | None:
        try:
            data = json.loads(self.status_file.read_text())
        except (FileNotFoundError, json.JSONDecodeError, OSError):
            return None
        if data.get("state") != "restarting":
            return None
        restart_at = data.get("restartAt")
        return int(restart_at) if isinstance(restart_at, int | float) else None
