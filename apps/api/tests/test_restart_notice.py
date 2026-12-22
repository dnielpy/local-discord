import asyncio
import json

from app.core import clock
from app.realtime.restart_notice import RestartNoticeWatcher


class RecordingHub:
    def __init__(self) -> None:
        self.sent: list[dict] = []

    async def broadcast(self, payload: dict) -> None:
        self.sent.append(payload)


def write_status(path, state, restart_at=None):
    path.write_text(json.dumps({"state": state, "restartAt": restart_at}))


def test_notice_only_while_restart_is_pending(tmp_path):
    status = tmp_path / "status.json"
    watcher = RestartNoticeWatcher(status, RecordingHub())
    assert watcher.current_notice() is None
    soon = clock.to_millis(clock.now()) + 10_000
    write_status(status, "restarting", soon)
    assert watcher.current_notice() == {"type": "restart_notice", "restartAt": soon}
    write_status(status, "restarting", clock.to_millis(clock.now()) - 1)
    assert watcher.current_notice() is None
    write_status(status, "success", soon)
    assert watcher.current_notice() is None


async def test_watcher_broadcasts_each_restart_once(tmp_path, monkeypatch):
    monkeypatch.setattr("app.realtime.restart_notice.POLL_SECONDS", 0.01)
    status = tmp_path / "status.json"
    hub = RecordingHub()
    watcher = RestartNoticeWatcher(status, hub)
    watcher.start()
    soon = clock.to_millis(clock.now()) + 10_000
    write_status(status, "restarting", soon)
    await asyncio.sleep(0.1)
    await watcher.stop()
    assert hub.sent == [{"type": "restart_notice", "restartAt": soon}]
