import asyncio
import json
from pathlib import Path

from app.core import clock
from app.core.errors import Conflict
from app.models import User
from app.schemas.deploy import DeployStatus

LOG_TAIL_LINES = 80
RUNNING_STATES = frozenset({"queued", "running", "restarting"})


class DeployService:
    def __init__(self, deploy_dir: Path) -> None:
        self.deploy_dir = deploy_dir
        self.request_file = deploy_dir / "request"
        self.status_file = deploy_dir / "status.json"
        self.log_file = deploy_dir / "deploy.log"

    async def status(self) -> DeployStatus:
        return await asyncio.to_thread(self._read_status)

    async def request(self, admin: User) -> DeployStatus:
        current = await self.status()
        if not current.available:
            raise Conflict("El servicio de despliegue no está instalado en el servidor.")
        if current.state in RUNNING_STATES:
            raise Conflict("Ya hay un despliegue en marcha.")
        payload = {"requestedBy": admin.username, "requestedAt": clock.to_millis(clock.now())}
        await asyncio.to_thread(self._write_request, payload)
        return await self.status()

    def _write_request(self, payload: dict) -> None:
        temporary = self.request_file.with_suffix(".tmp")
        temporary.write_text(json.dumps(payload))
        temporary.replace(self.request_file)

    def _read_status(self) -> DeployStatus:
        try:
            data = json.loads(self.status_file.read_text())
        except (FileNotFoundError, json.JSONDecodeError):
            return DeployStatus(available=False, state="unavailable")
        state = data.get("state", "idle")
        if self.request_file.exists() and state not in RUNNING_STATES:
            state = "queued"
        return DeployStatus(
            available=True,
            state=state,
            message=data.get("message", ""),
            commit=data.get("commit", ""),
            commit_subject=data.get("commitSubject", ""),
            previous_commit=data.get("previousCommit", ""),
            started_at=data.get("startedAt"),
            finished_at=data.get("finishedAt"),
            requested_by=data.get("requestedBy", ""),
            log=self._log_tail(),
        )

    def _log_tail(self) -> list[str]:
        try:
            lines = self.log_file.read_text(errors="replace").splitlines()
        except FileNotFoundError:
            return []
        return lines[-LOG_TAIL_LINES:]
