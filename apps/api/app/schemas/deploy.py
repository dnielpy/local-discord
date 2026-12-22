from app.schemas.base import CamelModel


class DeployStatus(CamelModel):
    available: bool
    state: str
    message: str = ""
    commit: str = ""
    commit_subject: str = ""
    previous_commit: str = ""
    started_at: int | None = None
    finished_at: int | None = None
    requested_by: str = ""
    log: list[str] = []
